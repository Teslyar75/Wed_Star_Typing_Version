"""Аккаунты: вход по нику, сессии, сводка успехов для `/me/summary`.

Закладная и решения — `docs/web/ACCOUNTS_AND_SYNC.md`. Здесь работающая часть:
регистрация, вход, выход, отзыв сессии и пересборка `pilot_summary` из реальных
таблиц прогресса. Маршруты — `app/api_accounts.py`.

Главный сценарий, ради которого это написано: человек переустановил систему,
поставил десктоп (или открыл веб), ввёл ник и пароль — и получил обратно
звания, XP, рейтинг, достижения, слова и «где остановился».

Правила, которые здесь соблюдаются:

* **Ник — это вход, позывной — это профиль.** Ник уникален без регистра, позывной
  (`pilots.callsign`) тоже; при регистрации они совпадают по умолчанию.
* **Пароль обязателен.** PIN жил в файле на старом диске и после переустановки
  его нет — без пароля войти было бы нечем.
* **Свой прогресс отдаётся только владельцу сессии.** Ник — публичный, данные — нет.
* **`pilot_summary` — кэш, а не источник правды.** Считается из таблиц прогресса
  и пересобирается целиком, а не «дописывается».
"""

from __future__ import annotations

import hashlib
import re
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.accounts_models import (
    Account,
    AccountAudit,
    AccountPilot,
    AccountSession,
    PilotAchievement,
    PilotSummary,
)
from app.config import settings
from app.pilots import SESSION_TTL_DAYS, Pilot, hash_pin, rank_for, verify_pin

NICK_RE = re.compile(r"^[0-9A-Za-z._-][0-9A-Za-z._\- ]{1,31}$")

# Сложность пароля не требуем намеренно: длинный надёжнее, чем «заглавная+цифра+символ», которую забывают.
# Длина — как у кода доступа: на своём компьютере от 4 знаков, на открытом сервере, где пароли подбирают, от 8.
PASSWORD_MIN = 4
PASSWORD_MIN_PUBLIC = 8


def password_min() -> int:
    return PASSWORD_MIN_PUBLIC if settings.is_public() else PASSWORD_MIN


class AuthError(Exception):
    """Ошибка входа с кодом для клиента и HTTP-статусом."""

    def __init__(self, code: str, status: int = 400, detail: str = "") -> None:
        super().__init__(code)
        self.code, self.status, self.detail = code, status, detail


def normalize_nick(nick: str) -> str:
    """Ник в каноническом виде: без пробелов по краям, без двойных, нижний регистр."""
    return " ".join((nick or "").split()).casefold()


def validate_nick(nick: str) -> str:
    """Пустая строка — ник годен; иначе код ошибки."""
    n = " ".join((nick or "").split())
    if len(n) < 2:
        return "nick_short"
    if len(n) > 32:
        return "nick_long"
    if not NICK_RE.match(n):
        return "nick_chars"
    return ""


def validate_password(pw: str) -> str:
    if len(pw or "") < password_min():
        return "password_short"
    if len(pw) > 128:
        return "password_long"
    return ""


def hash_password(pw: str) -> str:
    """bcrypt, как у пилотов: одна схема паролей на весь сервис."""
    return hash_pin(pw)


def verify_password(pw: str, hashed: str) -> bool:
    return verify_pin(pw, hashed)


def _audit(db: Session, account_id: int | None, action: str, client: str, detail: str = "") -> None:
    db.add(AccountAudit(account_id=account_id, action=action, client=client, detail=detail))


def account_of(db: Session, pilot: Pilot | None) -> Account | None:
    if pilot is None:
        return None
    return (db.query(Account).join(AccountPilot, AccountPilot.account_id == Account.id)
            .filter(AccountPilot.pilot_id == pilot.id, Account.deleted_at.is_(None)).first())


def find_account(db: Session, nick: str) -> Account | None:
    return (db.query(Account).filter(func.lower(Account.nickname) == normalize_nick(nick),
                                     Account.deleted_at.is_(None)).first())


def find_pilot(db: Session, callsign: str) -> Pilot | None:
    """Позывной без учёта регистра. Не `lower()` в базе: SQLite не понимает кириллицу."""
    key = normalize_nick(callsign)
    row = db.query(Pilot).filter(Pilot.callsign == callsign.strip()).first()
    return row or next((p for p in db.query(Pilot).all() if normalize_nick(p.callsign) == key), None)


def primary_pilot(db: Session, acc: Account) -> Pilot:
    links = db.query(AccountPilot).filter(AccountPilot.account_id == acc.id).order_by(
        AccountPilot.is_primary.desc(), AccountPilot.id).all()
    for link in links:
        pilot = db.get(Pilot, link.pilot_id)
        if pilot is not None:
            return pilot
    # Профиля не осталось: заводим новый. Чужой с тем же позывным не берём — пароль аккаунта
    # не доказывает, что профиль его.
    base, n = acc.nickname[:28], 1
    callsign = base
    while find_pilot(db, callsign) is not None:
        n += 1
        callsign = f"{base} {n}"
    return _new_pilot(db, acc, callsign)


def _new_pilot(db: Session, acc: Account, callsign: str) -> Pilot:
    pilot = Pilot(callsign=callsign, display_name=acc.display_name or callsign, skin="spaceship", accent="cyan")
    db.add(pilot)
    db.flush()
    _own(db, acc, pilot)
    return pilot


def _own(db: Session, acc: Account, pilot: Pilot) -> None:
    db.add(AccountPilot(account_id=acc.id, pilot_id=pilot.id, role="owner", is_primary=True))
    db.flush()


def register(
    db: Session, nick: str, password: str, display_name: str = "", client: str = "web",
    *, me: Pilot | None = None, keep: bool = False, pin: str | None = None, consent: str = "", google=None,
) -> tuple[Account, Pilot]:
    """Новый аккаунт по нику. Пароль обязателен; с `google` (google_login.GoogleUser) — не нужен.

    Готовый профиль достаётся аккаунту, только если человек доказал, что профиль его:
    он вошёл этим пилотом (`me` и `keep`) или знает код доступа занятого позывного.
    """
    err = validate_nick(nick) or ("" if google else validate_password(password))
    if err:
        raise AuthError(err, 400)
    if settings.is_public() and consent not in ("self", "parent"):
        raise AuthError("consent_required", 400)
    if find_account(db, nick) is not None:
        raise AuthError("nick_taken", 409)
    nick = " ".join(nick.split())
    same = find_pilot(db, nick)
    if keep and me is not None and account_of(db, me) is None:
        pilot = me
        if same is not None and same.id != me.id:
            raise AuthError("nick_taken", 409)       # позывной занят другим пилотом
    else:
        pilot = same
        if pilot is not None and not (me is not None and me.id == pilot.id):
            if account_of(db, pilot) is not None:
                raise AuthError("nick_taken", 409)
            _prove(pilot, pin)
        elif pilot is not None and account_of(db, pilot) is not None:
            raise AuthError("nick_taken", 409)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    acc = Account(
        nickname=nick,
        display_name=(display_name or nick).strip(),
        password_hash="" if google else hash_password(password),
        age_consent=consent if consent in ("self", "parent") else "",
        accepted_terms_at=now,
        last_login_at=now,
    )
    db.add(acc)
    db.flush()
    if pilot is None:
        pilot = _new_pilot(db, acc, nick)
    else:
        pilot.is_guest = False
        _own(db, acc, pilot)
    if google:
        from app import google_login
        google_login.link(db, acc, google)
    _audit(db, acc.id, "register", client, "google" if google else "")
    db.commit()
    db.refresh(acc)
    db.refresh(pilot)
    return acc, pilot


def _prove(pilot: Pilot, pin: str | None) -> None:
    """Позывной занят пилотом без аккаунта: забрать его может только тот, кто знает код."""
    from app.api_pilots import _pin_fail, _pin_locked, _pin_ok

    if not pilot.pin_hash:
        if settings.is_public():
            raise AuthError("nick_taken", 409)       # кода нет — доказать нечем
        return
    if pin is None or pin == "":
        raise AuthError("pin_needed", 409)
    wait = _pin_locked(pilot.callsign)
    if wait > 0:
        raise AuthError("pin_locked", 429, str(int(wait) + 1))
    if not verify_pin(pin, pilot.pin_hash):
        _pin_fail(pilot.callsign)
        raise AuthError("bad_pin", 401)
    _pin_ok(pilot.callsign)


_NOBODY = ""


def check_password(acc: Account | None, password: str) -> bool:
    """Для несуществующего ника считаем столько же: по времени ответа ники не перебрать."""
    global _NOBODY
    if acc is None or not acc.password_hash:
        _NOBODY = _NOBODY or hash_password(secrets.token_hex(16))
        verify_password(password, _NOBODY)
        return False
    return verify_password(password, acc.password_hash)


def login(db: Session, nick: str, password: str, client: str = "web") -> tuple[Account, Pilot]:
    """Вход по нику и паролю. Пароль — единственный способ после переустановки."""
    acc = find_account(db, nick)
    if not check_password(acc, password):
        raise AuthError("bad_credentials", 401)
    return enter(db, acc, client)


def enter(db: Session, acc: Account, client: str, how: str = "") -> tuple[Account, Pilot]:
    """Личность уже доказана паролем или Google."""
    acc.last_login_at = datetime.now(timezone.utc).replace(tzinfo=None)
    pilot = primary_pilot(db, acc)
    _audit(db, acc.id, "login", client, how)
    db.commit()
    db.refresh(acc)
    db.refresh(pilot)
    return acc, pilot


def set_password(db: Session, acc: Account, password: str, action: str) -> None:
    """Новый пароль. Все прежние входы, в том числе по коду доступа, перестают действовать."""
    err = validate_password(password)
    if err:
        raise AuthError(err, 400)
    acc.password_hash = hash_password(password)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for s in live_sessions(db, acc):
        s.revoked_at = now
    for link in db.query(AccountPilot).filter(AccountPilot.account_id == acc.id):
        pilot = db.get(Pilot, link.pilot_id)
        if pilot is not None:
            pilot.auth_epoch = int(pilot.auth_epoch or 0) + 1
            if settings.is_public():
                pilot.pin_hash = ""                  # короткий код мог знать и чужой
    _audit(db, acc.id, action, "api")
    db.commit()


def open_session(db: Session, acc: Account, client: str, device: str = "",
                 user_agent: str = "", ip: str = "") -> AccountSession:
    """Сессия на устройство. `sid` кладётся в JWT — её можно отозвать поштучно."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    s = AccountSession(
        account_id=acc.id,
        sid=secrets.token_urlsafe(24),
        client=client,
        device=(device or "")[:120],
        user_agent=(user_agent or "")[:255],
        ip_hash=hashlib.sha256((ip or "").encode()).hexdigest()[:32] if ip else "",
        created_at=now,
        last_seen_at=now,
        expires_at=now + timedelta(days=SESSION_TTL_DAYS),
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


def live_sessions(db: Session, acc: Account) -> list[AccountSession]:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    return (
        db.execute(
            select(AccountSession)
            .where(AccountSession.account_id == acc.id, AccountSession.revoked_at.is_(None))
            .where((AccountSession.expires_at.is_(None)) | (AccountSession.expires_at > now))
            .order_by(AccountSession.created_at.desc())
        )
        .scalars()
        .all()
    )


def revoke_session(db: Session, acc: Account, sid: str) -> bool:
    s = (
        db.execute(
            select(AccountSession).where(
                AccountSession.account_id == acc.id, AccountSession.sid == sid
            )
        )
        .scalars()
        .first()
    )
    if s is None or s.revoked_at is not None:
        return False
    s.revoked_at = datetime.now(timezone.utc).replace(tzinfo=None)
    _audit(db, acc.id, "revoke_session", s.client, sid[:8])
    db.commit()
    return True


# Коды: без похожих знаков (0/O, 1/I/L), чтобы их можно было продиктовать.
CODE_CHARS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
CODE_LEN = 8
#: Сколько минут живёт код. login — для «Мобильного модуля»: длинный, его никто не вводит.
CODE_MINUTES = {"link": 30, "reset": 30, "email": 60, "login": 2}


def clean_code(code: str) -> str:
    return re.sub(r"[^0-9A-Za-z_-]", "", code or "").replace("-", "").upper()


def _digest(purpose: str, code: str) -> str:
    """В базе только хеш: утечка базы не даёт войти по ещё живому коду."""
    return hashlib.sha256(f"{purpose}:{code}".encode()).hexdigest()[:32]


def make_code(db: Session, acc: Account, purpose: str, pilot_id: int | None = None) -> str:
    """Одноразовый код. Прежние коды этого вида перестают действовать."""
    from app.accounts_models import AccountLinkCode

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    long = purpose == "login"
    code = secrets.token_hex(24).upper() if long else "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN))
    old = db.query(AccountLinkCode).filter(AccountLinkCode.account_id == acc.id, AccountLinkCode.purpose == purpose)
    if not long:                                     # окно модуля и обмен просят билеты одновременно
        old.delete()
    else:
        old.filter(AccountLinkCode.expires_at < now).delete()
    db.add(AccountLinkCode(code=_digest(purpose, code), account_id=acc.id, pilot_id=pilot_id, purpose=purpose,
                           created_at=now, expires_at=now + timedelta(minutes=CODE_MINUTES[purpose])))
    if not long:
        _audit(db, acc.id, "code", "api", purpose)
    db.commit()
    return code


def use_code(db: Session, code: str, purpose: str, acc: Account | None = None) -> tuple[Account, int | None]:
    """(аккаунт, пилот) по коду; второй раз тот же код не сработает."""
    from app.accounts_models import AccountLinkCode

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    q = db.query(AccountLinkCode).filter(
        AccountLinkCode.code == _digest(purpose, clean_code(code)), AccountLinkCode.purpose == purpose,
        AccountLinkCode.used_at.is_(None), AccountLinkCode.expires_at > now)
    if acc is not None:
        q = q.filter(AccountLinkCode.account_id == acc.id)
    row = q.first()
    owner = db.get(Account, row.account_id) if row is not None else None
    # Второе условие — от двух одновременных запросов с одним кодом.
    if owner is None or owner.deleted_at is not None or not q.update(
            {AccountLinkCode.used_at: now}, synchronize_session=False):
        db.rollback()
        raise AuthError("bad_code", 401)
    db.commit()
    return owner, row.pilot_id


# --------------------------------------------------------------------------- сводка


def _known_words(db: Session, pilot_id: int) -> int:
    """Сколько слов пилот знает: английские карточки и слова остальных языков."""
    from app.api_english import CardProgress
    from app.language_progress import LanguageWordProgress as Word

    cards = select(func.count()).select_from(CardProgress).where(
        CardProgress.pilot_id == pilot_id, CardProgress.known >= 1)
    words = select(func.count()).select_from(Word).where(Word.pilot_id == pilot_id, Word.known.is_(True))
    return int(db.scalar(cards) or 0) + int(db.scalar(words) or 0)


def _best_cpm(db: Session, pilot_id: int) -> tuple[int, int]:
    """(лучший CPM, последний CPM) из полётов; 0,0 — если полётов не было.

    `first()`, а не `scalar()`: у последнего полёта строк может быть много, а
    `scalar()` на множестве бросает MultipleResultsFound — и рекорд молча
    превращался в 0. Ошибку не глушим: пусть падает громко, чем врёт тихо.
    """
    from app.sessions import TypingSession

    best_row = (
        db.query(TypingSession.cpm)
        .filter(TypingSession.pilot_id == pilot_id)
        .order_by(TypingSession.cpm.desc())
        .first()
    )
    last_row = (
        db.query(TypingSession.cpm)
        .filter(TypingSession.pilot_id == pilot_id)
        .order_by(TypingSession.id.desc())
        .first()
    )
    best = int(round(best_row[0])) if best_row and best_row[0] else 0
    last = int(round(last_row[0])) if last_row and last_row[0] else 0
    return best, last


def _streak_days(db: Session, pilot_id: int) -> tuple[int, str]:
    """Серия дней подряд с полётами и последний такой день (YYYY-MM-DD)."""
    from app.sessions import TypingSession

    rows = db.scalars(select(TypingSession.created_at).where(
        TypingSession.pilot_id == pilot_id, TypingSession.created_at.is_not(None))
        .order_by(TypingSession.created_at.desc()).limit(5000))
    parsed = list({r.date() for r in rows})
    if not parsed:
        return 0, ""
    parsed.sort(reverse=True)
    streak = 1
    for prev, cur in zip(parsed, parsed[1:]):
        if (prev - cur).days == 1:
            streak += 1
        elif (prev - cur).days == 0:
            continue
        else:
            break
    return streak, parsed[0].isoformat()


def _earned(db: Session, pilot_id: int) -> list[PilotAchievement]:
    return (
        db.execute(
            select(PilotAchievement)
            .where(PilotAchievement.pilot_id == pilot_id)
            .order_by(PilotAchievement.earned_at.desc())
        )
        .scalars()
        .all()
    )


def rebuild_summary(db: Session, pilot: Pilot, acc: Account | None = None) -> PilotSummary:
    """Пересобрать снимок успехов целиком из таблиц прогресса.

    Не «дописывает» поля, а считает заново: в этом весь смысл кэша. Если данные
    разошлись с кэшем, побеждают данные.
    """
    xp = int(pilot.xp or 0)
    rank_name, rank_lo, rank_hi = rank_for(xp)
    best_cpm, last_cpm = _best_cpm(db, pilot.id)
    words = _known_words(db, pilot.id)
    streak, last_day = _streak_days(db, pilot.id)
    from app import api_achievements

    api_achievements.evaluate(db, pilot)
    done, total = api_achievements.counts(db, pilot.id)

    row = db.get(PilotSummary, pilot.id)
    if row is None:
        row = PilotSummary(pilot_id=pilot.id)
        db.add(row)
    row.account_id = acc.id if acc is not None else row.account_id
    row.xp = xp
    row.rank_name = rank_name
    row.rank_lo = rank_lo
    row.rank_hi = rank_hi
    row.rating_points = xp
    row.rating_place = _rating_place(db, xp)
    row.best_cpm = best_cpm
    row.last_cpm = last_cpm
    row.streak_days = streak
    row.last_day = last_day
    row.words_known = words
    row.achievements_done = done
    row.achievements_total = total
    row.updated_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    db.refresh(row)
    return row


def _rating_place(db: Session, xp: int) -> int | None:
    """Место по очкам: сколько пилотов строго больше. Дёшево, без полного лидерборда."""
    try:
        higher = db.query(func.count(Pilot.id)).filter(Pilot.xp > xp).scalar() or 0
        return int(higher) + 1
    except Exception:  # noqa: BLE001
        return None


def summary_payload(db: Session, acc: Account, pilot: Pilot) -> dict:
    """Ответ `/me/summary`: кто я, рейтинг, успехи, где остановился.

    Один запрос — один ответ: клиент ничего не собирает сам и не знает таблиц.
    """
    # Пересобираем всегда: снимок — кэш, и если прогресс изменился мимо нас
    # (полёт, карточка, язык), устаревшая строка покажет человеку неправду.
    # Стоимость — несколько COUNT по индексированным полям, это дешевле ошибки.
    row = rebuild_summary(db, pilot, acc)
    earned = _earned(db, pilot.id)
    return {
        "account": {
            "nickname": acc.nickname,
            "display_name": acc.display_name or acc.nickname,
            "email": acc.email,
            "email_verified": bool(acc.email_verified),
            "is_teacher": bool(acc.is_teacher),
        },
        "pilot": {
            "id": pilot.id,
            "callsign": pilot.callsign,
            "skin": pilot.skin,
            "accent": pilot.accent,
            "avatar": pilot.avatar_data,
            "interface_language": pilot.interface_language,
            "learning_language": pilot.learning_language,
        },
        "summary": {
            "xp": row.xp,
            "rank_name": row.rank_name,
            "rank_lo": row.rank_lo,
            "rank_hi": row.rank_hi,
            "rating_points": row.rating_points,
            "rating_place": row.rating_place,
            "best_cpm": row.best_cpm,
            "last_cpm": row.last_cpm,
            "streak_days": row.streak_days,
            "last_day": row.last_day,
            "words_known": row.words_known,
            "achievements_done": row.achievements_done,
            "achievements_total": row.achievements_total,
            "last_zone": row.last_zone,
            "last_lang": row.last_lang,
            "updated_at": row.updated_at.isoformat() if row.updated_at else None,
        },
        "achievements": [
            {"id": a.achievement_id, "earned_at": a.earned_at.isoformat() if a.earned_at else None,
             "value": a.value}
            for a in earned
        ],
        "sessions": [
            {"sid": s.sid, "client": s.client, "device": s.device,
             "created_at": s.created_at.isoformat() if s.created_at else None}
            for s in live_sessions(db, acc)
        ],
    }


# ----------------------------------------------------------------- сколько нас
ONLINE_FOR = timedelta(minutes=5)


def head_count(db: Session) -> dict[str, int]:
    """Сколько всего аккаунтов и скольких видели за последние минуты. Только числа, без имён."""
    alive = db.query(Account.id).filter(Account.deleted_at.is_(None), Account.is_guest.is_(False))
    since = datetime.now(timezone.utc).replace(tzinfo=None) - ONLINE_FOR
    online = (alive.join(AccountSession, AccountSession.account_id == Account.id)
              .filter(AccountSession.revoked_at.is_(None), AccountSession.last_seen_at >= since)
              .distinct().count())
    return {"accounts": alive.count(), "online": online}
