"""Вход через Google: кнопка на сайте отдаёт подписанный пропуск (ID token), сервер проверяет его сам.

Нужен только Client ID (`GOOGLE_CLIENT_ID`): он виден всем и не секрет. Секретный ключ клиента
здесь не используется. Проверяем подпись открытыми ключами Google, кому выписан пропуск (`aud`), срок
и одноразовый `nonce` из cookie этого браузера — чужой перехваченный пропуск не подойдёт.
Токенов доступа к данным Google мы не просим и не храним: только номер, почту и имя.
"""
from __future__ import annotations

import re
import secrets
from dataclasses import dataclass

import jwt
from sqlalchemy.orm import Session

from app.accounts import AuthError, find_account, find_pilot, validate_nick
from app.accounts_models import Account, AccountIdentity
from app.config import settings

PROVIDER = "google"
CERTS = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ("https://accounts.google.com", "accounts.google.com")
NONCE_COOKIE = "st_gnonce"

_keys: jwt.PyJWKClient | None = None


@dataclass
class GoogleUser:
    subject: str                 # постоянный номер человека у Google; почта может смениться
    email: str
    email_verified: bool
    name: str


def enabled() -> bool:
    return settings.google_client_id.endswith(".apps.googleusercontent.com")


def new_nonce() -> str:
    return secrets.token_urlsafe(24)


def _signing_key(credential: str):
    global _keys
    _keys = _keys or jwt.PyJWKClient(CERTS, cache_keys=True, lifespan=6 * 3600, timeout=10)
    return _keys.get_signing_key_from_jwt(credential).key


def verify(credential: str, nonce: str) -> GoogleUser:
    if not enabled():
        raise AuthError("google_off", 503)
    try:
        c = jwt.decode(credential, _signing_key(credential), algorithms=["RS256"], audience=settings.google_client_id,
                       issuer=ISSUERS, leeway=60, options={"require": ["exp", "iat", "aud", "iss", "sub"]})
    except jwt.PyJWKClientConnectionError as exc:
        raise AuthError("google_down", 503) from exc
    except jwt.PyJWTError as exc:
        raise AuthError("google_bad", 401) from exc
    if not nonce or not secrets.compare_digest(str(c.get("nonce") or ""), nonce):
        raise AuthError("google_bad", 401)
    return GoogleUser(str(c["sub"])[:191], str(c.get("email") or "")[:254], c.get("email_verified") in (True, "true"),
                      str(c.get("name") or "")[:128])


def account(db: Session, user: GoogleUser) -> Account | None:
    row = db.query(AccountIdentity).filter_by(provider=PROVIDER, subject=user.subject).first()
    acc = db.get(Account, row.account_id) if row is not None else None
    return acc if acc is not None and acc.deleted_at is None else None


def of(db: Session, acc: Account) -> AccountIdentity | None:
    return db.query(AccountIdentity).filter_by(provider=PROVIDER, account_id=acc.id).first()


def link(db: Session, acc: Account, user: GoogleUser) -> None:
    """Привязать. Один Google — один аккаунт, один аккаунт — один Google. Фиксирует вызывающий."""
    row = db.query(AccountIdentity).filter_by(provider=PROVIDER, subject=user.subject).first()
    if row is not None and row.account_id != acc.id:
        owner = db.get(Account, row.account_id)
        if owner is not None and owner.deleted_at is None:
            raise AuthError("google_taken", 409)
        db.delete(row)
    old = of(db, acc)
    if old is not None:
        db.delete(old)
    db.flush()
    db.add(AccountIdentity(account_id=acc.id, provider=PROVIDER, subject=user.subject, display=user.email[:191]))
    if user.email and user.email_verified and not acc.email:
        acc.email, acc.email_verified = user.email, True


def same_mail(db: Session, user: GoogleUser) -> bool:
    """Аккаунт с этой подтверждённой почтой уже есть. Сами не привязываем: пусть войдёт в него и привяжет."""
    if not user.email or not user.email_verified:
        return False
    rows = db.query(Account).filter(Account.email_verified.is_(True), Account.deleted_at.is_(None),
                                    Account.email != "").all()
    return any(a.email.casefold() == user.email.casefold() for a in rows)


_LATIN = dict(zip("абвгдеёзийклмнопрстуфхцыэіїєґ", (
    "a", "b", "v", "g", "d", "e", "e", "z", "i", "i", "k", "l", "m", "n", "o", "p", "r", "s", "t", "u", "f", "h", "c",
    "y", "e", "i", "i", "e", "g"))) | {"ж": "zh", "ч": "ch", "ш": "sh", "щ": "sch", "ю": "yu", "я": "ya", "ъ": "", "ь": ""}


def suggest(db: Session, user: GoogleUser) -> str:
    """Свободный ник по имени. Почту в ник не берём: ник видят другие."""
    word = (user.name.split() or [""])[0].casefold()
    base = re.sub(r"[^0-9A-Za-z._-]", "", "".join(_LATIN.get(c, c) for c in word))[:24].capitalize()
    if validate_nick(base):
        base = "Pilot"
    for n in range(1, 100):
        nick = base if n == 1 else f"{base}{n}"
        if find_account(db, nick) is None and find_pilot(db, nick) is None:
            return nick
    return f"{base}{secrets.randbelow(900000) + 100000}"
