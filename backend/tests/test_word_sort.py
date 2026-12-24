"""Разделы «Основной список / Знаю / Не знаю» одинаковы для всех клиентов."""

from __future__ import annotations

import pytest

from app import word_sort
from tests.test_integration import SessionLocal, client, me  # noqa: F401  (фикстуры)
from app.api_english import CardProgress, VocabWord


@pytest.fixture
def clock(monkeypatch):
    t = {"v": 1000}

    def tick():
        t["v"] += 1
        return t["v"]

    monkeypatch.setattr(word_sort, "now_ms", tick)


@pytest.fixture
def words(me, monkeypatch):  # noqa: F811
    from app import api_english as en

    monkeypatch.setattr(en, "_ensure_seeded_for", lambda *a, **k: None)
    with SessionLocal() as db:
        for i, w in enumerate(("cat", "dog", "owl"), 1):
            db.query(VocabWord).filter_by(slug=w).one().rank = i
        db.commit()
    return me


def _list(c, mark, sort="freq"):
    j = c.get("/api/english/set/top-1000", params={"mark": mark, "sort": sort}).json()
    return [w["word"] for w in j["items"]], j["marks"]


def _mark(c, slug, mark):
    assert c.post("/api/english/mark", json={"slug": slug, "mark": mark}).status_code == 200


def test_returned_word_goes_to_the_end(words, clock):
    _mark(words, "cat", "unknown")
    _mark(words, "dog", "known")
    assert _list(words, "main") == (["owl"], {"main": 1, "known": 1, "unknown": 1})
    assert _list(words, "unknown")[0] == ["cat"] and _list(words, "known")[0] == ["dog"]
    _mark(words, "dog", "")
    _mark(words, "cat", "")
    for sort in ("freq", "random", "alpha"):
        assert _list(words, "main", sort)[0] == ["owl", "dog", "cat"]


def test_scanner_checkbox_and_sections_agree(words, clock):
    with SessionLocal() as db:
        wid = db.query(VocabWord).filter_by(slug="cat").one().id
    _mark(words, "cat", "unknown")
    words.post("/api/english/known", json={"word_id": wid, "known": True})
    assert _list(words, "known")[0] == ["cat"] and _list(words, "unknown")[0] == []
    words.post("/api/english/known", json={"word_id": wid, "known": False})
    assert _list(words, "main")[0] == ["dog", "owl", "cat"]


def test_foreign_words_have_the_same_sections(me, clock):  # noqa: F811
    from app import api_language_learning as ll

    try:
        slugs = ll._vocab("de").get_slugs_by_cefr("A1")[:3]
    except Exception:  # noqa: BLE001
        pytest.skip("нет словаря")
    if len(slugs) < 3:
        pytest.skip("нет словаря")
    url = "/api/languages/de/cefr/A1"
    first = [w["slug"] for w in me.get(url, params={"mark": "main"}).json()["words"]][0]
    assert me.post("/api/languages/de/mark", json={"slug": first, "mark": "unknown"}).status_code == 200
    j = me.get(url, params={"mark": "unknown"}).json()
    assert [w["slug"] for w in j["words"]] == [first] and j["marks"]["unknown"] == 1
    me.post("/api/languages/de/mark", json={"slug": first, "mark": ""})
    j = me.get(url, params={"mark": "main", "page_size": 120}).json()
    last = me.get(url, params={"mark": "main", "page_size": 120, "page": j["pages"] - 1}).json()["words"][-1]
    assert last["slug"] == first
    de = me.get("/api/integration/sync").json()["langs"]["de"]
    assert list(de["back"]) == [first] and de["unsure"] == []


def test_desktop_sections_reach_server(me, clock):  # noqa: F811
    def push(**en):
        assert me.post("/api/integration/sync", json={"callsign": "Ada", "langs": {"en": en}}).status_code == 200
        return me.get("/api/integration/sync").json()["langs"]["en"]

    out = push(unsure=["cat"], back={"dog": 5000})
    assert out["unsure"] == ["cat"] and out["back"] == {"dog": 5000}
    assert push(back={"dog": 10})["back"] == {"dog": 5000}
    out = push(known=["cat"])
    assert out["known"] == ["cat"] and out["unsure"] == []
    out = push(unmark=["cat"], unsure=["dog"], back={"cat": 9000})
    assert out["unsure"] == ["dog"] and out["back"] == {"cat": 9000} and out["known"] == []


def test_module_sees_sections_of_other_clients(me, clock):  # noqa: F811
    with SessionLocal() as db:
        ids = {w.slug: f"w:{w.id}" for w in db.query(VocabWord).all()}
    cat, dog = ids["cat"], ids["dog"]
    me.post("/api/integration/path", json={"marks": {"freq:top-1000": {"marks": {cat: "known"}, "returned": []}}})
    _mark(me, "cat", "unknown")                      # потом переложили в вебе
    _mark(me, "dog", "known")
    _mark(me, "dog", "")
    m = me.get("/api/integration/path").json()["marks"]
    assert m["freq:top-1000"]["marks"] == {cat: "unknown"}
    assert m["*"] == {"marks": {cat: "unknown", dog: ""}, "returned": [dog]}
    r = me.post("/api/integration/path", json={"marks": {"*": {"marks": {cat: "known"}}}, "full": True}).json()
    assert r["marks"]["*"]["marks"][cat] == "unknown"  # общий раздел меняют только отметкой слова


def test_module_offline_mark_is_taken_once(me, clock):  # noqa: F811
    with SessionLocal() as db:
        w = db.query(VocabWord).filter_by(slug="owl").one()
        db.add(CardProgress(pilot_id=me.get("/api/pilots/me").json()["id"], word_id=w.id))
        db.commit()
        key = f"w:{w.id}"
    r = me.post("/api/integration/path", json={
        "marks": {"freq:top-1000": {"marks": {key: "unknown"}, "returned": []}}, "full": True}).json()
    assert r["marks"]["*"]["marks"] == {key: "unknown"}


def test_scanner_buttons_are_saved(me):  # noqa: F811
    """Кнопки сканера: «мой перевод» и «в проверку» (раньше веб звал несуществующие адреса)."""
    with SessionLocal() as db:
        wid = db.query(VocabWord).filter_by(slug="cat").one().id
    assert me.post("/api/english/word/my-tr", json={"word_id": wid, "my_tr": " котик "}).json()["my_tr"] == "котик"
    assert me.post("/api/english/word/to-review", json={"word_id": wid}).status_code == 200
    assert me.get("/api/integration/sync").json()["langs"]["en"]["tr"] == {"cat": "котик"}
    assert me.post("/api/english/word/to-review", json={"word_id": 999999}).status_code == 404
