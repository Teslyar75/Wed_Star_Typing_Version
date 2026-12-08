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
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.accounts_models import (
    AchievementCatalog,
    Account,
    AccountAudit,
    AccountPilot,
    AccountSession,
    PilotAchievement,
    PilotSummary,
)
from app.pilots import Pilot, hash_pin, rank_for, verify_pin

SESSION_TTL_DAYS = 90
NICK_RE = re.compile(r"^[0-9A-Za-z._-][0-9A-Za-z._\- ]{1,31}$")

# Пароль: не короче 8, без пробелов по краям. Сложность не требуем намеренно:
# длинный пароль надёжнее, чем «заглавная+цифра+символ», которую забывают.
PASSWORD_MIN = 8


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
    if len(pw or "") < PASSWORD_MIN:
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


def _ensure_pilot(db: Session, acc: Account, nick: str) -> Pilot:
    """Профиль для аккаунта: основной, либо созданный под тот же ник."""
    link = (
        db.execute(
            select(AccountPilot).where(
                AccountPilot.account_id == acc.id, AccountPilot.is_primary.is_(True)
            )
        )
        .scalars()
        .first()
    )
    if link is not None:
        pilot = db.get(Pilot, link.pilot_id)
        if pilot is not None:
            return pilot
    # Профиля нет — берём пилота с тем же позывным (переезд со старого десктопа)
    # и привязываем, а не создаём второй пустой профиль.
    pilot = db.query(Pilot).filter(func.lower(Pilot.callsign) == nick).first()
    if pilot is None:
        pilot = Pilot(
            callsign=nick,
            display_name=acc.display_name or nick,
            skin="spaceship",
            accent="cyan",
        )
        db.add(pilot)
        db.flush()
    db.add(AccountPilot(account_id=acc.id, pilot_id=pilot.id, role="owner", is_primary=True))
    db.flush()
    return pilot


def register(
    db: Session, nick: str, password: str, display_name: str = "", client: str = "web"
) -> tuple[Account, Pilot]:
    """Новый аккаунт по нику. Пароль обязателен."""
    key = normalize_nick(nick)
    err = validate_nick(nick) or validate_password(password)
    if err:
        raise AuthError(err, 400)
    exists = db.query(Account).filter(func.lower(Account.nickname) == key).first()
    if exists is not None:
        raise AuthError("nick_taken", 409)
    acc = Account(
        nickname=" ".join(nick.split()),
        display_name=(display_name or nick).strip(),
        password_hash=hash_password(password),
        accepted_terms_at=datetime.now(timezone.utc).replace(tzinfo=None),
        last_login_at=datetime.now(timezone.utc).replace(tzinfo=None),
    )
    db.add(acc)
    db.flush()
    pilot = _ensure_pilot(db, acc, key)
    _audit(db, acc.id, "register", client)
    db.commit()
    db.refresh(acc)
    db.refresh(pilot)
    return acc, pilot


def login(db: Session, nick: str, password: str, client: str = "web") -> tuple[Account, Pilot]:
    """Вход по нику и паролю. Пароль — единственный способ после переустановки."""
    key = normalize_nick(nick)
    acc = db.query(Account).filter(func.lower(Account.nickname) == key).first()
    if acc is None or acc.deleted_at is not None:
        raise AuthError("no_account", 401)
    if not acc.password_hash or not verify_password(password, acc.password_hash):
        raise AuthError("bad_password", 401)
    acc.last_login_at = datetime.now(timezone.utc).replace(tzinfo=None)
    pilot = _ensure_pilot(db, acc, key)
    _audit(db, acc.id, "login", client)
    db.commit()
    db.refresh(acc)
    db.refresh(pilot)
    return acc, pilot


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


def make_link_code(db: Session, acc: Account, purpose: str = "link",
                   ttl_minutes: int = 30) -> str:
    """Одноразовый код: привязать старый профиль или войти на новом устройстве."""
    from app.accounts_models import AccountLinkCode

    now = datetime.now(timezone.utc).replace(tzinfo=None)
    code = secrets.token_hex(4).upper()          # 8 символов — удобно диктовать
    db.add(
        AccountLinkCode(
            code=code,
            account_id=acc.id,
            purpose=purpose,
            created_at=now,
            expires_at=now + timedelta(minutes=ttl_minutes),
        )
    )
    _audit(db, acc.id, "link_code", "api", purpose)
    db.commit()
    return code


# --------------------------------------------------------------------------- сводка


def _known_words(db: Session, pilot_id: int) -> int:
    """Сколько слов пилот знает: карточки с известностью и выученные языковые слова."""
    n = 0
    try:
        from app.api_english import CardProgress  # type: ignore

        n += int(
            db.query(func.count(CardProgress.id))
            .filter(CardProgress.pilot_id == pilot_id, CardProgress.known >= 1)
            .scalar()
            or 0
        )
    except Exception:  # noqa: BLE001 — таблицы может не быть в старой базе
        pass
    for table_name, col in (("language_word_progress", "known"),):
        try:
            from sqlalchemy import text

            n += int(
                db.execute(
                    text(
                        'SELECT COUNT(*) FROM "%s" WHERE pilot_id=:p AND %s >= 1'
                        % (table_name, col)
                    ),
                    {"p": pilot_id},
                ).scalar()
                or 0
            )
        except Exception:  # noqa: BLE001
            pass
    return n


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
    try:
        from sqlalchemy import text

        rows = db.execute(
            text(
                "SELECT DISTINCT substr(created_at, 1, 10) AS d FROM typing_sessions "
                "WHERE pilot_id=:p AND created_at IS NOT NULL ORDER BY d DESC LIMIT 400"
            ),
            {"p": pilot_id},
        ).fetchall()
    except Exception:  # noqa: BLE001
        return 0, ""
    days = [r[0] for r in rows if r[0]]
    if not days:
        return 0, ""
    import datetime as _dt

    parsed = []
    for d in days:
        try:
            parsed.append(_dt.date.fromisoformat(str(d)))
        except ValueError:
            continue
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


def _catalog_total(db: Session) -> int:
    try:
        return int(db.query(func.count(AchievementCatalog.id)).scalar() or 0)
    except Exception:  # noqa: BLE001
        return 0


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
    earned = _earned(db, pilot.id)
    total = _catalog_total(db)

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
    row.achievements_done = len(earned)
    row.achievements_total = total or len(earned)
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
