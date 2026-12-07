"""Тесты терминальных тренажёров Отдыха: Linux, PowerShell, Docker."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from app.main import app


def _new_client() -> TestClient:
    c = TestClient(app)
    cs = f"term-{uuid.uuid4().hex[:8]}"
    r = c.post("/api/pilots/register", json={"callsign": cs, "pin": ""})
    assert r.status_code == 200
    return c


def test_linux_missions_and_reference() -> None:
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


def test_powershell_missions_and_calls_persistence() -> None:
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


def test_docker_missions_state_persistence_and_reset() -> None:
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


def test_unknown_kind_returns_404() -> None:
    with TestClient(app) as c:
        assert c.get("/api/lounge/terminal/dos/state").status_code == 404
