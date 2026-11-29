"""Отметки «проработано», история заданий и покрытие курса уровня."""

from __future__ import annotations

import os
import uuid
from pathlib import Path

DESKTOP = Path(r"D:\tmp\st-terra")
if DESKTOP.is_dir():
    os.environ["STAMINA_REPO_ROOT"] = str(DESKTOP)
os.environ["DATABASE_URL"] = "sqlite:///./test_course_progress.db"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register(callsign: str | None = None) -> dict:
    cs = callsign or f"T-{uuid.uuid4().hex[:8]}"
    res = client.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


def _logout() -> None:
    client.post("/api/pilots/logout")
    client.cookies.clear()


def _login(callsign: str) -> dict:
    res = client.post("/api/pilots/login", json={"callsign": callsign, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


def _make_word() -> dict:
    assert client.post("/api/english/seed?limit=20&batch=20").status_code == 200
    words = client.get("/api/english/words?limit=5").json()
    assert words
    return words[0]


def _teacher_and_student(name: str) -> tuple[dict, dict, int]:
    old = settings.dev_pilots
    settings.dev_pilots = name
    teacher = _register(name)
    _logout()
    student = _register()
    _logout()
    _login(name)
    group = client.post("/api/teacher/groups", json={"name": "A1"}).json()
    client.post(f"/api/teacher/groups/{group['id']}/members", json={"pilot_id": student["id"]})
    return teacher, student, group["id"]


def test_task_events_are_idempotent_and_visible() -> None:
    teacher, student, _ = _teacher_and_student("DevEvents")
    try:
        word = _make_word()
        task = client.post(
            "/api/english/practice/tasks",
            json={"title": "Events", "goal": 1, "pilot_id": student["id"], "word_ids": [word["id"]]},
        )
        assert task.status_code == 200, task.text
        tid = task.json()["id"]

        _logout()
        _login(student["callsign"])
        first = client.post(
            f"/api/english/practice/tasks/{tid}/attempt", json={"word_id": word["id"], "score": 90}
        )
        assert first.status_code == 200, first.text
        assert first.json()["done"] is True
        client.post(f"/api/english/practice/tasks/{tid}/attempt",
                    json={"word_id": word["id"], "score": 95})

        _logout()
        _login("DevEvents")
        events = client.get(f"/api/english/practice/tasks/{tid}/events").json()["events"]
        kinds = [e["kind"] for e in events]
        assert kinds == ["assigned", "started", "completed"], kinds
        assert len(kinds) == len(set(kinds))
    finally:
        settings.dev_pilots = ""


def test_word_mark_moves_unworked_first() -> None:
    teacher, student, _ = _teacher_and_student("DevMark")
    try:
        word = _make_word()
        task = client.post(
            "/api/english/practice/tasks",
            json={"title": "Word mark", "goal": 1, "pilot_id": student["id"], "word_ids": [word["id"]]},
        )
        tid = task.json()["id"]
        _logout()
        _login(student["callsign"])
        res = client.post(
            f"/api/english/practice/tasks/{tid}/attempt", json={"word_id": word["id"], "score": 90}
        )
        assert res.status_code == 200, res.text

        # В CI словарь может быть совсем маленьким: обходим все страницы,
        # а не только первую, и проверяем порядок на полном списке.
        items: list[dict] = []
        offset = 0
        while True:
            page = client.get(
                f"/api/english/set/top-1000?limit=120&offset={offset}"
            ).json()
            rows = page["items"]
            items.extend(rows)
            offset += len(rows)
            if not rows or offset >= page["total"]:
                break
        by_id = {row["id"]: row for row in items}
        assert by_id[word["id"]]["worked"] is True
        # Отмеченные слова уходят в конец списка, не разрывая его.
        flags = [bool(row.get("worked")) for row in items]
        assert flags == sorted(flags)
    finally:
        settings.dev_pilots = ""


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_grammar_answer_marks_exercise_and_lesson() -> None:
    teacher, student, _ = _teacher_and_student("DevGrammar")
    try:
        lessons = client.get("/api/english/grammar/index").json()["lessons"]
        assert lessons
        lid = lessons[0]["id"]
        detail = client.get(f"/api/english/grammar/lessons/{lid}").json()
        exercises = detail["exercises"]
        assert exercises
        ex = exercises[0]
        answer = str(ex["a"]) if isinstance(ex["a"], int) else (
            ex["a"][0] if isinstance(ex["a"], list) else str(ex["a"])
        )

        _logout()
        _login(student["callsign"])
        verdict = client.post(
            "/api/english/grammar/check",
            json={"lesson_id": lid, "drill_id": ex["id"], "answer": answer},
        )
        assert verdict.status_code == 200, verdict.text
        assert verdict.json()["correct"] is True, verdict.text
        after = client.get(f"/api/english/grammar/lessons/{lid}").json()
        assert after["exercises"][0]["worked"] is True
    finally:
        settings.dev_pilots = ""


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_plugin_grammar_answer_marks_exercise() -> None:
    teacher, student, _ = _teacher_and_student("DevPlugin")
    try:
        index = client.get("/api/languages/de/grammar/lessons").json()
        lessons = index.get("lessons") or []
        if not lessons:
            pytest.skip("нет уроков грамматики плагина")
        lid = lessons[0]["id"]
        detail = client.get(f"/api/languages/de/grammar/lessons/{lid}").json()
        exercises = detail["exercises"]
        if not exercises:
            return
        ex = exercises[0]
        answers = ex.get("a") or []
        answer = answers[0] if isinstance(answers, list) and answers else str(answers)

        _logout()
        _login(student["callsign"])
        verdict = client.post(
            "/api/languages/de/grammar/check",
            json={"lesson_id": lid, "drill_id": ex["id"], "answer": answer},
        )
        assert verdict.status_code == 200, verdict.text
        assert verdict.json()["correct"] is True, verdict.text
        after = client.get(f"/api/languages/de/grammar/lessons/{lid}").json()
        assert after["exercises"][0]["worked"] is True
    finally:
        settings.dev_pilots = ""


def test_coverage_shows_teacher_and_student_sides() -> None:
    teacher, student, gid = _teacher_and_student("DevCoverage")
    try:
        word = _make_word()
        task = client.post(
            "/api/english/practice/tasks",
            json={"title": "Coverage", "goal": 1, "pilot_id": student["id"], "word_ids": [word["id"]]},
        )
        tid = task.json()["id"]
        _logout()
        _login(student["callsign"])
        client.post(f"/api/english/practice/tasks/{tid}/attempt",
                    json={"word_id": word["id"], "score": 90})

        _logout()
        _login("DevCoverage")
        report = client.get(
            f"/api/teacher/coverage?system=frequency&ref=top-1000&language=en&group_id={gid}&student_id={student['id']}"
        )
        assert report.status_code == 200, report.text
        data = report.json()
        assert data["student"]["id"] == student["id"]
        assert data["by_kind"]["word"]["assigned"] >= 1
        assert data["by_kind"]["word"]["worked"] >= 1
        assert data["by_kind"]["word"]["total"] > data["by_kind"]["word"]["assigned"]
        assert data["missing_worked"]
        assert any(e["kind"] == "completed" for e in data["events"])

        other = _register()
        _logout()
        _login("DevCoverage")
        denied = client.get(
            f"/api/teacher/coverage?system=frequency&ref=top-1000&student_id={other['id']}"
        )
        assert denied.status_code == 403, denied.text
    finally:
        settings.dev_pilots = ""
