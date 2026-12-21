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
from app.lounge_sim.missions import MISSIONS_BY_KIND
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


def test_linux_missions_and_reference(seeded_db) -> None:
    with _new_client() as c:
        st = c.get("/api/lounge/terminal/linux/state")
        assert st.status_code == 200
        data = st.json()
        assert data["kind"] == "linux"
        assert len(data["missions"]) == 13
        assert data["completed_ids"] == []

        ref = c.get("/api/lounge/terminal/linux/reference")
        assert ref.status_code == 200
        assert ref.json()["total"] == 50
        assert len(ref.json()["topics"]) == 10

        # Миссия 1: id
        r1 = c.post("/api/lounge/terminal/linux/exec", json={"cmd": "id", "mission_id": "mission_1"})
        assert r1.status_code == 200
        j1 = r1.json()
        assert "uid=" in j1["output"]
        assert j1["solved"] is True
        assert j1["xp_gained"] == 50
        assert "mission_1" in j1["completed_ids"]

        # Повторное выполнение не начисляет XP второй раз
        r1_dup = c.post("/api/lounge/terminal/linux/exec", json={"cmd": "id", "mission_id": "mission_1"})
        assert r1_dup.json()["xp_gained"] == 0

        # Миссия 2: cd /var/log && cat syslog (сохраняется cwd)
        r2 = c.post(
            "/api/lounge/terminal/linux/exec",
            json={"cmd": "cd /var/log && cat syslog", "mission_id": "mission_2"},
        )
        assert r2.status_code == 200
        j2 = r2.json()
        assert j2["solved"] is True
        assert j2["cwd"] == "/var/log"
        assert j2["score"] == 100


def test_powershell_missions_and_calls_persistence(seeded_db) -> None:
    with _new_client() as c:
        st = c.get("/api/lounge/terminal/powershell/state")
        assert st.status_code == 200
        assert len(st.json()["missions"]) == 14

        ref = c.get("/api/lounge/terminal/powershell/reference")
        assert ref.status_code == 200
        assert ref.json()["total"] == 40

        r1 = c.post(
            "/api/lounge/terminal/powershell/exec",
            json={"cmd": "Get-Process", "mission_id": "mission_1"},
        )
        assert r1.status_code == 200
        assert r1.json()["solved"] is True

        # Миссия 6 проверяет sim.calls
        r6 = c.post(
            "/api/lounge/terminal/powershell/exec",
            json={"cmd": "Stop-Process -Name pwsh", "mission_id": "mission_6"},
        )
        assert r6.status_code == 200
        assert r6.json()["solved"] is True


def test_docker_missions_state_persistence_and_reset(seeded_db) -> None:
    with _new_client() as c:
        st = c.get("/api/lounge/terminal/docker/state")
        assert st.status_code == 200
        assert len(st.json()["missions"]) == 14

        ref = c.get("/api/lounge/terminal/docker/reference")
        assert ref.status_code == 200
        assert ref.json()["total"] == 112

        # Миссия 1: docker run -d ship/radio
        r1 = c.post(
            "/api/lounge/terminal/docker/exec",
            json={"cmd": "docker run -d ship/radio", "mission_id": "mission_1"},
        )
        assert r1.status_code == 200
        assert r1.json()["solved"] is True
        assert r1.json()["containers_count"] == 1

        # Миссия 2: запуск my_orion — предыдущий контейнер сохранился между запросами
        r2 = c.post(
            "/api/lounge/terminal/docker/exec",
            json={"cmd": "docker run -d -p 9000:9000 --name my_orion ship/orion", "mission_id": "mission_2"},
        )
        assert r2.status_code == 200
        assert r2.json()["solved"] is True
        assert r2.json()["containers_count"] == 2

        # Миссия 3: docker ps видит my_orion
        r3 = c.post(
            "/api/lounge/terminal/docker/exec",
            json={"cmd": "docker ps", "mission_id": "mission_3"},
        )
        assert r3.status_code == 200
        assert "my_orion" in r3.json()["output"]
        assert r3.json()["solved"] is True

        # Сброс симулятора (прогресс остаётся)
        rr = c.post("/api/lounge/terminal/docker/reset", json={"clear_progress": False})
        assert rr.status_code == 200
        assert rr.json()["containers_count"] == 0
        assert len(rr.json()["completed_ids"]) == 3


def test_unseeded_terminal_trainer_returns_503(tmp_path, monkeypatch) -> None:
    engine, Session = _make_session(tmp_path, "empty_terminal.db")
    monkeypatch.setattr(db_source, "SessionLocal", Session)
    try:
        with TestClient(app) as c:
            res = c.get("/api/lounge/terminal/linux/state")
            assert res.status_code == 503
            assert "not seeded" in res.json()["detail"]
    finally:
        engine.dispose()


def test_unknown_kind_returns_404() -> None:
    with TestClient(app) as c:
        assert c.get("/api/lounge/terminal/dos/state").status_code == 404
