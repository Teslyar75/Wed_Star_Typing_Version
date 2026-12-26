"""Город пилота и партнёры «Курсов рядом»."""
from __future__ import annotations

import os
import uuid

os.environ.setdefault("ALLOW_DEV_SECRET", "1")

import pytest
from fastapi.testclient import TestClient

from app.api_course_partners import city_key
from app.config import settings
from app.main import app


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def _pilot(c, **more) -> dict:
    r = c.post("/api/pilots/register", json={"callsign": "city-" + uuid.uuid4().hex[:8], "pin": "7391", **more})
    assert r.status_code == 200, r.text
    return r.json()


def _staff(c, monkeypatch) -> dict:
    me = _pilot(c)
    monkeypatch.setattr(settings, "dev_pilots", str(me["id"]))
    return me


def test_city_is_optional_and_private(client):
    assert _pilot(client)["city"] == ""
    me = _pilot(client, city="  Одеса ")
    assert me["city"] == "Одеса" and client.get("/api/pilots/me").json()["city"] == "Одеса"
    assert client.patch("/api/pilots/me", json={"city": "Львів"}).json()["city"] == "Львів"
    assert client.patch("/api/pilots/me", json={"accent": "cyan"}).json()["city"] == "Львів"      # чужое поле город не стирает
    for path in ("/api/pilots/roster", "/api/pilots/honor", "/api/v1/leaderboard"):
        assert "Львів" not in client.get(path).text
    assert client.patch("/api/pilots/me", json={"city": ""}).json()["city"] == ""
    assert client.patch("/api/pilots/me", json={"city": "x" * 81}).status_code == 422


def test_no_partners_yet(client):
    city = "Пусто-" + uuid.uuid4().hex[:6]
    assert client.get("/api/courses/partners", params={"city": city, "lang": "it"}).json()["partners"] == []


@pytest.mark.parametrize("text, key", [(" г. Киев ", "киев"), ("м.Київ", "м.київ"), ("м. Київ", "київ"), ("NEW  York", "new york"),
                                       ("Гамбург", "гамбург"), ("a|b%", "a b")])
def test_city_key(text, key):
    assert city_key(text) == key


def test_partner_comes_first_only_with_consent(client, monkeypatch):
    tag = uuid.uuid4().hex[:6]
    body = {"name": f"Школа {tag}", "cities": [f"Місто {tag}", f"Town{tag}"], "langs": ["en", "de"], "url": "https://school.example"}
    _pilot(client)
    assert client.post("/api/courses/partners", json={**body, "consent": True}).status_code == 403     # не разработчик
    _staff(client, monkeypatch)
    assert client.post("/api/courses/partners", json=body).json()["detail"]["code"] == "consent_required"
    assert client.post("/api/courses/partners", json={**body, "url": "javascript:alert(1)", "consent": True}).status_code == 422
    assert client.post("/api/courses/partners", json={**body, "cities": [], "consent": True}).status_code == 400
    mine = client.post("/api/courses/partners", json={**body, "consent": True}).json()
    net = client.post("/api/courses/partners", json={**body, "name": f"А онлайн {tag}", "cities": [], "online": True, "consent": True}).json()

    def ids(city, lang="en"):
        with TestClient(app) as guest:
            rows = guest.get("/api/courses/partners", params={"city": city, "lang": lang}).json()["partners"]
        return [p["id"] for p in rows if p["id"] in (mine["id"], net["id"])]

    assert ids(f"town{tag}") == [mine["id"], net["id"]]          # свой город раньше онлайна
    assert ids(f"МІСТО {tag}", "de") == [mine["id"], net["id"]]
    assert ids("другой город") == [net["id"]] and ids("") == [net["id"]]
    assert ids(f"town{tag}", "fr") == []
    for one in (mine, net):
        assert client.delete(f"/api/courses/partners/{one['id']}").json() == {"ok": True}
    assert ids(f"town{tag}") == []
