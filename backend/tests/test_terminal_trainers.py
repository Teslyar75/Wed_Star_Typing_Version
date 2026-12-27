"""Тесты терминальных тренажёров Отдыха: Linux, PowerShell, Docker."""

from __future__ import annotations

import json
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

import app.content_db_source as db_source
from app.content_models import ContentLesson, ContentReference, ContentVersion
from app.db import Base, get_db
from app.lounge_sim.engine import REF_BY_KIND, VALID_KINDS
from app.lounge_sim import terminal_missions as tm
from app.lounge_sim.terminal_missions import MISSIONS_BY_KIND
from app.main import app


def _make_session(tmp_path, name: str):
    engine = create_engine(
        f"sqlite:///{(tmp_path / name).as_posix()}",
        connect_args={"check_same_thread": False},
        poolclass=NullPool,
    )
    Base.metadata.create_all(bind=engine)
    return engine, sessionmaker(bind=engine, autoflush=False, autocommit=False)


def _seed_terminal_content(Session) -> None:
    version = "2026.12.16"
    with Session() as db:
        db.add(ContentVersion(version=version, active=1))
        for kind in VALID_KINDS:
            for order_no, mission in enumerate(MISSIONS_BY_KIND[kind], start=1):
                body = {k: v for k, v in mission.items() if k != "check"}
                db.add(
                    ContentLesson(
                        content_version=version,
                        trainer=kind,
                        lesson_id=str(mission["id"]),
                        order_no=order_no,
                        module_id=str(mission.get("module") or ""),
                        title_key=str(mission.get("title") or ""),
                        keys=str(mission.get("keys") or ""),
                        body_json=json.dumps(body, ensure_ascii=False),
                    )
                )
            for order_no, topic in enumerate(REF_BY_KIND[kind].topics(), start=1):
                db.add(
                    ContentReference(
                        content_version=version,
                        trainer=kind,
                        topic_id=str(topic["id"]),
                        order_no=order_no,
                        title_key=str(topic.get("title") or ""),
                        blurb_key=str(topic.get("blurb") or ""),
                        theory_json=json.dumps(list(topic.get("theory") or []), ensure_ascii=False),
                        entries_json=json.dumps(list(topic.get("commands") or []), ensure_ascii=False),
                    )
                )
        db.commit()


@pytest.fixture()
def seeded_db(tmp_path, monkeypatch):
    engine, Session = _make_session(tmp_path, "terminal_trainers.db")
    _seed_terminal_content(Session)
    monkeypatch.setattr(db_source, "SessionLocal", Session)

    previous = app.dependency_overrides.get(get_db)

    def _override_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    try:
        yield Session
    finally:
        if previous is None:
            app.dependency_overrides.pop(get_db, None)
        else:
            app.dependency_overrides[get_db] = previous
        engine.dispose()


def _new_client() -> TestClient:
    c = TestClient(app)
    cs = f"term-{uuid.uuid4().hex[:8]}"
    r = c.post("/api/pilots/register", json={"callsign": cs, "pin": ""})
    assert r.status_code == 200
    return c


def _exec(c: TestClient, kind: str, cmd: str, mission: str | None = None) -> dict:
    r = c.post(f"/api/lounge/terminal/{kind}/exec", json={"cmd": cmd, "mission_id": mission})
    assert r.status_code == 200, r.text
    return r.json()


@pytest.mark.parametrize("kind", VALID_KINDS)
def test_every_mission_can_be_solved_over_http(seeded_db, kind) -> None:
    with _new_client() as c:
        state = c.get(f"/api/lounge/terminal/{kind}/state").json()
        assert [m["id"] for m in state["missions"]] == [m["id"] for m in MISSIONS_BY_KIND[kind]]
        assert "expected" not in state["missions"][0], "ответ не должен уходить клиенту вместе с заданием"
        total = 0
        for mission in MISSIONS_BY_KIND[kind][:-1]:
            assert c.post(f"/api/lounge/terminal/{kind}/mission", json={"mission_id": mission["id"]}).status_code == 200
            for cmd in mission["expected"]:
                last = _exec(c, kind, cmd, mission["id"])
            assert last["solved"], (mission["id"], last["output"])
            assert last["after"] and last["xp_gained"] == mission["xp"]
            total += mission["xp"]
        assert last["score"] == total
        assert _exec(c, kind, mission["expected"][-1], mission["id"])["xp_gained"] == 0


def test_reference_counts_come_from_content(seeded_db) -> None:
    with _new_client() as c:
        for kind in VALID_KINDS:
            ref = c.get(f"/api/lounge/terminal/{kind}/reference").json()
            assert ref["total"] == len(REF_BY_KIND[kind].commands())
            assert len(ref["topics"]) == len(REF_BY_KIND[kind].topics())


def test_partial_mission_is_not_solved(seeded_db) -> None:
    with _new_client() as c:
        first = _exec(c, "linux", "pwd", "mission_1")
        assert not first["solved"] and "1 из 3" in first["note"]
        _exec(c, "linux", "whoami", "mission_1")
        assert _exec(c, "linux", "id", "mission_1")["solved"]


def test_hints_open_one_by_one_and_lower_the_reward(seeded_db) -> None:
    mission = MISSIONS_BY_KIND["linux"][0]
    with _new_client() as c:
        for n, tip in enumerate(mission["tips"], 1):
            h = c.post("/api/lounge/terminal/linux/hint", json={"mission_id": "mission_1"}).json()
            assert (h["n"], h["tip"], h["solution"]) == (n, tip, [])
        h = c.post("/api/lounge/terminal/linux/hint", json={"mission_id": "mission_1"}).json()
        assert h["solution"] == mission["expected"]
        for cmd in mission["expected"]:
            last = _exec(c, "linux", cmd, "mission_1")
        assert last["xp_gained"] == tm.reward(mission, tm.SOLUTION) < mission["xp"]


def test_state_is_kept_between_requests_but_not_between_pilots(seeded_db) -> None:
    with _new_client() as a, _new_client() as b:
        _exec(a, "linux", "cd /var/log && sudo rm syslog")
        assert "No such file" in _exec(a, "linux", "cat syslog")["output"]
        assert _exec(b, "linux", "cat /var/log/syslog")["exit_code"] == 0, "чужая команда удалила файл всем"


def test_sandbox_commands_do_not_solve_missions(seeded_db) -> None:
    with _new_client() as c:
        res = _exec(c, "docker", "docker run -d ship/radio")
        assert not res["solved"] and res["containers_count"] == 1


def test_reset_clears_stand_and_keeps_progress(seeded_db) -> None:
    with _new_client() as c:
        assert _exec(c, "docker", "docker run -d ship/radio", "mission_1")["solved"]
        rr = c.post("/api/lounge/terminal/docker/reset", json={"clear_progress": False}).json()
        assert rr["containers_count"] == 0 and rr["completed_ids"] == ["mission_1"]


def test_content_of_previous_release_is_not_mixed_with_new_checks(seeded_db) -> None:
    """База ещё со старыми миссиями: показываем те, что пришли с сервером."""
    with seeded_db() as db:
        for row in db.query(ContentLesson).filter_by(trainer="linux"):
            row.body_json = json.dumps({"id": row.lesson_id, "title": "Старая", "hint": "Старая"})
        db.commit()
    with _new_client() as c:
        titles = [m["title"] for m in c.get("/api/lounge/terminal/linux/state").json()["missions"]]
        assert titles == [m["title"] for m in MISSIONS_BY_KIND["linux"]]


@pytest.mark.parametrize("kind", VALID_KINDS)
def test_empty_database_uses_missions_shipped_with_the_server(tmp_path, monkeypatch, kind) -> None:
    """Новая установка: базу ещё не засеяли, а тренажёр уже работает."""
    engine, Session = _make_session(tmp_path, "empty_terminal.db")
    monkeypatch.setattr(db_source, "SessionLocal", Session)
    try:
        with TestClient(app) as c:
            state = c.get(f"/api/lounge/terminal/{kind}/state")
            assert state.status_code == 200
            assert [m["title"] for m in state.json()["missions"]] == [m["title"] for m in MISSIONS_BY_KIND[kind]]
            assert c.get(f"/api/lounge/terminal/{kind}/reference").status_code == 200
    finally:
        engine.dispose()


def test_unknown_kind_returns_404() -> None:
    with TestClient(app) as c:
        assert c.get("/api/lounge/terminal/dos/state").status_code == 404
