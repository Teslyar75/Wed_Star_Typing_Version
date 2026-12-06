"""Прогресс тренажёров на сервере: гость не пишет, повтор идемпотентен."""

from __future__ import annotations

import json
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.content_db_source as db_source
from app.content_models import ContentLesson, ContentVersion
from app.db import Base


@pytest.fixture()
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'p.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(db_source, "SessionLocal", Session)
    monkeypatch.setenv("CONTENT_SOURCE", "db")

    with Session() as db:
        db.add(ContentVersion(version="2026.12.6", active=1))
        db.add(
            ContentLesson(
                content_version="2026.12.6", trainer="vim", lesson_id="motion_basic",
                order_no=1, title_key="Урок 1", body_json=json.dumps({"grid": ["...@"]}),
            )
        )
        db.commit()

    from app.db import get_db
    from app.main import app

    def _override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override
    client = TestClient(app)
    yield client
    app.dependency_overrides.pop(get_db, None)


def _register(client: TestClient) -> None:
    callsign = f"Vim-{uuid.uuid4().hex[:6]}"
    res = client.post("/api/pilots/register", json={"callsign": callsign, "pin": "4242"})
    assert res.status_code in (200, 201), res.text


def test_guest_sees_empty_progress(client):
    body = client.get("/api/lounge/trainers/vim/progress").json()
    assert body == {"trainer": "vim", "done": [], "state": {}}


def test_guest_cannot_mark_lesson(client):
    res = client.post("/api/lounge/trainers/vim/lessons/motion_basic/done")
    assert res.status_code == 401


def test_marking_is_persisted_and_idempotent(client):
    _register(client)
    first = client.post("/api/lounge/trainers/vim/lessons/motion_basic/done")
    assert first.status_code == 200
    assert first.json()["done"] == ["motion_basic"]

    again = client.post("/api/lounge/trainers/vim/lessons/motion_basic/done")
    assert again.json()["done"] == ["motion_basic"], "повтор не должен дублировать урок"

    read = client.get("/api/lounge/trainers/vim/progress").json()
    assert read["done"] == ["motion_basic"]
    assert read["state"]["motion_basic"]["done"] is True


def test_unknown_lesson_is_404(client):
    _register(client)
    res = client.post("/api/lounge/trainers/vim/lessons/nope/done")
    assert res.status_code == 404
