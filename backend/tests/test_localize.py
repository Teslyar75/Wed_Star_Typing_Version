"""Переводы карточек приходят на языке интерфейса — в любом клиенте."""

from __future__ import annotations

import pytest

from app import localize
from app.api_english import VocabWord
from tests.test_integration import SessionLocal, client, me  # noqa: F401  (фикстуры)


@pytest.fixture
def net(monkeypatch):
    """«Гугл» без сети: помечает, с какого языка на какой перевёл."""
    from app import db as appdb

    appdb.init_db()
    with appdb.SessionLocal() as db:  # кэш переводов — в основной базе
        db.query(localize.TranslationCache).delete()
        db.commit()
    calls = []

    def google(text, sl, tl):
        calls.append((sl, tl, text))
        return "\n".join(f"{tl}<{sl}:{line}" for line in text.split("\n"))

    monkeypatch.setattr(localize, "_google", google)
    monkeypatch.setattr(localize, "_quiet_until", 0.0)
    monkeypatch.setattr(localize, "_fails", 0)
    localize._outputs.clear()
    monkeypatch.delenv("TRANSLATE_OFFLINE", raising=False)
    return calls


def test_word_and_sentences_follow_the_interface_language(me, net):  # noqa: F811
    data = {"items": [{"slug": "zork", "word": "zork", "translation": "зорк", "my_tr": "",
                       "sentences": [{"en": "A zork.", "ru": "Это зорк."}]},
                      {"slug": "own", "word": "own", "translation": "мой перевод", "my_tr": "мой перевод"}]}
    assert localize.localize(data, "en", "uk")
    w, own = data["items"]
    assert w["translation"] == "uk<ru:зорк"
    assert w["sentences"][0] == {"en": "A zork.", "ru": "uk<ru:Это зорк."}
    assert own["translation"] == "мой перевод"  # свой перевод пилота не трогаем
    assert len(net) == 1  # всё одним запросом
    again = {"word": "zork", "slug": "zork", "translation": "зорк"}
    localize.localize(again, "en", "uk")
    assert again["translation"] == "uk<ru:зорк" and len(net) == 1  # дальше — из кэша


def test_english_gloss_is_not_shown_to_other_pilots(me, net):  # noqa: F811
    data = {"slug": "hausq", "word": "Hausq", "translation": "houseq", "ru": ""}
    localize.localize(data, "de", "ru")
    assert data["translation"] == "ru<en:houseq"
    empty = {"slug": "leerq", "word": "Leerq", "translation": ""}
    localize.localize(empty, "de", "fr")
    assert empty["translation"] == "fr<de:Leerq"  # перевода в словаре нет — переводим само слово


def test_language_of_the_interface_being_studied_changes_nothing(me, net):  # noqa: F811
    data = {"en": "A cat.", "ru": "Кот."}
    assert not localize.localize(data, "en", "en") and data["ru"] == "Кот." and not net


def test_no_network_keeps_the_dictionary_translation(me, net, monkeypatch):  # noqa: F811
    def down(*_a):
        raise OSError("offline")

    monkeypatch.setattr(localize, "_google", down)
    data = {"en": "X.", "ru": "Нет сети."}
    localize.localize(data, "en", "it")
    assert data["ru"] == "Нет сети." and localize.offline()


def test_lines_out_of_step_are_translated_one_by_one(monkeypatch):
    monkeypatch.setattr(localize, "_google", lambda text, sl, tl: "всё в кучу" if "\n" in text else text.upper())
    assert localize.translate_lines(["a", "b"], "en", "ru") == ["A", "B"]


def test_client_names_the_language_by_header_or_cookie(me, net):  # noqa: F811
    with SessionLocal() as db:
        db.query(VocabWord).filter_by(slug="cat").one().translation = "кошка"
        db.commit()
    url = "/api/english/set/top-1000"

    def tr(**kw):
        return next(w["translation"] for w in me.get(url, **kw).json()["items"] if w["slug"] == "cat")

    assert tr() == "кошка"
    assert tr(headers={"X-UI-Lang": "uk"}) == "uk<ru:кошка"
    me.cookies.set("st_ui_lang", "es")
    assert tr() == "es<ru:кошка"
    me.cookies.set("st_ui_lang", "ru")
    assert tr() == "кошка"
    me.cookies.delete("st_ui_lang")


def test_big_set_is_translated_lazily(me, net):  # noqa: F811
    data = {"items": [{"slug": f"w{i}", "word": f"w{i}", "translation": f"слово {i}",
                       "sentences": [{"en": f"E {i}.", "ru": f"Пример {i}."}]} for i in range(200)]}
    localize.localize(data, "en", "uk")
    sent = "\n".join(t for *_l, t in net).split("\n")
    assert len(sent) == localize.PAGE and not any("Пример" in x for x in sent)
    last = data["items"][-1]
    assert last["translation"] == "слово 199"
    # строка показалась на экране — клиент просит её; уже переведённую сервер не трогает
    first = data["items"][0]["translation"]
    r = me.post("/api/localize", json={"study": "en", "dst": "uk", "texts": ["слово 199", first]})
    assert r.json()["tr"] == {"слово 199": "uk<ru:слово 199", first: first}
    assert me.post("/api/localize", json={"study": "en", "dst": "uk", "texts": ["x"] * 61}).status_code == 422


def test_lazy_translation_needs_a_pilot():
    from app.main import app
    from fastapi.testclient import TestClient

    r = TestClient(app).post("/api/localize", json={"study": "en", "dst": "uk", "texts": ["кот"]})
    assert r.status_code in (401, 403)


def test_task_words_follow_the_language_of_the_task(me, net):  # noqa: F811
    """Интерфейс английский, задание немецкое: русский перевод всё равно переводим."""
    import json

    body = json.dumps({"tasks": [{"lang": "de", "exercises": [{"translation": "зорк"}]},
                                 {"lang": "en", "exercises": [{"translation": "зорк"}]}]}).encode()
    de, en = json.loads(localize.localize_body(body, "en", "en", tasks=True))["tasks"]
    assert de["exercises"][0]["translation"] == "en<ru:зорк"
    assert en["exercises"][0]["translation"] == "зорк"
