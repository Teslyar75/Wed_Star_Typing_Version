"""Тесты API отметки «Знаю» для фразовых глаголов."""
from fastapi.testclient import TestClient
from app.main import app


def test_phrasal_known_persistence() -> None:
    client = TestClient(app)
    r0 = client.get("/api/english/phrasal-verbs")
    assert r0.status_code == 200
    body0 = r0.json()
    assert "known_ids" in body0

    r1 = client.post("/api/english/phrasal-verbs/known", json={"entry_id": "give-up", "known": True})
    assert r1.status_code == 200
    assert "give-up" in r1.json()["known_ids"]

    r2 = client.get("/api/english/phrasal-verbs/known")
    assert r2.status_code == 200
    assert "give-up" in r2.json()["known_ids"]

    r3 = client.post("/api/english/phrasal-verbs/known", json={"entry_id": "give-up", "known": False})
    assert r3.status_code == 200
    assert "give-up" not in r3.json()["known_ids"]


def test_phrasal_reps_threshold_target_and_persistence() -> None:
    client = TestClient(app)
    r_init = client.post("/api/english/phrasal-verbs/rep-target", json={"target": 5})
    assert r_init.status_code == 200
    assert r_init.json()["target"] == 5

    # Invalid target rejected
    r_bad = client.post("/api/english/phrasal-verbs/rep-target", json={"target": 7})
    assert r_bad.status_code == 422

    # score == 80 does NOT increment; score == 81 DOES increment
    eid = "test-rep-entry"
    r80 = client.post("/api/english/phrasal-verbs/reps", json={"entry_id": eid, "score": 80})
    assert r80.status_code == 200
    assert r80.json()["incremented"] is False
    c0 = r80.json()["count"]

    r81 = client.post("/api/english/phrasal-verbs/reps", json={"entry_id": eid, "score": 81})
    assert r81.status_code == 200
    assert r81.json()["incremented"] is True
    assert r81.json()["count"] == c0 + 1

    # Reach target 5 -> completed=True
    last = r81.json()
    while last["count"] < 5:
        last = client.post("/api/english/phrasal-verbs/reps", json={"entry_id": eid, "score": 92}).json()
    assert last["completed"] is True

    # Change target to 15 and verify persistence via GET /api/english/phrasal-verbs
    r15 = client.post("/api/english/phrasal-verbs/rep-target", json={"target": 15})
    assert r15.status_code == 200
    assert r15.json()["target"] == 15

    r_get = client.get("/api/english/phrasal-verbs")
    assert r_get.status_code == 200
    data = r_get.json()
    assert data["rep_target"] == 15
    assert data["reps"].get(eid, 0) >= 5
