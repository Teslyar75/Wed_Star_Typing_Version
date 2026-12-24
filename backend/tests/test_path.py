"""«Уроки»: путь A1–C2 — состав, статусы, общий прогресс с модулем и десктопом."""

from __future__ import annotations

import json

import pytest

from app import lesson_path as lp
from app.config import settings
from tests.test_integration import client, me  # noqa: F401 — общие фикстуры

API = "/api/languages/en/path"


def _words(n: int, topic: str = "", start: int = 0) -> list[dict]:
    return [lp.word_item("en", {"word": f"w{i}", "slug": f"w{i}", "topic": topic, "freq_rank": i + 1,
                                "sentences": [{"en": f"A w{i}.", "ru": ""}]}) for i in range(start, start + n)]


def test_split_like_the_mobile_module():
    words = _words(70, "Дом и вещи") + _words(33, "Еда", 100) + _words(5, "Погода", 200) + _words(40, "Глаголы", 300)
    got = [(lp.lesson_title(x), len(x["words"])) for x in lp.split_lessons("A1", words)]
    assert got == [("Дом и вещи · часть 1", 30), ("Дом и вещи · часть 2", 30), ("Дом и вещи · часть 3", 10),
                   ("Еда", 33), ("Разные темы", 5), ("Лексика: глаголы · часть 1", 30),
                   ("Лексика: глаголы · часть 2", 10)]
    plain = lp.split_lessons("A1", _words(330))
    assert [lp.lesson_title(x) for x in plain][::10] == ["О себе", "О себе · 2"]
    assert all(len(x["words"]) == 30 for x in plain)


def test_statuses():
    w = _words(1)[0]
    day = 86_400_000
    assert lp.item_status(w, None)["status"] == "not_started"
    assert lp.item_status(w, None, known=True) == {"status": "in_progress", "pct": 50, "done": 0, "total": 1}
    assert lp.item_status(w, lp.record_word(None, 79))["status"] == "needs_review"
    assert lp.item_status(w, lp.record_word(None, 80))["status"] == "mastered"
    rec = lp.record_example(lp.record_example(None, 0, 90, 1), 0, 40, 2)
    assert lp.example_status(rec, 0, 3)["status"] == "mastered"
    assert lp.example_status(rec, 0, 8 * day)["status"] == "needs_review"
    verb = lp.verb_item({"lemma": "go", "v2": "went", "v3": "gone"})
    assert verb["irregular"] and not lp.verb_item({"lemma": "stop", "v2": "stopped", "v3": "stopped"})["irregular"]
    info = lp.item_status(verb, lp.set_manual(None, 0, "known"))
    assert (info["status"], info["done"], info["total"]) == ("in_progress", 1, 12)
    assert lp.item_status(verb, lp.set_known(None, True))["status"] == "mastered"


def test_merge_keeps_the_best():
    a, b = lp.record_example(None, 0, 95, 1), lp.record_example(None, 0, 50, 2)
    m = lp.merge_item(a, b)
    assert (m["examples"]["0"]["best"], m["examples"]["0"]["last"]) == (95, 50)
    assert lp.merge_item(m, a) == m


def test_path_level_and_lesson(client):  # noqa: F811
    d = client.get(API, params={"level": "A1"}).json()
    assert d["levels"] == list(lp.LEVELS) and d["unlocked"] and d["next"] == 0
    first = d["lessons"][0]
    assert first["topic"]["ru"] and dict(first["counts"])["words"] == dict(first["counts"])["frequency"]
    one = client.get(f"{API}/A1/1").json()
    assert one["total"] == len(d["lessons"]) and [b["kind"] for b in one["blocks"]][:2] == ["words", "frequency"]
    for b in one["blocks"]:
        card = client.get(f"{API}/A1/1/card", params={"key": b["items"][0]["key"]})
        assert card.status_code == 200, b["kind"]
        assert card.json()["steps"], b["kind"]
    assert client.get(f"{API}/A1/999").status_code == 404
    assert client.get(f"{API}/Z9/1").status_code == 404
    assert client.get(API, params={"level": "C2"}).json()["unlocked"] is False
    assert client.get(f"{API}/C2/1").status_code == 403


def test_result_is_shared_with_the_module(me):  # noqa: F811
    one = me.get(f"{API}/A1/1").json()
    word = one["blocks"][0]["items"][0]
    url = f"{API}/A1/1/result"
    assert me.post(url, json={"key": word["key"], "score": 91}).json()["info"]["status"] == "mastered"
    assert me.post(url, json={"key": word["key"]}).status_code == 422
    assert me.post(url, json={"key": "w:нет", "score": 90}).status_code == 404
    again = me.get(f"{API}/A1/1").json()
    assert again["blocks"][0]["items"][0]["info"]["status"] == "mastered"
    saved = me.get("/api/integration/path").json()
    assert [v["wordBest"] for v in saved["progress"].values()] == [91]
    verb = next(b for b in one["blocks"] if b["kind"] == "verbs")["items"][0]
    got = me.post(url, json={"key": verb["key"], "step": 0, "score": 85}).json()
    assert got["steps"][0]["info"]["status"] == "mastered" and got["info"]["done"] == 1
    assert me.post(url, json={"key": verb["key"], "mark": "known"}).json()["info"]["status"] == "in_progress"
    assert me.get("/api/english/verbs/marks").json()["marks"][verb["key"][2:]] == "known"


def test_guest_reads_but_does_not_save(client):  # noqa: F811
    key = client.get(f"{API}/A1/1").json()["blocks"][0]["items"][0]["key"]
    assert client.post(f"{API}/A1/1/result", json={"key": key, "score": 90}).status_code == 401


def test_desktop_exchange(me):  # noqa: F811
    rec = lp.record_word(None, 88, 5)
    r = me.post("/api/integration/sync", json={"callsign": "Ada", "path": {"w:cat": rec, "p:x": rec}})
    assert r.status_code == 200, r.text
    assert set(me.get("/api/integration/sync").json()["path"]) == {"w:cat", "p:x"}
    keys = set(me.get("/api/integration/path").json()["progress"])
    assert "p:x" in keys and "w:cat" not in keys, "английское слово в базе лежит под номером"


@pytest.mark.skipif(not settings.stamina_available(), reason="нужен каталог десктопа")
def test_other_languages(client):  # noqa: F811
    d = client.get("/api/languages/de/path", params={"level": "A1"}).json()
    assert d["levels"] == ["A1", "A2", "B1", "B2", "C1", "C2"] and d["lessons"][0]["id"].startswith("de:A1-L1")
    one = client.get("/api/languages/de/path/A1/1").json()
    kinds = [b["kind"] for b in one["blocks"]]
    assert kinds == ["words", "frequency", "grammar"]
    for b in one["blocks"]:
        assert client.get("/api/languages/de/path/A1/1/card", params={"key": b["items"][0]["key"]}).json()["steps"]


@pytest.mark.skipif(not settings.stamina_available(), reason="нужен каталог десктопа")
def test_desktop_has_the_same_file():
    from pathlib import Path

    theirs = Path(settings.repo_root()) / "stamina" / "languages" / "lesson_path.py"
    if not theirs.exists():
        pytest.skip("десктоп без «Пути»")
    assert theirs.read_bytes().replace(b"\r\n", b"\n") == Path(lp.__file__).read_bytes().replace(b"\r\n", b"\n")
    assert json.dumps(lp.LEVELS)
