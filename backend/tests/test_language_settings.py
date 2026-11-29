"""Language choice: lists from the desktop catalog, dictionary, saved profile."""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

DESKTOP = Path(r"D:\tmp\st-terra")
if DESKTOP.is_dir():
    os.environ["STAMINA_REPO_ROOT"] = str(DESKTOP)
os.environ["DATABASE_URL"] = "sqlite:///./test_language_settings.db"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register() -> dict:
    cs = f"Lang-{uuid.uuid4().hex[:8]}"
    res = client.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_language_lists_come_from_desktop_catalog() -> None:
    learn = client.get("/api/languages").json()["languages"]
    codes = {row["code"] for row in learn}
    assert {"en", "de", "es", "fr", "it"} <= codes
    assert all(row["native_name"] and row["flag"] for row in learn)

    ui = client.get("/api/ui-languages").json()["languages"]
    ui_codes = {row["code"] for row in ui}
    assert {"ru", "uk", "en", "de", "es", "fr", "it"} <= ui_codes
    assert all(row["flag"] for row in ui)


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_interface_dictionary_has_desktop_and_mobile_phrases() -> None:
    data = client.get("/api/i18n/uk").json()
    assert data["code"] == "uk"
    # Фраза из stamina/i18n и фраза мобильного слоя.
    assert data["strings"]["Язык интерфейса"] == "Мова інтерфейсу"
    assert data["strings"]["Какой язык будете учить?"] == "Яку мову ви хочете вивчати?"
    assert client.get("/api/i18n/xx").status_code == 404


def test_default_interface_language_is_ukrainian() -> None:
    pilot = _register()
    assert pilot["interface_language"] == "uk"
    assert pilot["learning_language"] == ""


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_all_interface_languages_translate_mobile_phrases() -> None:
    """Слой мобильных фраз живёт на сервере и полон для каждого языка интерфейса."""
    overlay = Path(__file__).resolve().parents[1] / "app" / "data" / "mobile_i18n"
    tables = {
        path.stem: json.loads(path.read_text(encoding="utf-8"))
        for path in overlay.glob("*.json")
    }
    codes = {"ru", "uk", "en", "de", "es", "fr", "it"}
    assert codes <= set(tables)
    source_keys = set(tables["ru"])
    assert len(source_keys) > 300  # это все подписи экранов, а не горсточка флаголов
    for code in codes:
        assert set(tables[code]) == source_keys, f"неполный слой: {code}"
        assert all(isinstance(value, str) and value.strip() for value in tables[code].values())
        if code != "ru":
            assert tables[code]["Продолжить"] != "Продолжить", f"не переведено: {code}"

    known = {
        "uk": "Виберіть прапором мову навчання та мову інтерфейсу.",
        "en": "Tap a flag to choose your learning language and interface language.",
        "de": "Wählen Sie per Flagge die Lernsprache und die Sprache der Oberfläche.",
    }
    for code, expected in known.items():
        data = client.get(f"/api/i18n/{code}").json()
        assert data["strings"]["Выберите флагом язык в работе и язык интерфейса."] == expected
        # Фрагменты корзины заданий: динамические числа остаются вне перевода.
        assert data["strings"]["Качество: "]
        assert data["strings"][" · цель "]
        assert data["strings"][" на слот"]


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_choice_is_saved_in_profile_and_survives_relogin() -> None:
    pilot = _register()
    callsign = pilot["callsign"]

    res = client.patch(
        "/api/pilots/me",
        json={"learning_language": "de", "interface_language": "en"},
    )
    assert res.status_code == 200, res.text
    assert res.json()["learning_language"] == "de"
    assert res.json()["interface_language"] == "en"

    assert client.get("/api/pilots/me").json()["learning_language"] == "de"

    client.post("/api/pilots/logout")
    client.cookies.clear()
    login = client.post("/api/pilots/login", json={"callsign": callsign, "pin": "1234"})
    assert login.status_code == 200, login.text
    token = login.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    me = client.get("/api/pilots/me").json()
    assert (me["learning_language"], me["interface_language"]) == ("de", "en")

    bad = client.patch("/api/pilots/me", json={"learning_language": "zz"})
    assert bad.status_code == 400
