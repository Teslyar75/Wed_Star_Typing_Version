"""Веб-зеркало десктопной Advanced Grammar in Use (C1/C2)."""

from __future__ import annotations

import os
import re
import uuid
from pathlib import Path

# Исходный каталог Мёрфи нужен и соседним тестам: settings читается один раз
# при импорте app.config, поэтому env надо выставить до первого импорта приложения.
DESKTOP = Path(r"D:\tmp\st-terra")
if DESKTOP.is_dir():
    os.environ["STAMINA_REPO_ROOT"] = str(DESKTOP)
os.environ["DATABASE_URL"] = "sqlite:///./test_advanced_grammar_web.db"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import course_progress as course  # noqa: E402
from app import grammar_data as gdata  # noqa: E402
from app.db import Base, engine, init_db  # noqa: E402
from app.english_vocab import load_raw_words  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register(callsign: str) -> dict:
    res = client.post("/api/pilots/register", json={"callsign": callsign, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


def _answer_for(ex: dict) -> str:
    if ex.get("type") == "choice":
        return str(ex["options"][int(ex.get("a", 0))])
    a = ex.get("a")
    if isinstance(a, list):
        return str(a[0])
    return str(a)


def test_advanced_index_has_one_hundred_units_and_two_levels() -> None:
    res = client.get("/api/english/grammar/index?source=advanced")
    assert res.status_code == 200, res.text
    body = res.json()
    rows = body["lessons"]
    assert body["total"] == len(rows) == 100
    assert [row["id"] for row in rows] == [f"adv{i:03d}" for i in range(1, 101)]
    assert body["levels"] == ["C1", "C2"]
    assert sum(row["level"] == "C1" for row in rows) == 50
    assert sum(row["level"] == "C2" for row in rows) == 50
    # Видимый номер идёт с начала каждого уровня, а не по ключу advNNN.
    assert [row["number"] for row in rows if row["level"] == "C1"] == list(range(1, 51))
    assert [row["number"] for row in rows if row["level"] == "C2"] == list(range(1, 51))
    assert all("theory" not in row and "exercises" not in row for row in rows)
    assert all(row["source"] == "advanced" for row in rows)

    both = client.get("/api/english/grammar/index").json()
    assert {"murphy", "advanced"} == {s["id"] for s in both["sources"]}
    assert both["total"] >= 20
    assert client.get("/api/english/grammar/index?source=wrong").status_code == 400


def test_advanced_lesson_is_loaded_by_id_without_level_lock() -> None:
    for uid in ("adv001", "adv010", "adv011", "adv020"):
        res = client.get(f"/api/english/grammar/lessons/{uid}")
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["id"] == uid
        assert data["source"] == "advanced"
        assert data["theory"] and data["exercises"]
        assert data["can_do"]
        assert data["attribution"]
    assert client.get(
        "/api/english/grammar/lessons/adv001?source=murphy"
    ).status_code == 400


def _desktop_vocabulary(lesson: dict) -> list[dict]:
    """Независимый порт desktop _extract_vocabulary для сверки с ответом API."""
    by_slug: dict[str, dict] = {}
    for item in load_raw_words(limit=20000, include_dev=True):
        if not isinstance(item, dict):
            continue
        word = str(item.get("word") or "").strip()
        if not word or not item.get("rank"):
            continue
        slug = str(item.get("slug") or word.lower()).strip().lower()
        by_slug[slug] = item

    seen: set[str] = set()
    out: list[dict] = []

    def add(form: str | None) -> None:
        form = (form or "").strip().lower()
        if not form or form in seen:
            return
        seen.add(form)
        word = by_slug.get(form)
        if not word:
            return
        translation = word.get("ru", "")
        ipa = word.get("ipa", "")
        respelling = word.get("respelling", "")
        if translation:
            pronunciation = ipa if ipa else (respelling if respelling else "—")
            out.append({
                "lemma": word.get("word", form),
                "translation": translation,
                "pronunciation": pronunciation,
            })

    for ex in lesson.get("examples") or []:
        for token in re.findall(r"[a-zA-Z']+", str(ex.get("en") or "")):
            add(token)
    for ex in lesson.get("exercises") or []:
        for token in re.findall(r"[a-zA-Z']+", str(ex.get("q") or "")):
            add(token)
        for opt in ex.get("options") or []:
            for token in re.findall(r"[a-zA-Z']+", str(opt)):
                add(token)
        a = ex.get("a")
        if isinstance(a, list):
            for ans in a:
                for token in re.findall(r"[a-zA-Z']+", str(ans)):
                    add(token)
        elif a:
            for token in re.findall(r"[a-zA-Z']+", str(a)):
                add(token)
    for trap in lesson.get("traps") or []:
        for token in re.findall(r"[a-zA-Z']+", str(trap.get("good") or "")):
            add(token)
    return out


def _assert_lesson_vocabulary(unit_id: str) -> None:
    res = client.get(f"/api/english/grammar/lessons/{unit_id}")
    if res.status_code in (400, 404):
        pytest.skip(f"lesson {unit_id} unavailable in this environment")
    assert res.status_code == 200, res.text
    data = res.json()
    vocab = data.get("vocabulary") or []
    assert vocab
    for item in vocab:
        assert isinstance(item.get("lemma"), str) and item["lemma"]
        assert isinstance(item.get("translation"), str) and item["translation"]
        assert isinstance(item.get("pronunciation"), str) and item["pronunciation"]
    lemmas = [item["lemma"] for item in vocab]
    assert len(lemmas) == len(set(lemmas))

    expected = _desktop_vocabulary(data)
    assert len(vocab) == len(expected)
    for got, want in zip(vocab, expected):
        assert got["lemma"] == want["lemma"]
        assert got["translation"] == want["translation"]
        assert got["pronunciation"] == want["pronunciation"]


def test_advanced_lesson_vocabulary_pronunciation_keys() -> None:
    _assert_lesson_vocabulary("adv001")


def test_murphy_lesson_vocabulary_matches_desktop() -> None:
    _assert_lesson_vocabulary("u001")


def test_advanced_answer_check_is_desktop_exact() -> None:
    data = client.get("/api/english/grammar/lessons/adv001").json()
    exercises = data["exercises"]
    assert exercises

    choice = next(ex for ex in exercises if ex.get("type") == "choice")
    right = _answer_for(choice)
    assert client.post(
        "/api/english/grammar/check",
        json={
            "lesson_id": "adv001",
            "drill_id": choice["id"],
            "answer": right,
            "source": "advanced",
        },
    ).json()["correct"] is True
    # В десктопе choice сверяет текст варианта, а не номер кнопки.
    assert client.post(
        "/api/english/grammar/check",
        json={
            "lesson_id": "adv001",
            "drill_id": choice["id"],
            "answer": str(choice.get("a")),
            "source": "advanced",
        },
    ).json()["correct"] is False

    gap = next(ex for ex in exercises if ex.get("type") == "gap")
    # Конечная точка допустима; раскрытие umlaut/ß и регистр — нет.
    with_dot = client.post(
        "/api/english/grammar/check",
        json={
            "lesson_id": "adv001",
            "drill_id": gap["id"],
            "answer": _answer_for(gap) + ".",
            "source": "advanced",
        },
    )
    assert with_dot.json()["correct"] is True

    assert gdata.answer_ok("Schön", ["schön"]) is True
    assert gdata.answer_ok("schoen", ["schön"]) is False
    assert gdata.answer_ok("Straße.", ["Straße"]) is True
    assert gdata.answer_ok("Strasse", ["Straße"]) is False
    assert gdata.answer_ok("zu  Hause", ["zu hause"]) is True
    assert gdata.answer_ok("I’m  ready", ["i'm ready"]) is True

    answers = gdata.lesson_answers(choice)
    assert answers == [right]
    assert gdata.answer_verdict(choice, "1", allow_index=False)[0] is False
    assert gdata.answer_verdict(choice, "1", allow_index=True)[0] is True


def test_advanced_progress_keys_do_not_overlap_murphy() -> None:
    assert course.lesson_key("adv001") != course.lesson_key("u001")
    assert course.exercise_key("adv001", "e1") != course.exercise_key("u001", "e1")

    _register(f"T-ADV-{uuid.uuid4().hex[:6]}")
    data = client.get("/api/english/grammar/lessons/adv001").json()
    ex = data["exercises"][0]
    verdict = client.post(
        "/api/english/grammar/check",
        json={
            "lesson_id": "adv001",
            "drill_id": ex["id"],
            "answer": _answer_for(ex),
            "source": "advanced",
        },
    )
    assert verdict.status_code == 200, verdict.text
    assert verdict.json()["correct"] is True
    after = client.get("/api/english/grammar/lessons/adv001").json()
    assert after["exercises"][0]["worked"] is True
