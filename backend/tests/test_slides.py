"""Свои фотографии для слайдшоу: загрузка, порядок, доступ только владельцу."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app import api_slides
from app.db import SessionLocal, init_db
from app.main import app

init_db()


def _jpg(tag: str = "a", size: int = 200) -> bytes:
    return b"\xff\xd8\xff\xe0" + tag.encode().ljust(size, b"x") + b"\xff\xd9"


def _pilot() -> TestClient:
    c = TestClient(app)
    res = c.post("/api/pilots/register", json={"callsign": f"S-{uuid.uuid4().hex[:8]}", "pin": "1234"})
    assert res.status_code == 200, res.text
    return c


def _add(c: TestClient, tag: str, image: bytes | None = None, thumb: bytes | None = None):
    return c.post("/api/slides", data={"name": f"  Фото   {tag} ", "w": 1920, "h": 1080}, files={
        "file": ("a.jpg", image or _jpg(tag), "image/jpeg"), "thumb": ("t.jpg", thumb or _jpg("t"), "image/jpeg")})


def test_list_edit_order_delete() -> None:
    c = _pilot()
    a, b, d = (_add(c, t).json() for t in "abd")
    assert len(a.pop("v")) == 12
    assert a == {"id": a["id"], "name": "Фото a", "on": True, "w": 1920, "h": 1080}
    assert _add(c, "a").status_code == 409
    got = c.put("/api/slides/order", json={"ids": [d["id"], a["id"]]}).json()["items"]
    assert [i["id"] for i in got] == [d["id"], a["id"], b["id"]]
    assert c.patch(f"/api/slides/{a['id']}", json={"on": False, "name": "Море"}).json()["name"] == "Море"
    assert c.get("/api/slides").json()["items"][1]["on"] is False
    r = c.get(f"/api/slides/{a['id']}/image")
    assert r.content == _jpg("a") and r.headers["content-type"] == "image/jpeg"
    assert "private" in r.headers["cache-control"]
    assert c.delete(f"/api/slides/{a['id']}").json() == {"ok": True}
    assert [i["id"] for i in c.get("/api/slides").json()["items"]] == [d["id"], b["id"]]


def test_only_owner() -> None:
    sid = _add(_pilot(), "own").json()["id"]
    other = _pilot()
    assert other.get(f"/api/slides/{sid}/image").status_code == 404
    assert other.patch(f"/api/slides/{sid}", json={"on": False}).status_code == 404
    assert other.delete(f"/api/slides/{sid}").status_code == 404
    assert other.get("/api/slides").json()["items"] == []
    assert TestClient(app).get("/api/slides").status_code == 401
    assert TestClient(app).get(f"/api/slides/{sid}/thumb").status_code == 401


def test_limits(monkeypatch) -> None:
    c = _pilot()
    assert _add(c, "x", image=b"<svg onload=alert(1)>").status_code == 415
    assert _add(c, "x", image=_jpg("x", api_slides.IMAGE_BYTES)).status_code == 413
    assert _add(c, "x", thumb=_jpg("x", api_slides.THUMB_BYTES)).status_code == 413
    monkeypatch.setattr(api_slides, "LIMIT", 1)
    assert _add(c, "1").status_code == 200
    assert _add(c, "2").status_code == 422


def test_photos_go_with_the_pilot() -> None:
    c = _pilot()
    me = c.get("/api/pilots/me").json()["id"]
    _add(c, "z")
    assert c.delete(f"/api/pilots/{me}").status_code == 200
    with SessionLocal() as db:
        assert db.query(api_slides.PilotSlide).filter_by(pilot_id=me).count() == 0
