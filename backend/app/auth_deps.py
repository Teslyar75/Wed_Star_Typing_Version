"""JWT → текущий пилот: cookie st_token или заголовок Authorization: Bearer."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import Cookie, Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.db import get_db
from app.pilots import Pilot, read_token

COOKIE = "st_token"
SEEN_EVERY = timedelta(minutes=2)       # чаще ONLINE_FOR из accounts.py: по отметке считают, кто в сети


def _bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer":
        return None
    token = token.strip()
    return token or None


def resolve(db: Session, token: str | None) -> tuple[Pilot | None, str]:
    """(пилот, sid) по токену. Отозванная сессия и токен до смены пароля не действуют."""
    data = read_token(token) if token else None
    pilot = db.get(Pilot, data["pid"]) if data else None
    if pilot is None or data["ep"] != int(pilot.auth_epoch or 0):
        return None, ""
    if data["sid"]:
        from app.accounts_models import AccountSession

        row = db.query(AccountSession).filter(AccountSession.sid == data["sid"]).first()
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        if row is None or row.revoked_at is not None or (row.expires_at and row.expires_at <= now):
            return None, ""
        if row.last_seen_at is None or now - row.last_seen_at > SEEN_EVERY:
            row.last_seen_at = now
            db.commit()
    return pilot, data["sid"]


def current(db: Session, st_token: str | None, authorization: str | None) -> tuple[Pilot | None, str]:
    """Cookie сайта, а если её нет или она уже не действует — заголовок Bearer."""
    pilot, sid = resolve(db, st_token)
    return (pilot, sid) if pilot is not None else resolve(db, _bearer_token(authorization))


def get_optional_pilot(
    db: Session = Depends(get_db),
    st_token: str | None = Cookie(default=None),
    authorization: str | None = Header(default=None),
    request: Request = None,
) -> Pilot | None:
    if request is not None:
        from app.study_log import client_of

        db.info["client"] = client_of(request.headers)     # откуда занятие — для журнала
    return current(db, st_token, authorization)[0]


def get_current_pilot(pilot: Pilot | None = Depends(get_optional_pilot)) -> Pilot:
    if pilot is None:
        raise HTTPException(401, "login required")
    return pilot


def client_ip(request: Request) -> str:
    """Адрес клиента. За Caddy он в X-Forwarded-For: последний адрес дописывает сам Caddy."""
    from app.config import settings

    if settings.is_public():
        fwd = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
        if fwd:
            return fwd
    return request.client.host if request.client else ""


class SecureCookies:
    """По HTTPS (TLS снимает Caddy) каждой cookie добавляем Secure: по открытому каналу она не уйдёт."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        proto = dict(scope["headers"]).get(b"x-forwarded-proto", b"").decode("latin-1") or scope.get("scheme", "")

        async def wrapped(message) -> None:
            if proto == "https" and message["type"] == "http.response.start":
                message["headers"] = [
                    (k, v + b"; Secure" if k.lower() == b"set-cookie" and b"secure" not in v.lower() else v)
                    for k, v in message.get("headers", [])]
            await send(message)

        await self.app(scope, receive, wrapped)
