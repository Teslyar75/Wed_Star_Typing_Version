"""Права разработчика через GitHub: их получает соавтор репозитория My_Stamina.

Вход — кодом устройства: человек вводит короткий код на github.com, пароля и токена у нас
нет. Токен нужен на один запрос («кто это?») и сразу забывается. Соавтор ли человек, GitHub
отвечает и без токена (`/assignees/{login}`), поэтому проверка раз в сутки идёт сама, и
снятые права пропадают в течение дня.
"""

from __future__ import annotations

import logging
import threading
import time
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import Integer, String
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import limits
from app.auth_deps import get_current_pilot
from app.config import settings
from app.db import Base, get_db
from app.pilots import Pilot

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/github", tags=["accounts"])

DAY = 24 * 3600
KEEP = 7 * DAY          # столько права живут без связи с GitHub
_checking: set[int] = set()
_lock = threading.Lock()


class GithubLogin(Base):
    """Начатый вход: код устройства до подтверждения на github.com."""

    __tablename__ = "github_logins"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    device_secret: Mapped[str] = mapped_column(String(128))
    until: Mapped[int] = mapped_column(Integer)


def _http(method: str, url: str, token: str = "", data: dict | None = None) -> httpx.Response:
    headers = {"Accept": "application/json", "User-Agent": "StarTyping"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return httpx.request(method, url, headers=headers, data=data, timeout=10)


def is_collaborator(login: str) -> bool:
    """Соавтор ли. Иной ответ, кроме «да» и «нет», — ошибка: права по нему не меняем."""
    r = _http("GET", f"https://api.github.com/repos/{settings.github_repo}/assignees/{quote(login, safe='')}")
    if r.status_code not in (204, 404):
        raise httpx.HTTPError(f"github {r.status_code}")
    return r.status_code == 204


def refresh(pilot_id: int) -> None:
    """Проверить заново в фоне: вход и страницы GitHub не ждут."""
    with _lock:
        if pilot_id in _checking:
            return
        _checking.add(pilot_id)

    def run() -> None:
        from app import db as _db

        try:
            with _db.SessionLocal() as db:
                pilot = db.get(Pilot, pilot_id)
                if pilot is not None and pilot.github_login:
                    pilot.github_ok = is_collaborator(pilot.github_login)
                    pilot.github_checked = int(time.time())
                    db.commit()
        except Exception as exc:  # noqa: BLE001 — нет связи: действует прежний ответ, но не дольше KEEP
            log.info("github check: %s", type(exc).__name__)
            time.sleep(60)           # не спрашивать GitHub при каждом запросе страницы
        finally:
            with _lock:
                _checking.discard(pilot_id)

    threading.Thread(target=run, name="github-rights", daemon=True).start()


def granted(pilot: Pilot) -> bool:
    if not pilot.github_login:
        return False
    age = time.time() - int(pilot.github_checked or 0)
    if age > DAY and pilot.id:
        refresh(pilot.id)
    return bool(pilot.github_ok) and age < KEEP


def _state(pilot: Pilot) -> dict:
    return {"enabled": bool(settings.github_client_id), "login": pilot.github_login or "",
            "developer": pilot.is_developer, "repo": settings.github_repo}


@router.get("")
def state(pilot: Pilot = Depends(get_current_pilot)) -> dict:
    return _state(pilot)


@router.post("/start")
def start(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    if not settings.github_client_id:
        raise HTTPException(503, {"code": "github_off"})
    if pilot.is_guest:
        raise HTTPException(403, {"code": "guest"})
    limits.hit(f"github:{pilot.id}", 10, 3600)
    try:
        r = _http("POST", "https://github.com/login/device/code", data={"client_id": settings.github_client_id})
        d = r.json()
        code, secret = d["user_code"], d["device_code"]
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, {"code": "github_down"}) from exc
    wait = int(d.get("expires_in") or 900)
    db.merge(GithubLogin(pilot_id=pilot.id, device_secret=secret, until=int(time.time()) + wait))
    db.commit()
    return {"code": code, "url": "https://github.com/login/device", "interval": int(d.get("interval") or 5),
            "expires": wait}


@router.post("/finish")
def finish(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Подтвердил ли человек код. Клиент спрашивает раз в `interval` секунд."""
    row = db.get(GithubLogin, pilot.id)
    if row is None or row.until < time.time():
        raise HTTPException(410, {"code": "expired"})
    try:
        d = _http("POST", "https://github.com/login/oauth/access_token", data={
            "client_id": settings.github_client_id, "device_code": row.device_secret,
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code"}).json()
        if d.get("error") in ("authorization_pending", "slow_down"):
            return {"wait": int(d.get("interval") or 5)}
        if not d.get("access_token"):
            db.delete(row)
            db.commit()
            raise HTTPException(410, {"code": "denied" if d.get("error") == "access_denied" else "expired"})
        login = str(_http("GET", "https://api.github.com/user", token=d["access_token"]).json()["login"])
        ok = is_collaborator(login)
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, {"code": "github_down"}) from exc
    # Один GitHub — один пилот на сервере: иначе права раздавались бы дальше.
    db.query(Pilot).filter(Pilot.github_login == login, Pilot.id != pilot.id).update(
        {"github_login": "", "github_ok": False})
    pilot.github_login, pilot.github_ok, pilot.github_checked = login, ok, int(time.time())
    db.delete(row)
    db.commit()
    return _state(pilot)


@router.delete("")
def unlink(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    pilot.github_login, pilot.github_ok = "", False
    db.query(GithubLogin).filter_by(pilot_id=pilot.id).delete()
    db.commit()
    return _state(pilot)
