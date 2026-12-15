"""Цитата дня: бесплатные источники, кэш и запасной путь."""

from __future__ import annotations

import os

os.environ["DATABASE_URL"] = "sqlite:///./test_quotes_api.db"

from fastapi.testclient import TestClient

from app import api_quotes
from app.main import app

client = TestClient(app)

WIKI_HTML = """
{| class="cquote"
| valign="top" style="padding:4px 10px;" | You [[must]] [[remember]] that an [[oak]] [[tree]] is not a [[crime]] against the acorn.
|-
|colspan="3" |<p><cite>—[[David Zindell]]</cite></p>
|}
"""


def setup_function() -> None:
    api_quotes._cache.clear()


def test_daily_from_wikiquote_and_cached(monkeypatch) -> None:
    calls: list[str] = []

    def fake(url: str) -> object:
        calls.append(url)
        return {"expandtemplates": {"wikitext": WIKI_HTML}}

    monkeypatch.setattr(api_quotes, "_get_json", fake)
    first = client.get("/api/quotes/daily?lang=en").json()
    assert first["source"] == "wikiquote"
    assert "oak" in first["text"]
    assert "[[must]]" not in first["text"]
    assert first["author"] == "David Zindell"
    assert first["lang"] == "en"
    assert calls and "wikiquote.org" in calls[0]
    second = client.get("/api/quotes/daily?lang=en").json()
    assert second == first
    assert len(calls) == 1  #: кэш на день


def test_fallback_to_zenquotes(monkeypatch) -> None:
    from fastapi import HTTPException

    def fake(url: str) -> object:
        if "wikiquote" in url:
            raise HTTPException(503, "quote source unreachable")
        return [{"q": "High thoughts must have high language.", "a": "Aristophanes", "date": "2026-11-29"}]

    monkeypatch.setattr(api_quotes, "_get_json", fake)
    row = client.get("/api/quotes/daily?lang=de").json()
    assert row["source"] == "zenquotes"
    assert row["lang"] == "en"
    assert row["requested_lang"] == "de"
    assert row["note"]
    assert row["source_url"] == "https://zenquotes.io/"


def test_unknown_language_falls_back_to_en(monkeypatch) -> None:
    monkeypatch.setattr(
        api_quotes,
        "_get_json",
        lambda url: {"expandtemplates": {"wikitext": WIKI_HTML}},
    )
    row = client.get("/api/quotes/daily?lang=zz").json()
    assert row["requested_lang"] == "en"
    assert row["lang"] == "en"


def test_translate_quote(monkeypatch) -> None:
    monkeypatch.setattr(api_quotes, "cache_get", lambda db, text, src, dst: None)
    monkeypatch.setattr(api_quotes, "cache_put", lambda db, text, src, dst, tr: None)
    monkeypatch.setattr(
        api_quotes,
        "uplink_translate",
        lambda text, src, dst: "Das Leben beginnt heute.",
    )
    row = client.get(
        "/api/quotes/translate",
        params={"text": "Life begins today.", "src": "en", "dst": "de"},
    ).json()
    assert row["tr"] == "Das Leben beginnt heute."
    assert row["approximate"] is False


def test_translate_quote_marks_stub_as_approximate(monkeypatch) -> None:
    monkeypatch.setattr(api_quotes, "cache_get", lambda db, text, src, dst: None)
    monkeypatch.setattr(api_quotes, "cache_put", lambda db, text, src, dst, tr: None)
    monkeypatch.setattr(
        api_quotes,
        "uplink_translate",
        lambda text, src, dst: f"[{dst}] {text}",
    )
    row = client.get(
        "/api/quotes/translate",
        params={"text": "Life begins today for an approximate test.", "src": "en", "dst": "ru"},
    ).json()
    assert row["tr"] == "[ru] Life begins today for an approximate test."
    assert row["approximate"] is True


def test_parse_qotd_skips_file_link() -> None:
    wikitext = "[[File:cover.jpg|292px]]\n" + WIKI_HTML
    text, author = api_quotes.parse_qotd(wikitext)
    assert "oak" in text
    assert "cover" not in text
    assert author == "David Zindell"


def test_parse_german_table() -> None:
    wikitext = '''{| style="border-collapse: collapse"
|-
| style="vertical-align: bottom;" | [[Bild:Cquote2 black.svg|12px|„]]
| style="padding: .5em 1em; text-align: center;" | <span style="font-size:150%">D</span>as [[Leben]] ist ein grundloses und ein uferloses [[Meer]]; ja, es hat wohl auch ein Ufer.
| style="vertical-align: top;" | [[Bild:Cquote1 black.svg|12px|“]]
| rowspan="2" | <div>[[Bild:Ricarda Huch, 1914.jpg|100px|Ricarda Huch]]</div>
|-
| colspan="3" style="text-align: right;" | [[Ricarda Huch]],<br />Erinnerungen, Cotta 1914, S. 5
|}'''
    text, author = api_quotes.parse_qotd(wikitext)
    assert "grundloses" in text
    assert "100px" not in text
    assert author == "Ricarda Huch"


def test_parse_french_blockquote() -> None:
    wikitext = '''<div class="boite-coloree"><div class="titre">[[Modèle:Citation du jour/Switch|Citation au hasard]]</div>
[[Fichier:Louise Michel.jpg|frameless|right|140px]]<br><blockquote><p>« Si l’[[égalité]] entre les deux [[sexe]]s était reconnue, ce serait une fameuse brèche dans la [[bêtise]] humaine. »</p></blockquote>
<p style="margin:...">—&nbsp;[[Louise Michel]]</p></div>'''
    text, author = api_quotes.parse_qotd(wikitext)
    assert "égalité" in text
    assert "frameless" not in text
    assert author == "Louise Michel"


def test_parse_russian_float_right_author() -> None:
    wikitext = (
        '{| style="background:none"\n'
        '| <div class="tleft">[[Файл:Aquote1.png|30px|«|link=]]</div>\n'
        '| <span style="font-style:italic"><cite>Мы — работники КОМКОНа-2. '
        'Нам разрешается слыть невеждами, мистиками, суеверными дураками.</cite></span>'
        '<div style="clear:both;"></div>'
        '<div style="float:right">Рудольф Сикорский («[[Волны гасят ветер]]»)</div>\n'
        '|}'
    )
    text, author = api_quotes.parse_qotd(wikitext)
    assert "КОМКОНа-2" in text
    assert "Рудольф" not in text
    assert "Рудольф Сикорский" in author


def test_parse_italian_spans_with_newline_in_style() -> None:
    wikitext = (
        '<div class="main-page-qotd">\n'
        '<div class="nomobile"><span style="float:left; font-size:60px;">“</span> '
        "[[File:logo.svg|20px]] [[Wikiquote:Archivio|Citazione del giorno]]</div>\n"
        '<div><span style="line-height:10px; font-size:26px; font-family:Times, Times New Roman, serif, Georgia; color:\n'
        '#ccf;">“</span><span style="line-height:20px; color:black;">'
        "L'uomo ragionevole adatta se stesso al mondo, quello irragionevole insiste nel cercare di adattare il mondo a se stesso. "
        'Così il progresso dipende dagli uomini irragionevoli.</span>'
        '<span style="font-size:26px;">„</span> [[George Bernard Shaw]] __EXPECTED_UNCONNECTED_PAGE__</div></div>'
    )
    text, author = api_quotes.parse_qotd(wikitext)
    assert "uomo ragionevole" in text
    assert "<span" not in text
    assert "George Bernard Shaw" not in text
    assert "__EXPECTED" not in text
    assert author == "George Bernard Shaw"
