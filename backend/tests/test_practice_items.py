"""Корзина заданий: качество считается по слову и по каждому примеру отдельно."""

from __future__ import annotations

import json
import os
import uuid

os.environ["DATABASE_URL"] = "sqlite:///./test_practice_items.db"

from fastapi.testclient import TestClient

from app.english_models import VocabWord
from app.db import Base, SessionLocal, engine, init_db
from app.main import app

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register() -> None:
    cs = f"P-{uuid.uuid4().hex[:8]}"
    reg = client.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert reg.status_code == 200
    client.cookies.set("st_token", reg.cookies["st_token"])


def _word_with_sentence() -> dict:
    client.post("/api/english/seed?limit=20&batch=20")
    words = client.get("/api/english/words?limit=20").json()
    w = words[0]
    with SessionLocal() as db:
        row = db.get(VocabWord, w["id"])
        meta = json.loads(row.meta or "{}")
        meta["sentences"] = [{"en": f"I like {w['word']} a lot.", "ru": "…"}]
        row.meta = json.dumps(meta)
        db.commit()
    return w


def test_word_and_sentences_have_separate_quality_slots() -> None:
    _register()
    w = _word_with_sentence()
    wid = w["id"]
    body = {
        "title": "Слово и пример",
        "goal": 1,
        "set_id": "top-1000",
        "items": [
            {"type": "word", "word_id": wid, "label": w["word"]},
            {
                "type": "sentence",
                "word_id": wid,
                "sentence_index": 0,
                "label": f"I like {w['word']} a lot.",
            },
            {"type": "warehouse", "word_id": wid, "label": f"Склад: {w['word']}"},
        ],
    }
    created = client.post("/api/english/practice/tasks", json=body)
    assert created.status_code == 200, created.text
    task = created.json()
    assert task["total_items"] == 3
    assert task["total_words"] == 1
    assert task["need_total"] == 3
    keys = [i["key"] for i in task["items"]]
    assert keys == [f"w:{wid}", f"s:{wid}:0", f"wh:{wid}"]

    # Одно слово ещё не закрывает задание: примеры ждут своих повторений.
    r = client.post(
        f"/api/english/practice/tasks/{task['id']}/attempt",
        json={"word_id": wid, "score": 90},
    ).json()
    assert r["item_key"] == f"w:{wid}"
    assert r["good"] == 1 and r["done"] is True
    assert r["task"]["done_items"] == 1
    assert r["task"]["done_words"] == 0
    assert r["complete"] is False

    # Плохая оценка примера не добавляет качественное повторение.
    bad = client.post(
        f"/api/english/practice/tasks/{task['id']}/attempt",
        json={"item_key": f"s:{wid}:0", "score": 70},
    ).json()
    assert bad["counted"] is False and bad["good"] == 0 and bad["done"] is False

    good = client.post(
        f"/api/english/practice/tasks/{task['id']}/attempt",
        json={"word_id": wid, "sentence_index": 0, "score": 95},
    ).json()
    assert good["item_key"] == f"s:{wid}:0"
    assert good["good"] == 1 and good["done"] is True

    shelf = client.post(
        f"/api/english/practice/tasks/{task['id']}/attempt",
        json={"item_key": f"wh:{wid}", "score": 85},
    ).json()
    assert shelf["good"] == 1
    assert shelf["task"]["done_items"] == 3
    assert shelf["task"]["done_words"] == 1
    assert shelf["complete"] is True

    detail = client.get(f"/api/english/practice/tasks/{task['id']}").json()
    assert [i["good"] for i in detail["items"]] == [1, 1, 1]
    assert detail["words"][0]["good"] == 1
    assert detail["pct"] == 100


def test_legacy_word_ids_still_work() -> None:
    _register()
    w = _word_with_sentence()
    created = client.post(
        "/api/english/practice/tasks",
        json={"title": "Старое задание", "goal": 1, "word_ids": [w["id"]]},
    )
    assert created.status_code == 200
    task = created.json()
    assert task["total_items"] == 1
    assert task["items"][0]["key"] == f"w:{w['id']}"
    r = client.post(
        f"/api/english/practice/tasks/{task['id']}/attempt",
        json={"word_id": w["id"], "score": 90},
    ).json()
    assert r["done"] is True and r["task"]["done_words"] == 1


def test_practice_rep_index_uses_item_key() -> None:
    with SessionLocal() as db:
        names = {r[1] for r in db.execute(__import__("sqlalchemy").text("PRAGMA index_list(practice_reps)")).fetchall()}
    assert "uq_practice_item_rep" in names
    assert "uq_practice_rep" not in names


def test_old_practice_reps_migrate_to_item_keys() -> None:
    from sqlalchemy import create_engine, text

    from app.db import _ensure_practice_rep_index

    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE practice_reps (id INTEGER PRIMARY KEY, task_id INTEGER, "
                "pilot_id INTEGER, word_id INTEGER, good INTEGER DEFAULT 0, "
                "attempts INTEGER DEFAULT 0, last_score INTEGER DEFAULT 0, "
                "updated_at DATETIME, item_key VARCHAR(64) DEFAULT '', "
                "UNIQUE(task_id, pilot_id, word_id))"
            )
        )
        conn.execute(
            text("INSERT INTO practice_reps(task_id, pilot_id, word_id) VALUES (1, 1, 7), (1, 1, 9)")
        )
        _ensure_practice_rep_index(conn, sqlite=True)
        names = {r[1] for r in conn.execute(text("PRAGMA index_list(practice_reps)")).fetchall()}
        keys = [r[0] for r in conn.execute(text("SELECT item_key FROM practice_reps ORDER BY word_id")).fetchall()]
    assert "uq_practice_item_rep" in names
    assert "uq_practice_rep" not in names
    assert keys == ["w:7", "w:9"]
