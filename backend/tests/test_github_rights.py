"""Права разработчика через GitHub: дать, проверить через сутки, забрать."""

from __future__ import annotations

import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app import github_rights as gh
from app.config import settings
from app.db import SessionLocal, init_db
from app.main import app
from app.pilots import Pilot

init_db()
G = "/api/v1/github"


class Hub:
    """GitHub на время теста: кто вводит код и кто соавтор."""

    def __init__(self) -> None:
        self.user, self.crew, self.reply = "mate", {"mate"}, None

    def __call__(self, method, url, token="", data=None):
        def r(code, body=None):
            return httpx.Response(code, json=body) if body is not None else httpx.Response(code)
        if url.endswith("/device/code"):
            return r(200, {"user_code": "ABCD-1234", "device_code": "dev", "interval": 5, "expires_in": 900})
        if url.endswith("/access_token"):
            return r(200, self.reply or {"access_token": "gho_x"})
        if url.endswith("/user"):
            assert token == "gho_x"
            return r(200, {"login": self.user})
        if self.crew is None:
            return r(403, {})
        return r(204 if url.rsplit("/", 1)[1] in self.crew else 404)


@pytest.fixture
def hub(monkeypatch):
    h = Hub()
    monkeypatch.setattr(gh, "_http", h)
    monkeypatch.setattr(settings, "github_client_id", "cid")
    monkeypatch.setattr(settings, "dev_pilots", "")
    h.user = "mate" + uuid.uuid4().hex[:6]
    h.crew = {h.user}
    return h


def pilot() -> tuple[TestClient, int]:
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": "G" + uuid.uuid4().hex[:8], "pin": "12345678"})
    return c, r.json()["id"]


def dev(c: TestClient) -> bool:
    return c.get("/api/pilots/me").json()["is_developer"]


def test_collaborator_becomes_developer(hub):
    c, _ = pilot()
    assert not dev(c)
    assert c.post(G + "/start").json()["code"] == "ABCD-1234"
    hub.reply = {"error": "authorization_pending"}
    assert c.post(G + "/finish").json() == {"wait": 5} and not dev(c)
    hub.reply = None
    assert c.post(G + "/finish").json()["login"] == hub.user
    assert dev(c)
    assert "gho_x" not in c.get("/api/achievements/data").text
    c.delete(G)
    assert not dev(c)


def test_stranger_and_guest_get_nothing(hub):
    c, _ = pilot()
    hub.crew = set()
    c.post(G + "/start")
    assert c.post(G + "/finish").json()["developer"] is False
    assert not dev(c)
    hub.reply = {"error": "access_denied"}
    c.post(G + "/start")
    assert c.post(G + "/finish").json()["detail"]["code"] == "denied"
    assert c.post(G + "/finish").status_code == 410
    assert TestClient(app).post(G + "/start").status_code == 401


def test_one_github_account_serves_one_pilot(hub):
    a, _ = pilot()
    b, _ = pilot()
    for c in (a, b):
        c.post(G + "/start")
        c.post(G + "/finish")
    assert dev(b) and not dev(a)


def _age(pid: int, seconds: int) -> None:
    with SessionLocal() as db:
        db.get(Pilot, pid).github_checked = int(time.time()) - seconds
        db.commit()


def test_removed_collaborator_loses_rights_after_the_daily_check(hub, monkeypatch):
    c, pid = pilot()
    c.post(G + "/start")
    c.post(G + "/finish")
    monkeypatch.setattr(gh.time, "sleep", lambda _s: None)
    _age(pid, gh.DAY + 5)
    hub.crew = None                         # GitHub не ответил: права пока остаются
    assert dev(c)
    _age(pid, gh.KEEP + 5)
    assert not dev(c)
    hub.crew = set()
    _age(pid, gh.DAY + 5)
    for _ in range(50):
        if not dev(c):
            break
        time.sleep(0)
        import threading
        [t.join(2) for t in threading.enumerate() if t.name == "github-rights"]
    assert not dev(c)


def test_without_client_id_the_button_is_off(hub, monkeypatch):
    monkeypatch.setattr(settings, "github_client_id", "")
    c, _ = pilot()
    assert c.get(G).json()["enabled"] is False
    assert c.post(G + "/start").status_code == 503
