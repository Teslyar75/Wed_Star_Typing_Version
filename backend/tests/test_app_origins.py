"""Приложения для телефона, открытые в браузере, входят на сервер с чужого адреса."""

from fastapi.testclient import TestClient

from app.main import app

PAGE = "https://teslyar75.github.io"


def _preflight(origin: str):
    return TestClient(app).options("/api/v1/auth/register", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,authorization"})


def test_our_page_may_register():
    r = _preflight(PAGE)
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == PAGE


def test_other_sites_may_not():
    assert "access-control-allow-origin" not in _preflight("https://evil.example").headers
