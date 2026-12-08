"""Вход по нику и сводка успехов: `/api/v1/auth/*`, `/api/v1/me/summary`.

Работающая часть закладных из `docs/web/ACCOUNTS_AND_SYNC.md`.
Три клиента ходят сюда одинаково; отличается только способ хранения токена:
веб — cookie, мобильный — `Authorization: Bearer`, десктоп — хранилище ОС.
"""

from __future__ import annotations

from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import accounts as svc
from app.accounts_models import Account
from app.auth_deps import COOKIE, get_optional_pilot
from app.db import get_db
from app.pilots import Pilot, make_token

router = APIRouter(prefix="/api/v1", tags=["accounts"])

COOKIE_MAX_AGE = 90 * 24 * 3600


class RegisterIn(BaseModel):
    nickname: str = Field(default="", max_length=64)
    # Пароль обязателен: после переустановки системы только он и останется.
    password: str = Field(default="", max_length=128)
    display_name: str = Field(default="", max_length=128)
    client: str = Field(default="web", max_length=24)


class LoginIn(BaseModel):
    nickname: str = Field(default="", max_length=64)
    password: str = Field(default="", max_length=128)
    client: str = Field(default="web", max_length=24)
    device: str = Field(default="", max_length=120)


class LinkCodeIn(BaseModel):
    purpose: str = Field(default="link", max_length=16)


def _account_by_token(db: Session, token: str | None) -> Account | None:
    """Аккаунт по токену: сначала сессия (`sid`), затем сам пилот (старый вход)."""
    from app.pilots import decode_token

    pid = decode_token(token) if token else None
    if pid is None:
        return None
    pilot = db.get(Pilot, pid)
    if pilot is None:
        return None
    acc = (
        db.query(Account)
        .join(__import__("app.accounts_models", fromlist=["AccountPilot"]).AccountPilot,
              __import__("app.accounts_models", fromlist=["AccountPilot"]).AccountPilot.account_id == Account.id)
        .filter(__import__("app.accounts_models", fromlist=["AccountPilot"]).AccountPilot.pilot_id == pilot.id)
        .first()
    )
    return acc


def _token_for(db: Session, acc: Account, pilot: Pilot, client: str, device: str,
               user_agent: str, ip: str) -> str:
    """Токен пилота (совместимость с текущими клиентами) + сессия аккаунта."""
    sess = svc.open_session(db, acc, client=client, device=device, user_agent=user_agent, ip=ip)
    # sid кладём рядом с пилотом: существующие маршруты читают `sub` как pilot_id,
    # а новый код может опереться на `sid` для отзыва конкретной сессии.
    token = make_token(pilot.id)
    return token, sess.sid


def _cookie(response: Response, token: str) -> None:
    response.set_cookie(
        COOKIE, token, max_age=COOKIE_MAX_AGE, httponly=True,
        samesite="lax", secure=False, path="/",
    )


@router.post("/auth/register")
def register(body: RegisterIn, request: Request, response: Response,
             db: Session = Depends(get_db)) -> dict:
    try:
        acc, pilot = svc.register(db, body.nickname, body.password,
                                  display_name=body.display_name, client=body.client)
    except svc.AuthError as exc:
        raise HTTPException(exc.status, {"code": exc.code}) from exc
    token, sid = _token_for(db, acc, pilot, body.client, "",
                            request.headers.get("user-agent", ""),
                            request.client.host if request.client else "")
    _cookie(response, token)
    return {"token": token, "sid": sid,
            "summary": svc.summary_payload(db, acc, pilot)}


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response,
          db: Session = Depends(get_db)) -> dict:
    try:
        acc, pilot = svc.login(db, body.nickname, body.password, client=body.client)
    except svc.AuthError as exc:
        raise HTTPException(exc.status, {"code": exc.code}) from exc
    token, sid = _token_for(db, acc, pilot, body.client, body.device,
                            request.headers.get("user-agent", ""),
                            request.client.host if request.client else "")
    _cookie(response, token)
    return {"token": token, "sid": sid,
            "summary": svc.summary_payload(db, acc, pilot)}


@router.post("/auth/logout")
def logout(response: Response, db: Session = Depends(get_db),
           st_token: str | None = Cookie(default=None)) -> dict:
    acc = _account_by_token(db, st_token)
    if acc is not None:
        for s in svc.live_sessions(db, acc):
            svc.revoke_session(db, acc, s.sid)
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.get("/auth/sessions")
def sessions(db: Session = Depends(get_db), st_token: str | None = Cookie(default=None)) -> dict:
    acc = _account_by_token(db, st_token)
    if acc is None:
        raise HTTPException(401, {"code": "login_required"})
    return {"sessions": [
        {"sid": s.sid, "client": s.client, "device": s.device,
         "created_at": s.created_at.isoformat() if s.created_at else None,
         "last_seen_at": s.last_seen_at.isoformat() if s.last_seen_at else None}
        for s in svc.live_sessions(db, acc)
    ]}


@router.post("/auth/sessions/{sid}/revoke")
def revoke(sid: str, db: Session = Depends(get_db), st_token: str | None = Cookie(default=None)) -> dict:
    acc = _account_by_token(db, st_token)
    if acc is None:
        raise HTTPException(401, {"code": "login_required"})
    if not svc.revoke_session(db, acc, sid):
        raise HTTPException(404, {"code": "no_session"})
    return {"ok": True}


@router.post("/auth/link-code")
def link_code(body: LinkCodeIn, db: Session = Depends(get_db),
              st_token: str | None = Cookie(default=None)) -> dict:
    acc = _account_by_token(db, st_token)
    if acc is None:
        raise HTTPException(401, {"code": "login_required"})
    code = svc.make_link_code(db, acc, purpose=body.purpose)
    return {"code": code, "expires_minutes": 30}


@router.get("/me/summary")
def me_summary(db: Session = Depends(get_db), st_token: str | None = Cookie(default=None),
               authorization: str | None = Header(default=None)) -> dict:
    """Кто я, рейтинг, успехи и где остановился — одним ответом после входа."""
    from app.auth_deps import _bearer_token

    token = st_token or _bearer_token(authorization)
    pid = None
    if token:
        from app.pilots import decode_token

        pid = decode_token(token)
    if pid is None:
        raise HTTPException(401, {"code": "login_required"})
    pilot = db.get(Pilot, pid)
    if pilot is None:
        raise HTTPException(401, {"code": "login_required"})
    acc = _account_by_token(db, token)
    if acc is None:
        # Старый вход без аккаунта: сводку всё равно отдаём — по пилоту.
        acc = _synthetic_account(db, pilot)
    return svc.summary_payload(db, acc, pilot)


def _synthetic_account(db: Session, pilot: Pilot) -> Account:
    """Аккаунт-обёртка для пилота, вошедшего по PIN до появления аккаунтов.

    Ничего не пишет в базу: нужен только для формы ответа. Так `/me/summary`
    работает и со старыми сессиями, и переход на аккаунты не ломает вход.
    """
    acc = Account(id=-pilot.id, nickname=pilot.callsign,
                  display_name=pilot.display_name or pilot.callsign)
    return acc


@router.get("/leaderboard")
def leaderboard(limit: int = 50, db: Session = Depends(get_db)) -> dict:
    """Рейтинг: пилоты по XP. Без личных данных — только то, что видно на доске."""
    from app.accounts_models import PilotSummary

    rows = (
        db.query(PilotSummary)
        .order_by(PilotSummary.rating_points.desc())
        .limit(max(1, min(200, limit)))
        .all()
    )
    out = []
    for i, r in enumerate(rows, start=1):
        pilot = db.get(Pilot, r.pilot_id)
        out.append({
            "place": i,
            "callsign": pilot.callsign if pilot else "",
            "rank_name": r.rank_name,
            "xp": r.xp,
            "best_cpm": r.best_cpm,
            "achievements_done": r.achievements_done,
        })
    return {"leaders": out, "total": len(out)}
