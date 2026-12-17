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
