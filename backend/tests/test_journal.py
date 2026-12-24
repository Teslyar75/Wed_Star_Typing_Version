"""Журнал занятий: повтор не удваивает, речь считается один раз, чужое не видно."""
from __future__ import annotations

import time
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import study_log
from app.db import SessionLocal
from app.main import app
from app.study_log import StudyDay, StudyEvent


@pytest.fixture
def pilot():
    with TestClient(app) as c:
        me = c.post("/api/pilots/register", json={"callsign": f"J{uuid.uuid4().hex[:10]}", "pin": "1234"}).json()
        c.pid = me["id"]
        c.headers["user-agent"] = "Mozilla/5.0"
        yield c


def rows(pid: int) -> list[StudyEvent]:
    with SessionLocal() as db:
        return list(db.scalars(select(StudyEvent).where(StudyEvent.pilot_id == pid).order_by(StudyEvent.id)))


def totals(pid: int) -> dict[str, tuple[int, int]]:
    with SessionLocal() as db:
        return {r.section: (r.items, r.good) for r in db.scalars(select(StudyDay).where(StudyDay.pilot_id == pid))
                if r.items}


def test_repeat_and_run_from_two_ways_count_once(pilot) -> None:
    now = time.time()
    run = {"mode": "cargo", "chars": 120, "typed": 125, "errors": 3, "cpm": 210.55, "elapsed": 34.2}
    batch = {"events": [
        {"id": f"a:de:{int(now * 1000)}", "at": now, "section": "review", "lang": "de", "ref": "haus-noun", "ok": True},
        {"id": "x-run", "at": now - 50, "section": "typing", "lang": "ru", "score": 97, "ok": True, "seconds": 34.2,
         "run": run},
    ]}
    pilot.headers["user-agent"] = "StarTyping-Desktop"
    assert pilot.post("/api/journal", json=batch).json() == {"taken": 2, "added": 2, "skipped": 0}
    assert pilot.post("/api/journal", json=batch).json() == {"taken": 2, "added": 0, "skipped": 0}
    # Тот же заход приходит и полным обменом с десктопом.
    me = pilot.get("/api/pilots/me").json()
    r = pilot.post("/api/integration/sync", json={"callsign": me["callsign"], "runs": [{**run, "acc": 97, "ts": now - 50}]})
    assert r.status_code == 200 and r.json()["report"]["runs"] == 1
    assert totals(pilot.pid) == {"review": (1, 1), "typing": (1, 1)}
    assert {e.client for e in rows(pilot.pid)} == {"desktop"}


def test_speech_is_one_exercise(pilot) -> None:
    """Распознавание уже записало речь; глагол только уточняет, что это было."""
    with SessionLocal() as db:
        from app.api_english import _record_speech_attempt
        from app.pilots import Pilot
        _record_speech_attempt(db, db.get(Pilot, pilot.pid), 0, "speaking", 91, checked=True)
    assert pilot.post("/api/english/verbs/score", json={"lemma": "go", "tense": "past_simple", "score": 91}).status_code == 200
    got = rows(pilot.pid)
    assert [(e.section, e.ref, e.score, e.ok, e.checked) for e in got] == [("verbs", "v:go:past_simple", 91, True, True)]
    assert totals(pilot.pid) == {"verbs": (1, 1)}


def test_homework_keeps_its_task(pilot) -> None:
    task = pilot.post("/api/english/practice/tasks", json={
        "title": "ДЗ", "items": [{"type": "verb", "source_id": "go", "label": "go"}]}).json()
    pilot.post(f"/api/english/practice/tasks/{task['id']}/attempt", json={"item_key": task["items"][0]["key"], "score": 70})
    [e] = rows(pilot.pid)
    assert (e.task_id, e.section, e.ok, e.checked) == (task["id"], "practice", False, False)


def test_pause_is_not_study_time(pilot) -> None:
    now = time.time() - 4000
    ats = [now, now + 20, now + 50, now + 50 + 3 * study_log.PAUSE]
    pilot.post("/api/journal", json={"events": [
        {"id": f"e{i}-{at}", "at": at, "section": "review", "lang": "fr", "ok": i != 1} for i, at in enumerate(ats)]})
    assert [e.seconds for e in rows(pilot.pid)] == [0, 20, 30, 0]
    out = pilot.get("/api/journal/days?lang=fr&days=3").json()
    assert out["sections"] == [{"section": "review", "items": 4, "good": 3, "seconds": 50}]
    assert pilot.get("/api/journal/days?lang=it").json()["days"] == []


def test_broken_row_does_not_stop_the_queue(pilot) -> None:
    r = pilot.post("/api/journal", json={"events": ["?", {"id": "bad", "at": "вчера", "section": "review"},
                                                    {"id": "good", "at": time.time(), "section": "review"}]})
    assert r.json() == {"taken": 1, "added": 1, "skipped": 2}


def test_day_of_the_student_and_future_time(pilot) -> None:
    now = time.time()
    pilot.post("/api/journal", json={"events": [
        {"id": "future", "at": now + 9e6, "section": "review", "day": "2001-01-01"}]})
    [e] = rows(pilot.pid)
    assert e.done_at <= study_log.utcnow() and e.day != "2001-01-01"


def test_clients_and_access(pilot) -> None:
    pilot.post("/api/speedread/results", json={"mode": "rsvp", "wpm": 300, "words": 200, "elapsed": 40, "score": 1})
    pilot.post("/api/speedread/results", json={"mode": "rsvp", "wpm": 310, "words": 200, "elapsed": 40, "score": 1},
               headers={"referer": "http://localhost/mobile-module/"})
    assert pilot.get("/api/journal/days").json()["clients"] == {"web": 1, "mobile": 1}
    with TestClient(app) as guest:
        assert guest.get("/api/journal/days").status_code == 401
        assert guest.post("/api/journal", json={"events": []}).status_code == 401
        guest.post("/api/pilots/register", json={"callsign": f"K{uuid.uuid4().hex[:10]}", "pin": "1234"})
        assert guest.get("/api/journal/days").json()["days"] == []


def test_forgotten_with_the_pilot(pilot) -> None:
    pilot.post("/api/journal", json={"events": [{"id": "one", "at": time.time(), "section": "review"}]})
    assert rows(pilot.pid)
    r = pilot.request("DELETE", f"/api/pilots/{pilot.pid}", json={"pin": "1234"})
    assert r.status_code == 200, r.text
    assert not rows(pilot.pid) and not totals(pilot.pid)
