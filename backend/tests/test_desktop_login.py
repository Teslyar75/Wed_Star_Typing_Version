"""Вход по десктопному профилю: пилот входит только своим позывным и PIN."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

os.environ["DATABASE_URL"] = "sqlite:///./test_desktop_login.db"

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _desktop_root() -> Path | None:
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    for candidate in (
        Path(os.environ.get("STAMINA_REPO_ROOT", "")),
        web_root.parent,
        web_root.parent / "Star_Typing",
    ):
        if candidate and (candidate / "stamina" / "languages" / "core").is_dir():
            return candidate
    return None


DESKTOP = _desktop_root()
needs_desktop = pytest.mark.skipif(DESKTOP is None, reason="desktop data not available")


def test_wrong_pin_is_rejected(monkeypatch):
    """Чужой PIN не пускает: чужой позывной без его PIN не подходит."""
    import app.api_pilots as pilots

    class Pkg:
        files = {}

        def json(self, _name):
            return {}

    monkeypatch.setattr("app.desktop_source.load_desktop_package", lambda cs: Pkg())
    monkeypatch.setattr("app.desktop_source.verify_desktop_pin", lambda pkg, pin: pin == "1984")
    res = client.post("/api/pilots/login-desktop", json={"callsign": "George Orwell", "pin": "0000"})
    assert res.status_code == 401
    assert res.json()["detail"]["code"] == "bad_pin"


def test_missing_desktop_profile_is_404(monkeypatch):
    from app.desktop_source import DesktopError

    def boom(_cs):
        raise DesktopError("not_found", 404)

    monkeypatch.setattr("app.desktop_source.load_desktop_package", boom)
    res = client.post("/api/pilots/login-desktop", json={"callsign": "Nobody Here", "pin": "1234"})
    assert res.status_code == 404
    assert res.json()["detail"]["code"] == "not_found"


def test_correct_pin_creates_web_profile_and_sets_cookie(monkeypatch):
    """Верный десктопный PIN: веб-профиль создаётся под тем же позывным."""
    class Pkg:
        files = {}

        def json(self, _name):
            return {}

    monkeypatch.setattr("app.desktop_source.load_desktop_package", lambda cs: Pkg())
    monkeypatch.setattr("app.desktop_source.verify_desktop_pin", lambda pkg, pin: pin == "1984")

    res = client.post("/api/pilots/login-desktop", json={"callsign": "George Orwell", "pin": "1984"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["callsign"] == "George Orwell"
    assert body["token"]
    assert res.cookies.get("st_token"), "сессия ставится cookie"

    again = client.post("/api/pilots/login-desktop", json={"callsign": "George Orwell", "pin": "1984"})
    assert again.status_code == 200
    assert again.json()["id"] == body["id"], "повторный вход в тот же профиль, без дубля"
