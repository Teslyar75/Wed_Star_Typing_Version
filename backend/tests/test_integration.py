"""Интеграция клиентов: билет десктопа, прогресс «Пути», обмен прогрессом."""

from __future__ import annotations

import hashlib
import json
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import api_integration as integ
from app.api_english import CardProgress, VocabWord
from app.config import settings
from app.db import Base, get_db, init_db
from app.main import app
from app.pilots import Pilot


SessionLocal = sessionmaker(autoflush=False, autocommit=False)


@pytest.fixture
def client():
    """Своя база в памяти на каждый тест: общую базу набора тестов не трогаем."""
    init_db()                       # регистрирует все таблицы в Base.metadata
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    SessionLocal.configure(bind=engine)

    def own_db():
        with SessionLocal() as db:
            yield db

    app.dependency_overrides[get_db] = own_db
    with SessionLocal() as db:
        for w in ("cat", "dog", "owl"):
            db.add(VocabWord(word=w, slug=w, translation="", example="", rank=1, meta=""))
        db.commit()
    yield TestClient(app)
    app.dependency_overrides.pop(get_db, None)
    engine.dispose()


@pytest.fixture
def me(client):
    r = client.post("/api/pilots/register", json={"callsign": "Ada", "pin": "1234"})
    assert r.status_code == 200
    return client


@pytest.fixture
def desktop(tmp_path, monkeypatch):
    folder = tmp_path / "pilots" / "p1"
    folder.mkdir(parents=True)
    (tmp_path / "pilots.json").write_text(json.dumps({"pilots": [{"id": "p1", "callsign": "Ada"}]}), "utf-8")
    (folder / "profile.json").write_text(json.dumps(
        {"callsign": "Ada", "pin": {"algo": "pbkdf2_sha256", "iter": 1000, "salt": "00" * 16, "hash": "11" * 32}}),
        "utf-8")
    monkeypatch.setattr(settings, "desktop_data_dir", str(tmp_path))

    def issue(ticket: str, age: float = 0) -> str:
        (folder / integ.TICKET_FILE).write_text(json.dumps({"tickets": [
            {"sha256": hashlib.sha256(ticket.encode()).hexdigest(), "created": time.time() - age}]}), "utf-8")
        return ticket

    return issue


def _enter(client, ticket, callsign="Ada"):
    return client.post("/api/integration/desktop-ticket", json={"callsign": callsign, "ticket": ticket})


def test_ticket_logs_in_once(client, desktop):
    t = desktop("a" * 40)
    r = _enter(client, t)
    assert r.status_code == 200 and r.json()["callsign"] == "Ada" and r.json()["token"]
    assert client.get("/api/pilots/me").json()["callsign"] == "Ada"
    client.cookies.clear()
    assert _enter(client, t).status_code == 401          # второй раз не действует


def test_ticket_rejects_wrong_and_expired(client, desktop):
    desktop("b" * 40)
    assert _enter(client, "c" * 40).status_code == 401
    assert _enter(client, desktop("d" * 40, age=120)).status_code == 401
    assert _enter(client, desktop("e" * 40), "Bob").status_code == 404
    assert client.get("/api/pilots/me").json() is None


def test_ticket_does_not_leave_account_without_pin(client, desktop):
    """Профиль, созданный по билету, закрыт десктопным PIN, а не пустым кодом."""
    assert _enter(client, desktop("f" * 40)).status_code == 200
    client.cookies.clear()
    assert client.post("/api/pilots/login", json={"callsign": "Ada", "pin": ""}).status_code == 401


def test_ticket_uses_existing_pilot(me, desktop):
    pid = me.get("/api/pilots/me").json()["id"]
    me.cookies.clear()
    assert _enter(me, desktop("g" * 40)).json()["id"] == pid
    with SessionLocal() as db:
        assert db.query(Pilot).count() == 1


def test_ticket_off_without_desktop_data(client, monkeypatch):
    monkeypatch.setattr(settings, "desktop_data_dir", "")
    assert _enter(client, "h" * 40).status_code == 503


def test_path_requires_login_and_merges(me):
    ex = {"best": 90, "last": 90, "attempts": 2, "at": 100}
    me.post("/api/integration/path", json={"progress": {"w:cat": {"examples": {"0": ex}, "known": True, "at": 100}}})
    worse = {"best": 40, "last": 40, "attempts": 1, "at": 200}
    r = me.post("/api/integration/path", json={
        "progress": {"w:cat": {"examples": {"0": worse, "1": ex}, "at": 50}},
        "marks": {"top": {"marks": {"w:cat": "known", "w:dog": "bad"}, "returned": []}}, "full": True}).json()
    item = r["progress"]["w:cat"]
    assert item["known"] is True                          # старая запись не сняла новую отметку
    assert item["examples"]["0"] == {"best": 90, "last": 40, "attempts": 2, "at": 200}
    assert set(item["examples"]) == {"0", "1"}
    assert r["marks"] == {"top": {"marks": {"w:cat": "known"}, "returned": []}}
    r = me.post("/api/integration/path", json={
        "marks": {"top": {"marks": {"w:cat": ""}, "returned": ["w:cat"]}}, "full": True}).json()
    assert r["marks"]["top"] == {"marks": {"w:cat": ""}, "returned": ["w:cat"]}
    me.cookies.clear()
    assert me.get("/api/integration/path").status_code == 401


def _push(client, **langs):
    return client.post("/api/integration/sync", json={"callsign": "ada", "xp": 70, "langs": langs})


def test_sync_round_trip_and_repeat(me):
    en = {"known": ["cat", "newword"], "tr": {"cat": "кошка"},
          "cards": {"dog": {"ef": 2.6, "interval": 6, "reps": 2, "due": "2027-01-05"}},
          "lists": [{"name": "Избранное", "fav": True, "slugs": ["dog"]}, {"name": "Дом", "fav": False, "slugs": []}],
          "done": {"cat": {"stars": 2, "avg": 88}}, "scores": {"go:past_simple": 85}, "phrasal": ["p1"],
          "phrasal_reps": {"p1": 4}, "wf": ["f1"], "wf_reps": {"f1": 2}, "grammar": ["u007"], "xp": 50}
    de = {"known": ["haus"], "cards": {"haus": {"ef": 2.5, "interval": 1, "reps": 1, "due": "2027-01-01"}},
          "grammar": ["articles_definite"], "lists": [{"name": "Reise", "fav": False, "slugs": ["haus"]}], "xp": 12}
    assert _push(me, en=en, de=de).status_code == 200
    one = me.get("/api/integration/sync").json()
    e = one["langs"]["en"]
    assert sorted(e["known"]) == ["cat", "newword"] and e["tr"] == {"cat": "кошка"} and e["cards"] == en["cards"]
    assert {(l["name"], l["fav"], tuple(l["slugs"])) for l in e["lists"]} == {("Избранное", True, ("dog",)), ("Дом", False, ())}
    for k in ("scores", "phrasal", "phrasal_reps", "wf", "wf_reps", "grammar", "xp"):
        assert e[k] == en[k], k
    assert e["done"]["cat"]["stars"] == 2
    d = one["langs"]["de"]
    assert d["known"] == ["haus"] and d["cards"]["haus"]["due"] == "2027-01-01" and d["xp"] == 12
    assert d["grammar"] == ["articles_definite"] and {"name": "Reise", "fav": False, "slugs": ["haus"]} in d["lists"]
    assert one["xp"] == 70
    _push(me, en=en, de=de)
    two = me.get("/api/integration/sync").json()
    assert two == one


def test_sync_never_lowers_and_unmarks_only_explicitly(me):
    _push(me, en={"known": ["cat", "dog"], "scores": {"go:past_simple": 90}, "xp": 40}, de={"known": ["haus"]})
    me.post("/api/integration/sync", json={"callsign": "Ada", "xp": 1, "langs": {
        "en": {"scores": {"go:past_simple": 10}, "unmark": ["cat", "nosuch"]}, "de": {"unmark": ["haus"]}}})
    doc = me.get("/api/integration/sync").json()
    assert doc["xp"] == 70 and doc["langs"]["en"]["scores"] == {"go:past_simple": 90}
    assert doc["langs"]["en"]["known"] == ["dog"] and "cat" in doc["langs"]["en"]["not_known"]
    assert doc["langs"]["de"]["known"] == [] and doc["langs"]["de"]["not_known"] == ["haus"]


def test_verb_marks_exchange(me):
    me.post("/api/english/verbs/mark", json={"lemma": "go", "mark": "unknown"})
    assert me.get("/api/integration/sync").json()["langs"]["en"]["marks"] == {"go": "unknown"}
    _push(me, en={"marks": {"go": "", "be": "known", "do": "junk"}})
    assert me.get("/api/integration/sync").json()["langs"]["en"]["marks"] == {"be": "known"}
    assert me.get("/api/english/verbs/marks").json()["marks"] == {"be": "known"}


def test_module_mark_reaches_sync(me):
    """То, что пилот отметил в модуле обычной ручкой, видно десктопу."""
    assert me.post("/api/english/mark", json={"slug": "owl", "mark": "known"}).status_code == 200
    assert me.get("/api/integration/sync").json()["langs"]["en"]["known"] == ["owl"]


def test_sync_runs_are_idempotent(me):
    run = {"mode": "cargo", "chars": 100, "typed": 100, "errors": 1, "cpm": 210.5, "elapsed": 28.5, "acc": 99,
           "ts": 1766000000.5, "mission": "ru-01"}
    body = {"callsign": "Ada", "runs": [run], "missions": {"ru-01": 3}, "keys": {"a": [5, 1]}}
    assert me.post("/api/integration/sync", json=body).json()["report"]["runs"] == 1
    assert me.post("/api/integration/sync", json=body).json()["report"]["runs"] == 0
    doc = me.get("/api/integration/sync").json()
    assert len(doc["runs"]) == 1 and abs(doc["runs"][0]["ts"] - run["ts"]) < 0.01
    assert doc["missions"] == {"ru-01": 3} and doc["keys"] == {"a": [5, 1]}


def test_sync_refuses_other_pilot_and_language(me):
    assert me.post("/api/integration/sync", json={"callsign": "Bob"}).status_code == 409
    assert me.post("/api/integration/sync", json={"callsign": "Ada", "langs": {"xx": {}}}).status_code == 400
    with SessionLocal() as db:
        assert db.query(CardProgress).count() == 0
