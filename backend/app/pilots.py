"""Пилоты: регистрация, PIN/пароль (bcrypt), JWT cookie."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from sqlalchemy import Boolean, DateTime, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.config import settings
from app.db import Base

JWT_ALG = "HS256"
JWT_TTL_H = 72
SESSION_TTL_DAYS = 90


class Pilot(Base):
    __tablename__ = "pilots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    callsign: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(128), default="")
    pin_hash: Mapped[str] = mapped_column(String(128), default="")
    accent: Mapped[str] = mapped_column(String(32), default="cyan")
    skin: Mapped[str] = mapped_column(String(32), default="spaceship")
    xp: Mapped[int] = mapped_column(Integer, default=0)
    avatar_data: Mapped[str] = mapped_column(Text, default="")  # data:image/...;base64,...
    is_guest: Mapped[bool] = mapped_column(Boolean, default=False)
    is_teacher: Mapped[bool] = mapped_column(Boolean, default=False)
    # Один рабочий язык в каждый момент и язык интерфейса: выбор живёт в профиле,
    # поэтому переживает выход из приложения и одинаков на телефоне и в вебе.
    learning_language: Mapped[str] = mapped_column(String(16), default="")
    interface_language: Mapped[str] = mapped_column(String(16), default="uk")
    # Город — по желанию, чтобы искать курсы рядом. Виден только самому пилоту: в списки, рейтинг и учителю не идёт.
    city: Mapped[str] = mapped_column(String(80), default="")
    # Показывать в общем рейтинге — только если пилот сам включил.
    in_rating: Mapped[bool] = mapped_column(Boolean, default=False)
    # Растёт при смене пароля аккаунта: все выданные раньше токены перестают действовать.
    auth_epoch: Mapped[int] = mapped_column(Integer, default=0)
    # Кем вошёл в GitHub и соавтор ли он My_Stamina (app/github_rights.py).
    github_login: Mapped[str] = mapped_column(String(64), default="")
    github_ok: Mapped[bool] = mapped_column(Boolean, default=False)
    github_checked: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    @property
    def is_developer(self) -> bool:
        """Право открывать все разделы сразу проверяет сервер, не клиент."""
        from app.github_rights import granted

        return developer_callsign(self.callsign, self.id) or granted(self)


def developer_callsign(callsign: str, pilot_id: int | None = None) -> bool:
    """DEV_PILOTS: callsign или id через запятую. Пусто — режим разработчика выключен.

    В интернете позывной может занять кто угодно, поэтому там действуют только номера.
    """
    if settings.is_public():
        callsign = ""
    names = {x.strip().lower() for x in settings.dev_pilots.split(",") if x.strip()}
    return bool(names) and (
        (callsign or "").strip().lower() in names
        or (pilot_id is not None and str(pilot_id) in names)
    )


def is_developer(pilot: "Pilot | None") -> bool:
    """Единая проверка прав на сервере: из JWT-пилота, не из клиента."""
    return bool(pilot and pilot.is_developer)


def is_teacher(pilot: "Pilot | None") -> bool:
    """Teacher access: explicit flag or developer."""
    return bool(pilot and (bool(pilot.is_teacher) or is_developer(pilot)))


def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode(), bcrypt.gensalt(rounds=10)).decode()


DESKTOP_PREFIX = "pbkdf2_sha256$"


def desktop_pin_hash(rec: dict) -> str:
    """Запись PIN десктопа (pilot_pin.make_hash) → строка для pin_hash."""
    return f"{DESKTOP_PREFIX}{int(rec['iter'])}${rec['salt']}${rec['hash']}"


def is_desktop_hash(hashed: str) -> bool:
    return bool(hashed) and hashed.startswith(DESKTOP_PREFIX)


def _verify_desktop(pin: str, hashed: str) -> bool:
    import hashlib
    import hmac

    try:
        _algo, it, salt, h = hashed.split("$")
        got = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), bytes.fromhex(salt), int(it))
        return hmac.compare_digest(got.hex(), h)
    except (ValueError, UnicodeEncodeError):
        return False


def verify_pin(pin: str, hashed: str) -> bool:
    if not hashed:
        return not pin
    if is_desktop_hash(hashed):
        return _verify_desktop(pin, hashed)
    try:
        return bcrypt.checkpw(pin.encode(), hashed.encode())
    except ValueError:
        return False


def make_token(pilot: "Pilot", sid: str = "") -> str:
    """Токен пилота. С `sid` он живёт, пока жива сессия аккаунта, без него — 72 часа."""
    ttl = timedelta(days=SESSION_TTL_DAYS) if sid else timedelta(hours=JWT_TTL_H)
    payload = {"sub": str(pilot.id), "ep": int(pilot.auth_epoch or 0), "exp": datetime.now(timezone.utc) + ttl}
    if sid:
        payload["sid"] = sid
    return jwt.encode(payload, settings.secret_key, algorithm=JWT_ALG)


def read_token(token: str | None) -> dict | None:
    """{"pid", "ep", "sid"} или None. Отозван ли токен, решает `auth_deps.resolve`."""
    try:
        data = jwt.decode(token or "", settings.secret_key, algorithms=[JWT_ALG])
        return {"pid": int(data["sub"]), "ep": int(data.get("ep") or 0), "sid": str(data.get("sid") or "")}
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        return None


# Звания как stamina/missions.RANKS (порог XP → имя)
RANKS: list[tuple[int, str]] = [
    (0, "Кадет"),
    (100, "Пилот-стажёр"),
    (300, "Мичман"),
    (700, "Лейтенант"),
    (1500, "Капитан-лейтенант"),
    (3000, "Капитан"),
    (6000, "Коммодор"),
    (12000, "Адмирал флота"),
]


def rank_for(xp: int) -> tuple[str, int, int | None]:
    """(звание, порог текущего, порог следующего или None)."""
    current = RANKS[0]
    nxt: int | None = None
    for i, (threshold, name) in enumerate(RANKS):
        if xp >= threshold:
            current = (threshold, name)
            nxt = RANKS[i + 1][0] if i + 1 < len(RANKS) else None
    return current[1], current[0], nxt
