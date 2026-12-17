"""Тесты API свайп-сортировки глаголов (known / unknown / clear)."""
from fastapi.testclient import TestClient
from app.main import app


def test_verb_marks_persistence_and_list_integration() -> None:
    client = TestClient(app)

    # Set known (swipe right)
    r1 = client.post("/api/english/verbs/mark", json={"lemma": "go", "mark": "known"})
    assert r1.status_code == 200
    assert r1.json()["mark"] == "known"
    assert r1.json()["marks"]["go"] == "known"

    # GET /verbs/marks returns it
    r2 = client.get("/api/english/verbs/marks")
    assert r2.status_code == 200
    assert r2.json()["marks"]["go"] == "known"

    # GET /verbs includes mark alongside worked
    r3 = client.get("/api/english/verbs?q=go&limit=10")
    assert r3.status_code == 200
    go_items = [x for x in r3.json()["items"] if x["lemma"].lower() == "go"]
    assert go_items, "verb 'go' should be in /api/english/verbs"
    assert go_items[0]["mark"] == "known"
    assert "worked" in go_items[0]

    # Set unknown (swipe left)
    r4 = client.post("/api/english/verbs/mark", json={"lemma": "go", "mark": "unknown"})
    assert r4.status_code == 200
    assert r4.json()["marks"]["go"] == "unknown"

    # Clear mark
    r5 = client.post("/api/english/verbs/mark", json={"lemma": "go", "mark": ""})
    assert r5.status_code == 200
    assert "go" not in r5.json()["marks"]

    # Reject invalid mark
    r_bad = client.post("/api/english/verbs/mark", json={"lemma": "go", "mark": "maybe"})
    assert r_bad.status_code == 422
