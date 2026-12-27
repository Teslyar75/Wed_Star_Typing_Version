"""«Свой текст» → «Из карточек слов»: предложения с изучаемыми словами."""

from __future__ import annotations

from tests.test_word_sort import _mark, clock, words  # noqa: F401  (фикстуры)
from tests.test_integration import SessionLocal, client, me  # noqa: F401
from tests.test_language_lists import needs_desktop
from app.api_english import VocabWord
from app.api_typing_cards import _groups, _rows, clean


def test_sentences_of_studied_words(words, clock):  # noqa: F811
    url = "/api/typing-cards/en"
    assert words.get(url).json()["items"] == []
    with SessionLocal() as db:
        for slug in ("cat", "dog"):
            w = db.query(VocabWord).filter_by(slug=slug).one()
            w.meta = '{"sentences": [{"en": "The %s  is here", "ru": "Вот"}, {"en": "My %s!", "ru": "Мой"}]}' % (slug, slug)
        db.commit()
    _mark(words, "dog", "unknown")
    _mark(words, "cat", "unknown")
    j = words.get(url, params={"source": "study"}).json()
    assert {(i["word"], i["en"], i["ru"]) for i in j["items"]} == {
        ("cat", "The cat is here.", "Вот"), ("dog", "The dog is here.", "Вот")}
    assert {s["id"]: s["count"] for s in j["sources"]}["unknown"] == 2
    j = words.get(url, params={"source": "unknown", "per_word": 2, "limit": 1, "offset": 1}).json()
    assert j["total"] == 4 and [i["en"] for i in j["items"]] == ["My cat!"]
    _mark(words, "dog", "known")
    assert words.get(url, params={"source": "known"}).json()["total"] == 1
    assert words.get("/api/typing-cards/xx").status_code == 404


def test_sentences_of_the_current_lesson(me):  # noqa: F811
    url = "/api/typing-cards/en"

    def ask(n, **kw):
        return me.get(url, params={"source": "lesson", "level": "A1", "n": n, "limit": 100, **kw}).json()

    first, second = ask(1), ask(2)
    assert (first["source"], first["lesson"]["level"], first["lesson"]["index"]) == ("lesson", "A1", 1)
    assert second["lesson"]["index"] == 2
    for page, n in ((first, 1), (second, 2)):
        labels = {it["label"] for b in me.get(f"/api/languages/en/path/A1/{n}").json()["blocks"] for it in b["items"]}
        assert page["items"] and {i["word"] for i in page["items"]} <= labels
    assert {i["en"] for i in first["items"]} != {i["en"] for i in second["items"]}
    fresh = me.get(url, params={"source": "lesson"}).json()          # в «Путь» ещё не заходили
    assert (fresh["lesson"]["level"], fresh["lesson"]["index"]) == ("A1", 1)


@needs_desktop
def test_foreign_language_uses_its_own_words(me, clock):  # noqa: F811
    j = me.get("/api/typing-cards/de").json()
    assert j["lang"] == "de" and [s["id"] for s in j["sources"]][:2] == ["study", "unknown"]


def test_groups_match_the_desktop():
    marks = {"a": "unknown", "k": "known"}
    cards = {"b": (3, "2026-01-02"), "c": (0, "2026-01-01"), "done": (30, ""), "k": (1, "")}
    g = _groups(marks, cards, {"k": "away"}, [("7", "Мой", ["z"])])
    assert g["review"] == ["c", "b"] and g["study"] == ["a", "c", "b", "k"]
    assert g["warehouse"] == ["done"] and g["list:7"] == ["z"]


def test_rows_are_unique_and_end_with_a_stop():
    assert clean("Он  ушёл") == "Он ушёл." and clean("«Да!»") == "«Да!»"
    w = {"slug": "a", "word": "a", "sents": [("One", "1"), ("One.", "1")]}
    assert [r["en"] for r in _rows([w], 5)] == ["One."]
