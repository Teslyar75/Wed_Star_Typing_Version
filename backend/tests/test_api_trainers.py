"""Маршруты уроков тренажёров: VIM отдаётся из общей базы."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.content_db_source as db_source
from app.content_models import ContentLesson, ContentReference, ContentVersion
from app.db import Base


@pytest.fixture()
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 't.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(db_source, "SessionLocal", Session)
    monkeypatch.setenv("CONTENT_SOURCE", "local")

    with Session() as db:
        db.add(ContentVersion(version="2026.12.6", active=1))
        db.add(
            ContentLesson(
                content_version="2026.12.6", trainer="vim", lesson_id="motion_basic",
                order_no=1, title_key="Урок 1: Базовые движения", keys="h j k l",
                body_json=json.dumps({"grid": ["...@"], "expect": {"kind": "text", "rows": ["..."]}}),
            )
        )
        db.add(
            ContentLesson(
                content_version="2026.12.6", trainer="vim", lesson_id="motion_word",
                order_no=2, title_key="Урок 2: Словесные движения", keys="w b e",
                body_json=json.dumps({"grid": ["...."]}),
            )
        )
        db.add(
            ContentReference(
                content_version="2026.12.6", trainer="vim", topic_id="modes", order_no=1,
                title_key="Режимы", theory_json=json.dumps(["a", "b", "c"]),
                entries_json=json.dumps([{"cmd": "Esc"}]),
            )
        )
        db.commit()

    from app.main import app

    return TestClient(app)


def test_lessons_are_ordered(client):
    body = client.get("/api/lounge/trainers/vim/lessons").json()
    assert body["trainer"] == "vim"
    assert body["content_version"] == "2026.12.6"
    assert [item["id"] for item in body["lessons"]] == ["motion_basic", "motion_word"]
    assert body["lessons"][0]["grid"] == ["...@"]


def test_single_lesson_and_404(client):
    one = client.get("/api/lounge/trainers/vim/lessons/motion_basic")
    assert one.status_code == 200
    assert one.json()["expect"]["kind"] == "text"
    assert client.get("/api/lounge/trainers/vim/lessons/nope").status_code == 404


def test_references_carry_theory(client):
    body = client.get("/api/lounge/trainers/vim/references").json()
    assert body["topics"][0]["id"] == "modes"
    assert body["topics"][0]["theory"] == ["a", "b", "c"]


def test_unknown_trainer_is_404(client):
    assert client.get("/api/lounge/trainers/chess/lessons").status_code == 404


def test_unseeded_trainer_content_is_reported(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'empty.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(db_source, "SessionLocal", Session)
    monkeypatch.setenv("CONTENT_SOURCE", "local")

    from app.main import app

    response = TestClient(app).get("/api/lounge/trainers/vim/lessons")

    assert response.status_code == 503
    assert response.json()["detail"] == "vim trainer content is not seeded in the shared database"
