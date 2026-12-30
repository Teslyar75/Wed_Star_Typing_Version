"""Вход по нику и сводка успехов: `/api/v1/auth/*`, `/api/v1/me/summary`.

Описание — `docs/web/ACCOUNTS_AND_SYNC.md`. Три клиента ходят сюда одинаково; отличается
только способ хранения токена: веб — cookie, мобильный — `Authorization: Bearer`,
десктоп — хранилище ОС.
"""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import accounts as svc
from app import google_login, limits, mailer
from app.accounts_models import Account
from app.auth_deps import COOKIE, client_ip, current
from app.config import settings
from app.db import get_db
from app.pilots import SESSION_TTL_DAYS, Pilot, make_token

router = APIRouter(prefix="/api/v1", tags=["accounts"])

COOKIE_MAX_AGE = SESSION_TTL_DAYS * 24 * 3600
MINUTE, HOUR = 60, 3600


class RegisterIn(BaseModel):
    nickname: str = Field(default="", max_length=64)
    # Пароль обязателен: после переустановки системы только он и останется.
    password: str = Field(default="", max_length=128)
    display_name: str = Field(default="", max_length=128)
    client: str = Field(default="web", max_length=24)
    device: str = Field(default="", max_length=120)
    # Сохранить в аккаунт пилота, которым сейчас вошли (и гостя тоже).
    keep_current: bool = False
    # Код доступа, если позывной уже занят этим же человеком на сервере.
    pin: str = Field(default="", max_length=64)
    # Кто согласен на регистрацию: возраст позволяет или разрешил родитель.
    consent: Literal["", "self", "parent"] = ""


class LoginIn(BaseModel):
    nickname: str = Field(default="", max_length=64)
    password: str = Field(default="", max_length=128)
    client: str = Field(default="web", max_length=24)
    device: str = Field(default="", max_length=120)


class LinkIn(BaseModel):
    code: str = Field(min_length=4, max_length=64)
    client: str = Field(default="desktop", max_length=24)
    device: str = Field(default="", max_length=120)


class EmailIn(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(default="", max_length=128)
    google: str = Field(default="", max_length=4096)     # вместо пароля, если его в аккаунте нет


class GoogleIn(BaseModel):
    """Без ника — войти или узнать, что аккаунта ещё нет; с ником — создать его."""
    credential: str = Field(min_length=20, max_length=4096)
    nickname: str = Field(default="", max_length=64)
    client: str = Field(default="web", max_length=24)
    device: str = Field(default="", max_length=120)
    keep_current: bool = False
    pin: str = Field(default="", max_length=64)
    consent: Literal["", "self", "parent"] = ""


class GoogleLinkIn(BaseModel):
    credential: str = Field(min_length=20, max_length=4096)
    password: str = Field(max_length=128)


class ConfirmIn(BaseModel):
    password: str = Field(max_length=128)


class CodeIn(BaseModel):
    code: str = Field(min_length=4, max_length=64)


class ForgotIn(BaseModel):
    nickname: str = Field(min_length=1, max_length=64)


class ResetIn(BaseModel):
    nickname: str = Field(min_length=1, max_length=64)
    code: str = Field(min_length=4, max_length=64)
    password: str = Field(max_length=128)


class PasswordIn(BaseModel):
    old: str = Field(default="", max_length=128)
    new: str = Field(max_length=128)
    google: str = Field(default="", max_length=4096)


class Who:
    """Кто пришёл: пилот, его аккаунт и текущая сессия."""

    def __init__(self, db: Session = Depends(get_db), st_token: str | None = Cookie(default=None),
                 authorization: str | None = Header(default=None)) -> None:
        self.pilot, self.sid = current(db, st_token, authorization)
        self.acc = svc.account_of(db, self.pilot)

    def account(self) -> Account:
        if self.pilot is None:
            raise HTTPException(401, {"code": "login_required"})
        if self.acc is None:
            raise HTTPException(409, {"code": "no_account"})     # вошёл по коду доступа, аккаунта нет
        return self.acc


def _fail(exc: svc.AuthError) -> HTTPException:
    detail: dict = {"code": exc.code}
    if exc.code == "pin_locked":
        detail["retry_after"] = int(exc.detail or 30)
    return HTTPException(exc.status, detail)


def _entered(db: Session, acc: Account, pilot: Pilot, client: str, device: str,
             request: Request, response: Response) -> dict:
    """Сессия на устройство, cookie и сводка. `sid` внутри токена: сессию можно отозвать."""
    sess = svc.open_session(db, acc, client=client, device=device,
                            user_agent=request.headers.get("user-agent", ""), ip=client_ip(request))
    token = make_token(pilot, sess.sid)
    response.set_cookie(COOKIE, token, max_age=COOKIE_MAX_AGE, httponly=True, samesite="lax", path="/")
    return {"token": token, "sid": sess.sid, "summary": svc.summary_payload(db, acc, pilot)}


def _guess_limits(request: Request, nick: str) -> str:
    """Перебор: и по одному нику с разных адресов, и по многим никам с одного."""
    key = f"login:{svc.normalize_nick(nick)}"
    limits.hit(f"ip:{client_ip(request)}", 60, 15 * MINUTE)
    limits.hit(key, 10, 15 * MINUTE)
    return key


@router.get("/auth/info")
def info(db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Что умеет этот сервер. Клиенты спрашивают до входа."""
    return {"public": settings.is_public(), "mail": mailer.enabled(), "password_min": svc.password_min(),
            "pilot": who.pilot.callsign if who.pilot else "", "account": who.acc.nickname if who.acc else "",
            "google": settings.google_client_id if google_login.enabled() else "",
            "google_as": _google_as(db, who.acc), "has_password": bool(who.acc is None or who.acc.password_hash)}


def _google_as(db: Session, acc: Account | None) -> str:
    row = google_login.of(db, acc) if acc is not None else None
    return (row.display or "Google") if row is not None else ""


@router.post("/auth/register")
def register(body: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db),
             who: Who = Depends()) -> dict:
    limits.hit(f"new:{client_ip(request)}", 20 if settings.is_public() else 300, HOUR)
    try:
        acc, pilot = svc.register(db, body.nickname, body.password, display_name=body.display_name,
                                  client=body.client, me=who.pilot, keep=body.keep_current, pin=body.pin,
                                  consent=body.consent)
    except svc.AuthError as exc:
        raise _fail(exc) from exc
    return _entered(db, acc, pilot, body.client, body.device, request, response)


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    key = _guess_limits(request, body.nickname)
    try:
        acc, pilot = svc.login(db, body.nickname, body.password, client=body.client)
    except svc.AuthError as exc:
        raise _fail(exc) from exc
    limits.clear(key)
    return _entered(db, acc, pilot, body.client, body.device, request, response)


# ---------------------------------------------------------------- Google
@router.get("/auth/google/nonce")
def google_nonce(response: Response, st_gnonce: str | None = Cookie(default=None)) -> dict:
    """Одноразовая метка для кнопки: Google впишет её в пропуск, а cookie докажет, что браузер тот же."""
    if not google_login.enabled():
        raise HTTPException(503, {"code": "google_off"})
    nonce = st_gnonce if st_gnonce and len(st_gnonce) == 32 else google_login.new_nonce()   # вторая вкладка — та же
    response.set_cookie(google_login.NONCE_COOKIE, nonce, max_age=HOUR, httponly=True, samesite="lax",
                        path="/api/v1/auth")
    return {"nonce": nonce}


def _google_user(request: Request, credential: str) -> google_login.GoogleUser:
    limits.hit(f"google:{client_ip(request)}", 40, 15 * MINUTE)
    try:
        return google_login.verify(credential, request.cookies.get(google_login.NONCE_COOKIE, ""))
    except svc.AuthError as exc:
        raise _fail(exc) from exc


@router.post("/auth/google")
def google_enter(body: GoogleIn, request: Request, response: Response, db: Session = Depends(get_db),
                 who: Who = Depends()) -> dict:
    user = _google_user(request, body.credential)
    acc = google_login.account(db, user)
    try:
        if acc is not None and body.keep_current and who.pilot is not None and who.acc is None:
            raise svc.AuthError("google_taken", 409)     # просил аккаунт этому пилоту, а не вход в другой
        if acc is not None:
            acc, pilot = svc.enter(db, acc, body.client, "google")
        elif google_login.same_mail(db, user):
            raise svc.AuthError("google_link_first", 409)
        elif not body.nickname.strip():
            return {"new": True, "nickname": google_login.suggest(db, user), "email": user.email}
        else:
            limits.hit(f"new:{client_ip(request)}", 20 if settings.is_public() else 300, HOUR)
            acc, pilot = svc.register(db, body.nickname, "", display_name=body.nickname, client=body.client,
                                      me=who.pilot, keep=body.keep_current, pin=body.pin, consent=body.consent,
                                      google=user)
    except svc.AuthError as exc:
        db.rollback()
        raise _fail(exc) from exc
    response.delete_cookie(google_login.NONCE_COOKIE, path="/api/v1/auth")
    return _entered(db, acc, pilot, body.client, body.device, request, response)


@router.post("/auth/google/link")
def google_link(body: GoogleLinkIn, request: Request, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Привязать Google к своему аккаунту: дальше можно входить и так, и паролем."""
    acc = who.account()
    limits.hit(f"password:{acc.id}", 10, 15 * MINUTE)
    if not svc.check_password(acc, body.password):
        raise HTTPException(403, {"code": "bad_password"})
    user = _google_user(request, body.credential)
    try:
        google_login.link(db, acc, user)
    except svc.AuthError as exc:
        db.rollback()
        raise _fail(exc) from exc
    svc._audit(db, acc.id, "google_link", "web")
    db.commit()
    return {"google_as": user.email or "Google"}


@router.post("/auth/google/unlink")
def google_unlink(body: ConfirmIn, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    acc = who.account()
    limits.hit(f"password:{acc.id}", 10, 15 * MINUTE)
    if not acc.password_hash:
        raise HTTPException(409, {"code": "need_password"})     # иначе войти стало бы нечем
    if not svc.check_password(acc, body.password):
        raise HTTPException(403, {"code": "bad_password"})
    row = google_login.of(db, acc)
    if row is not None:
        db.delete(row)
        svc._audit(db, acc.id, "google_unlink", "web")
        db.commit()
    return {"google_as": ""}


def _confirm(db: Session, acc: Account, request: Request, password: str, credential: str) -> None:
    """Владелец ли у экрана: пароль, а если его нет — свежий вход через тот же Google."""
    if acc.password_hash or not credential:
        if not svc.check_password(acc, password):
            raise HTTPException(403, {"code": "bad_password"})
        return
    row = google_login.of(db, acc)
    if row is None or _google_user(request, credential).subject != row.subject:
        raise HTTPException(403, {"code": "google_other"})


@router.post("/auth/logout")
def logout(response: Response, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Выйти на этом устройстве; остальные — `/auth/sessions/{sid}/revoke`."""
    if who.acc is not None and who.sid:
        svc.revoke_session(db, who.acc, who.sid)
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.get("/auth/sessions")
def sessions(db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    return {"sessions": [
        {"sid": s.sid, "client": s.client, "device": s.device, "current": s.sid == who.sid,
         "created_at": s.created_at.isoformat() if s.created_at else None,
         "last_seen_at": s.last_seen_at.isoformat() if s.last_seen_at else None}
        for s in svc.live_sessions(db, who.account())
    ]}


@router.post("/auth/sessions/{sid}/revoke")
def revoke(sid: str, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    if not svc.revoke_session(db, who.account(), sid):
        raise HTTPException(404, {"code": "no_session"})
    return {"ok": True}


# ------------------------------------------------------------ вход по коду
@router.post("/auth/link-code")
def link_code(db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Код для другого устройства: вошли в вебе — десктоп входит по коду, пароль не вводя."""
    acc = who.account()
    limits.hit(f"code:{acc.id}", 20, HOUR)
    return {"code": svc.make_code(db, acc, "link"), "expires_minutes": svc.CODE_MINUTES["link"]}


@router.post("/auth/link")
def link(body: LinkIn, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    """Войти по коду. Прогресс старого профиля десктоп после этого отдаёт обычным обменом."""
    _code_limits(request)
    try:
        acc, _ = svc.use_code(db, body.code, "link")
    except svc.AuthError as exc:
        raise _fail(exc) from exc
    return _entered(db, acc, svc.primary_pilot(db, acc), body.client, body.device, request, response)


def _code_limits(request: Request) -> None:
    limits.hit(f"code-ip:{client_ip(request)}", 15, 15 * MINUTE)
    limits.hit("code-all", 600, HOUR)                # перебор со многих адресов сразу


@router.post("/auth/ticket")
def ticket(db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Пропуск на две минуты для «Мобильного модуля», открытого с этого сервера внутри десктопа."""
    acc = who.account()
    return {"callsign": who.pilot.callsign, "ticket": svc.make_code(db, acc, "login", who.pilot.id)}


# ------------------------------------------------------------ почта и пароль
@router.post("/auth/email")
def set_email(body: EmailIn, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Почта для восстановления. Пустая — убрать. Меняет её только тот, кто знает пароль."""
    acc = who.account()
    limits.hit(f"mail:{acc.id}", 5, HOUR)
    _confirm(db, acc, request, body.password, body.google)
    addr = body.email.strip()
    if addr and not mailer.valid_email(addr):
        raise HTTPException(400, {"code": "bad_email"})
    if addr and not mailer.enabled():
        raise HTTPException(503, {"code": "mail_off"})
    acc.email, acc.email_verified = addr, False
    db.commit()
    if addr:
        code = svc.make_code(db, acc, "email")
        tasks.add_task(mailer.send_code, "email", addr, who.pilot.interface_language, acc.nickname, code,
                       svc.CODE_MINUTES["email"])
    return {"email": addr, "verified": False}


@router.post("/auth/email/confirm")
def confirm_email(body: CodeIn, request: Request, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    acc = who.account()
    _code_limits(request)
    try:
        svc.use_code(db, body.code, "email", acc)
    except svc.AuthError as exc:
        raise HTTPException(400, {"code": exc.code}) from exc
    acc.email_verified = True
    db.commit()
    return {"email": acc.email, "verified": True}


@router.post("/auth/forgot")
def forgot(body: ForgotIn, request: Request, tasks: BackgroundTasks, db: Session = Depends(get_db)) -> dict:
    """Код на подтверждённую почту. Ответ всегда один: есть ли такой ник, он не выдаёт."""
    if not mailer.enabled():
        raise HTTPException(503, {"code": "mail_off"})
    limits.hit(f"forgot-ip:{client_ip(request)}", 10, HOUR)
    limits.hit(f"forgot:{svc.normalize_nick(body.nickname)}", 3, HOUR)
    acc = svc.find_account(db, body.nickname)
    if acc is not None and acc.email and acc.email_verified:
        # Само письмо — после ответа: по его задержке адрес тоже не угадать.
        tasks.add_task(mailer.send_code, "reset", acc.email, svc.primary_pilot(db, acc).interface_language,
                       acc.nickname, svc.make_code(db, acc, "reset"), svc.CODE_MINUTES["reset"])
    return {"ok": True, "expires_minutes": svc.CODE_MINUTES["reset"]}


@router.post("/auth/reset")
def reset(body: ResetIn, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    """Новый пароль по коду из письма; на всех устройствах нужно войти заново."""
    _code_limits(request)
    limits.hit(f"reset:{svc.normalize_nick(body.nickname)}", 10, HOUR)
    acc = svc.find_account(db, body.nickname)
    try:
        err = svc.validate_password(body.password)   # до кода: иначе он пропал бы зря
        if err:
            raise svc.AuthError(err, 400)
        if acc is None:
            raise svc.AuthError("bad_code", 401)
        svc.use_code(db, body.code, "reset", acc)
        svc.set_password(db, acc, body.password, "reset_password")
    except svc.AuthError as exc:
        raise _fail(exc) from exc
    return _entered(db, acc, svc.primary_pilot(db, acc), "web", "", request, response)


@router.post("/auth/password")
def change_password(body: PasswordIn, request: Request, response: Response, db: Session = Depends(get_db),
                    who: Who = Depends()) -> dict:
    acc = who.account()
    limits.hit(f"password:{acc.id}", 10, 15 * MINUTE)
    _confirm(db, acc, request, body.old, body.google)
    try:
        svc.set_password(db, acc, body.new, "change_password")
    except svc.AuthError as exc:
        raise _fail(exc) from exc
    db.refresh(who.pilot)
    return _entered(db, acc, who.pilot, "web", "", request, response)


@router.get("/me/summary")
def me_summary(db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Кто я, рейтинг, успехи и где остановился — одним ответом после входа."""
    if who.pilot is None:
        raise HTTPException(401, {"code": "login_required"})
    # Старый вход без аккаунта: сводку всё равно отдаём — по пилоту.
    return svc.summary_payload(db, who.acc or _synthetic_account(db, who.pilot), who.pilot)


def _synthetic_account(db: Session, pilot: Pilot) -> Account:
    """Аккаунт-обёртка для пилота, вошедшего по PIN до появления аккаунтов.

    Ничего не пишет в базу: нужен только для формы ответа. Так `/me/summary`
    работает и со старыми сессиями, и переход на аккаунты не ломает вход.
    """
    acc = Account(id=-pilot.id, nickname=pilot.callsign,
                  display_name=pilot.display_name or pilot.callsign)
    return acc


@router.get("/leaderboard")
def leaderboard(limit: int = 50, db: Session = Depends(get_db), who: Who = Depends()) -> dict:
    """Рейтинг по XP: только те, кто сам включил участие, и только то, что видно на доске."""
    from app import api_achievements
    from app.accounts import _best_cpm
    from app.missions_service import rank_for

    if settings.is_public() and who.pilot is None:
        raise HTTPException(401, {"code": "login_required"})
    rows = (db.query(Pilot).filter(Pilot.in_rating.is_(True), Pilot.is_guest.is_not(True))
            .order_by(Pilot.xp.desc(), Pilot.id).limit(max(1, min(200, limit))).all())
    return {"total": len(rows), "leaders": [
        {"place": i, "callsign": p.callsign, "rank_name": rank_for(int(p.xp or 0))[0], "xp": int(p.xp or 0),
         "best_cpm": _best_cpm(db, p.id)[0], "achievements_done": api_achievements.counts(db, p.id)[0]}
        for i, p in enumerate(rows, 1)]}


@router.get("/accounts/count")
def accounts_count(request: Request, db: Session = Depends(get_db)) -> dict:
    """Маленький счётчик в окне входа: всего с аккаунтом и сейчас в сети. Вход не нужен."""
    limits.hit(f"count:{client_ip(request)}", 60, MINUTE)
    return svc.head_count(db)
