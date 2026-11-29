"""Focused tests for teacher service: groups, access control, overview."""

from __future__ import annotations

import os
import uuid

os.environ["DATABASE_URL"] = "sqlite:///./test_teacher_service.db"

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register(callsign: str | None = None, pin: str = "1234") -> dict:
    cs = callsign or f"T-{uuid.uuid4().hex[:8]}"
    reg = client.post("/api/pilots/register", json={"callsign": cs, "pin": pin})
    assert reg.status_code == 200, reg.text
    token = reg.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return reg.json()


def _logout() -> None:
    client.post("/api/pilots/logout")
    client.cookies.clear()


def _login(callsign: str, pin: str = "1234") -> dict:
    res = client.post("/api/pilots/login", json={"callsign": callsign, "pin": pin})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


def _make_word() -> dict:
    seed = client.post("/api/english/seed?limit=20&batch=20")
    assert seed.status_code == 200
    words = client.get("/api/english/words?limit=5").json()
    assert words
    return words[0]


def test_dev_is_teacher_and_can_flag_teacher() -> None:
    old = settings.dev_pilots
    settings.dev_pilots = "DevTeacher"
    try:
        dev = _register("DevTeacher")
        assert dev["is_developer"] is True
        assert dev["is_teacher"] is True

        me = client.get("/api/pilots/me").json()
        assert me["is_teacher"] is True

        _logout()
        cadet = _register()
        cadet_id = cadet["id"]
        assert cadet["is_teacher"] is False

        _logout()
        _login("DevTeacher")
        flag = client.patch(f"/api/teacher/pilots/{cadet_id}", json={"is_teacher": True})
        assert flag.status_code == 200, flag.text
        assert flag.json()["is_teacher"] is True

        _logout()
        _login(cadet["callsign"])
        me2 = client.get("/api/pilots/me").json()
        assert me2["is_teacher"] is True
    finally:
        settings.dev_pilots = old


def test_group_create_add_list_and_membership() -> None:
    old = settings.dev_pilots
    settings.dev_pilots = "DevGroup"
    try:
        _register("DevGroup")  # dev = teacher
        _logout()
        student = _register()
        sid = student["id"]
        _logout()
        teacher = _login("DevGroup")

        g = client.post("/api/teacher/groups", json={"name": "A1"})
        assert g.status_code == 200, g.text
        gid = g.json()["id"]
        assert g.json()["name"] == "A1"

        groups = client.get("/api/teacher/groups").json()["groups"]
        assert any(x["id"] == gid and x["student_count"] == 0 for x in groups)

        add = client.post(f"/api/teacher/groups/{gid}/members", json={"pilot_id": sid})
        assert add.status_code == 200, add.text
        assert any(s["id"] == sid for s in add.json()["students"])

        students = client.get("/api/teacher/students").json()["students"]
        assert any(s["id"] == sid for s in students)

        group_students = client.get(f"/api/teacher/groups/{gid}/students").json()["students"]
        assert [s["id"] for s in group_students] == [sid]

        groups2 = client.get("/api/teacher/groups").json()["groups"]
        g2 = next(x for x in groups2 if x["id"] == gid)
        assert g2["student_count"] == 1
    finally:
        settings.dev_pilots = old


def test_non_member_target_rejected_for_teacher() -> None:
    old = settings.dev_pilots
    settings.dev_pilots = "DevReject"
    try:
        _register("DevReject")
        _logout()
        outsider = _register()
        outsider_id = outsider["id"]
        _logout()
        _login("DevReject")
        word = _make_word()

        res = client.post(
            "/api/english/practice/tasks",
            json={"title": "Nope", "goal": 1, "pilot_id": outsider_id, "word_ids": [word["id"]]},
        )
        assert res.status_code == 403, res.text

        # Self-assignment is allowed for teacher
        ok = client.post(
            "/api/english/practice/tasks",
            json={"title": "Self", "goal": 1, "word_ids": [word["id"]]},
        )
        assert ok.status_code == 200, ok.text
    finally:
        settings.dev_pilots = old


def test_overview_aggregates_attempts_and_pct() -> None:
    old = settings.dev_pilots
    settings.dev_pilots = "DevOverview"
    try:
        teacher = _register("DevOverview")
        _logout()
        student = _register()
        sid = student["id"]
        _logout()
        _login("DevOverview")

        g = client.post("/api/teacher/groups", json={"name": "B1"}).json()
        gid = g["id"]
        client.post(f"/api/teacher/groups/{gid}/members", json={"pilot_id": sid})

        word = _make_word()
        task = client.post(
            "/api/english/practice/tasks",
            json={
                "title": "Overview task",
                "goal": 2,
                "pilot_id": sid,
                "word_ids": [word["id"]],
            },
        )
        assert task.status_code == 200, task.text
        tid = task.json()["id"]

        # student performs attempts
        _logout()
        _login(student["callsign"])
        a1 = client.post(
            f"/api/english/practice/tasks/{tid}/attempt",
            json={"word_id": word["id"], "score": 90},
        )
        assert a1.status_code == 200, a1.text
        a2 = client.post(
            f"/api/english/practice/tasks/{tid}/attempt",
            json={"word_id": word["id"], "score": 95},
        )
        assert a2.status_code == 200, a2.text

        _logout()
        _login("DevOverview")
        overview = client.get(f"/api/teacher/overview?group_id={gid}")
        assert overview.status_code == 200, overview.text
        data = overview.json()
        assert data["students"] == 1
        assert data["tasks"] == 1
        assert data["complete"] == 1
        assert data["attempts"] >= 2
        assert data["good_total"] >= 2
        assert data["need_total"] >= 2
        assert data["avg_pct"] == 100
        row = data["by_student"][0]
        assert row["id"] == sid
        assert row["tasks"] == 1
        assert row["complete"] == 1
        assert row["pct"] == 100
        assert row["attempts"] >= 2
    finally:
        settings.dev_pilots = old
