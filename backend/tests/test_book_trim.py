"""«Убрать лишнее»: общий с десктопом алгоритм, ИИ пилота, новая запись на полке."""
import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import api_orion, api_trim, book_trim
from app.db import init_db
from app.main import app

init_db()
DATA = json.loads((Path(__file__).parent / "data_book_trim.json").read_text(encoding="utf-8"))
BOOK = DATA["cases"][0]["text"]


def _pilot() -> TestClient:
    c = TestClient(app)
    r = c.post("/api/pilots/register", json={"callsign": f"Tr-{uuid.uuid4().hex[:8]}", "pin": "4242"})
    assert r.status_code == 200
    c.cookies.set("st_token", r.cookies["st_token"])
    return c


def test_same_answers_as_the_desktop() -> None:
    for c in DATA["cases"]:
        assert book_trim.plan(c["text"]) == c["plan"]


def test_plan_without_ai_and_cut_text() -> None:
    c = _pilot()
    p = c.post("/api/texts/trim-plan", json={"text": BOOK, "ai": False}).json()
    assert p["by"] == "rules" and p["items"] == DATA["cases"][0]["plan"]["items"]
    ranges = [r for x in p["items"] for r in x["ranges"]]
    assert c.post("/api/texts/trim", json={"text": BOOK, "ranges": ranges}).json()["text"] == DATA["cases"][0]["cut"]
    assert TestClient(app).post("/api/texts/trim-plan", json={"text": BOOK}).status_code == 401
    assert c.post("/api/texts/trim", json={"text": BOOK, "ranges": []}).status_code == 422


def test_ai_of_the_pilot_answers_and_silence_is_explained(monkeypatch) -> None:
    c, asked = _pilot(), []

    def answer(_db, _pilot, prompt, key, _spare, _byo):
        asked.append((key, "10 [2] Глава 1" in prompt))
        return DATA["ai"][0]["reply"], "Кит"

    monkeypatch.setattr(api_trim, "one_shot", answer)
    p = c.post("/api/texts/trim-plan", json={"text": BOOK}, headers={"X-Orion-Key": "k"}).json()
    assert (p["by"], p["agent"], p["reason"]) == ("ai", "Кит", "") and p["items"] == DATA["ai"][0]["items"]
    assert asked == [("k", True)]

    def silent(*_a):
        raise api_orion.ProviderError("http_429")

    monkeypatch.setattr(api_trim, "one_shot", silent)
    p = c.post("/api/texts/trim-plan", json={"text": BOOK}).json()
    assert (p["by"], p["reason"]) == ("rules", "http_429") and p["items"]


def test_one_shot_goes_to_the_spare_agent(monkeypatch) -> None:
    c = _pilot()
    for name in ("Первый", "Второй"):
        r = c.post("/api/orion/agents", json={"name": name, "kind": "openai_compat", "base_url": "https://x.example/v1", "model": "m"})
        assert r.status_code == 200, r.text
    ids = {a["name"]: a["agent_id"] for a in c.get("/api/orion/agents").json()["items"] if a["name"] in ("Первый", "Второй")}
    c.post(f"/api/orion/agents/{ids['Первый']}/activate")

    def provider(_p, _url, _m, key, *_a, **_k):
        if key != "good":
            raise api_orion.ProviderError("http_401")
        return "[]"

    monkeypatch.setattr(api_orion, "call_provider", provider)
    p = c.post("/api/texts/trim-plan", json={"text": BOOK}, headers={
        "X-Orion-Key": "bad", "X-Orion-Spare-Keys": json.dumps({ids["Второй"]: "good"})}).json()
    assert p["by"] == "ai" and [x["kind"] for x in p["items"]] == ["pages"], p
    assert "Глава 1" not in c.get("/api/orion/messages").text


def test_trimmed_book_is_a_new_one_with_the_same_place() -> None:
    a, b = _pilot(), _pilot()
    tid = a.post("/api/texts", json={"title": "Дорога · Петров", "lang": "ru", "content": BOOK}).json()["id"]
    p = a.post("/api/texts/trim-plan", json={"text_id": tid, "ai": False}).json()
    ranges = [r for x in p["items"] for r in x["ranges"]]
    segs = a.get(f"/api/texts/{tid}/segments?limit=500").json()
    place = next(s["idx"] for s in segs if s["original"].startswith("Третья"))
    a.put(f"/api/library/{tid}/position", json={"sentence_id": place, "mode": "book"})
    assert b.post("/api/texts/trim", json={"text_id": tid, "ranges": ranges}).status_code == 404
    new = a.post("/api/texts/trim", json={"text_id": tid, "ranges": ranges, "title": "Дорога — только текст"}).json()
    body = a.get(f"/api/texts/{new['text_id']}/content").json()["body"]
    assert "Критик" not in body and "Девятая" in body
    assert "Критик" in a.get(f"/api/texts/{tid}/content").json()["body"]
    shelf = {x["text_id"]: x for x in a.get("/api/library").json()}
    assert set(shelf) == {tid, new["text_id"]}
    now = a.get(f"/api/texts/{new['text_id']}/segments?offset={shelf[new['text_id']]['sentence_id']}&limit=1").json()
    assert now[0]["original"].startswith("Третья")
    assert a.post("/api/texts/trim", json={"text_id": tid, "ranges": [[0, 9999]]}).status_code == 400


@pytest.mark.parametrize("reply", [x["reply"] for x in DATA["ai"]])
def test_ai_answers_are_read_like_on_the_desktop(reply) -> None:
    want = next(x for x in DATA["ai"] if x["reply"] == reply)
    got = book_trim.plan(BOOK, lambda _q: reply)
    assert (got["by"], got["items"]) == (want["by"], want["items"])
