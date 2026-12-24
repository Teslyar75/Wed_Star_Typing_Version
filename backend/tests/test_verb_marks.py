"""Тесты API свайп-сортировки глаголов (known / unknown / clear)."""
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db, init_db
from app.main import app


def test_verb_marks_persistence_and_list_integration() -> None:
    init_db()  # база набора тестов могла остаться от прошлой версии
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


@pytest.fixture
def client():
    """Своя база в памяти: общую базу набора тестов не трогаем."""
    init_db()
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    make = sessionmaker(bind=engine, autoflush=False)

    def own_db():
        with make() as db:
            yield db

    app.dependency_overrides[get_db] = own_db
    yield TestClient(app)
    app.dependency_overrides.pop(get_db, None)
    engine.dispose()


def _pilot(client: TestClient, name: str) -> TestClient:
    assert client.post("/api/pilots/register", json={"callsign": name, "pin": "4821"}).status_code == 200
    return client


def _deck(client, **params) -> dict:
    return client.get("/api/english/verbs", params={"view": "main", **params}).json()


def test_returned_verbs_go_to_the_end_of_the_list(client) -> None:
    me = _pilot(client, "VerbDeck")
    first = _deck(me, limit=30)
    total = first["total"]
    assert total > 1000 and len(first["items"]) == 30 and first["counts"] == {"main": total, "known": 0, "unknown": 0}
    assert sum(first["kinds"].values()) == total
    a, b = (x["lemma"] for x in first["items"][:2])

    def mark(lemma: str, value: str) -> None:
        assert me.post("/api/english/verbs/mark", json={"lemma": lemma, "mark": value}).status_code == 200

    mark(a, "known")
    mark(b, "unknown")
    assert [x["lemma"] for x in _deck(me, view="known")["items"]] == [a]
    assert _deck(me, view="unknown")["items"][0]["info"]["status"] == "needs_review"
    mark(b, "")
    time.sleep(0.003)
    mark(a, "")
    end = _deck(me, offset=total - 2)
    assert [x["lemma"] for x in end["items"]] == [b, a] and end["items"][0]["returned"]
    assert end["items"][0]["info"]["status"] == "not_started"
    # порядок возврата видят и десктоп, и мобильный модуль
    back = me.get("/api/integration/sync").json()["langs"]["en"]["marks_back"]
    assert 0 < back[b] < back[a]
    assert me.get("/api/integration/path").json()["marks"]["*"]["returned"] == [f"v:{b}", f"v:{a}"]


def test_filters_and_search(client) -> None:
    me = client
    data = _deck(me, kind="irregular", level="A1", limit=200)
    assert data["items"] and all(x["irregular"] and x["level"] == "A1" for x in data["items"])
    assert _deck(me, q="went")["items"][0]["lemma"] == "go"
    assert me.get("/api/english/verbs?view=junk").status_code == 422


def test_tense_progress_is_shared_with_the_path(client) -> None:
    me = _pilot(client, "VerbTense")

    def send(**body) -> dict:
        r = me.post("/api/english/verbs/progress", json={"lemma": "go", **body})
        assert r.status_code == 200, r.text
        return r.json()

    out = send(step=4, score=91)
    assert out["passed"] and out["item"]["steps"][4]["status"] == "mastered"
    assert me.get("/api/english/verbs/scores").json()["scores"] == {"go:past_simple": 91}
    assert "v:go" in me.get("/api/integration/path").json()["progress"]
    assert send(step=0, mark="review")["item"]["steps"][0]["status"] == "needs_review"
    assert send(step=0, mark="")["item"]["steps"][0]["status"] == "not_started"
    assert send(score=88)["item"]["wordBest"] == 88
    assert me.post("/api/english/verbs/progress", json={"lemma": "go"}).status_code == 422
    assert me.post("/api/english/verbs/progress", json={"lemma": "go", "mark": "known"}).status_code == 422
    assert me.post("/api/english/verbs/progress", json={"lemma": "zzz", "score": 1}).status_code == 404
    detail = me.get("/api/english/verbs/go").json()
    assert detail["item"]["irregular"] and detail["tenses"][0]["forms"]["negative"][0] == "I do not go"


def test_desktop_order_and_old_score_keys(client) -> None:
    me = _pilot(client, "VerbSync")

    def push(**en) -> dict:
        r = me.post("/api/integration/sync", json={"callsign": "VerbSync", "langs": {"en": en}})
        assert r.status_code == 200, r.text
        return me.get("/api/integration/sync").json()["langs"]["en"]

    push(marks={"go": "known"})
    doc = push(marks={"go": ""}, marks_back={"go": 50, "be": 70}, scores={"go:4": 85})
    assert doc["marks_back"] == {"go": 50, "be": 70} and doc["scores"] == {"go:past_simple": 85}
    assert push(marks_back={"go": 20})["marks_back"]["go"] == 50
    doc = push(marks={"be": "unknown"}, marks_back={"be": 90})
    assert doc["marks"] == {"be": "unknown"} and "be" not in doc["marks_back"]
