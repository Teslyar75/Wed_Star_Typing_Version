"""Общий контент языков плагинов: слова, наборы, грамматика, общий прогресс."""

from __future__ import annotations

import os
import uuid
from pathlib import Path

DESKTOP = Path(r"D:\tmp\st-terra")
if DESKTOP.is_dir():
    os.environ["STAMINA_REPO_ROOT"] = str(DESKTOP)
os.environ["DATABASE_URL"] = "sqlite:///./test_language_learning.db"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)


def _register() -> dict:
    cs = f"Learn-{uuid.uuid4().hex[:8]}"
    res = client.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_sections_reflect_real_content() -> None:
    rows = {r["code"]: r for r in client.get("/api/languages").json()["languages"]}
    for code in ("de", "es", "fr", "it"):
        sections = set(rows[code]["available_sections"])
        assert {"words", "cefr", "frequency", "grammar"} <= sections, (code, sections)
        assert "verbs" not in sections, f"у {code} нет conjugation deck"
    en = set(rows["en"]["available_sections"])
    assert {"warehouse", "verbs", "books", "grammar"} <= en


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_profile_and_word_sets() -> None:
    profile = client.get("/api/languages/de").json()
    assert profile["flag"] == "🇩🇪"
    assert profile["counts"]["vocab"] > 10_000
    assert profile["counts"]["lessons"] >= 60

    sets = client.get("/api/languages/de/sets").json()
    assert sets, "частотные наборы должны иметь реальные слова"
    first = sets[0]
    assert first["total"] > 0 and first["unlocked"] is True

    page = client.get(f"/api/languages/de/sets/{first['id']}?limit=5").json()
    assert page["total"] == first["total"]
    assert len(page["items"]) == 5
    assert all(item["word"] and item["slug"] for item in page["items"])


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_cefr_and_lookup_in_three_languages() -> None:
    for code in ("es", "fr", "it"):
        levels = client.get(f"/api/languages/{code}/cefr/levels").json()
        assert levels["levels"], code
        a1 = client.get(f"/api/languages/{code}/cefr/A1?page=0&page_size=3").json()
        assert a1["total"] > 100 and len(a1["words"]) == 3
        slug = a1["words"][0]["slug"]
        card = client.get(f"/api/languages/{code}/lookup?q={slug}").json()
        assert card["word"] == a1["words"][0]["word"]
        assert "sentences" in card


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_grammar_flow_uses_plugin_engine() -> None:
    levels = client.get("/api/languages/de/grammar/levels").json()
    assert any(level["code"] == "A1" for level in levels)
    lessons = client.get("/api/languages/de/grammar/lessons?level=A1").json()["lessons"]
    assert lessons
    lesson = client.get(f"/api/languages/de/grammar/lessons/{lessons[0]['id']}").json()
    assert lesson["theory"] and lesson["exercises"]
    tables = client.get("/api/languages/de/grammar/tables?level=A1").json()
    assert tables and tables[0]["columns"]

    drill = lesson["exercises"][0]
    assert drill["type"] == "choice"
    # Кнопка с точным написанием верна; «Strasse» вместо «Straße» — нет.
    exact = client.post(
        "/api/languages/de/grammar/check",
        json={"lesson_id": lesson["id"], "drill_id": drill["id"], "answer": "Straße"},
    ).json()
    assert exact["correct"] is True, exact
    loose = client.post(
        "/api/languages/de/grammar/check",
        json={"lesson_id": lesson["id"], "drill_id": drill["id"], "answer": "Strasse"},
    ).json()
    assert loose["correct"] is False, loose
    wrong = client.post(
        "/api/languages/de/grammar/check",
        json={"lesson_id": lesson["id"], "drill_id": drill["id"], "answer": "нет-нет-нет"},
    ).json()
    assert wrong["correct"] is False

    # Вписанный ответ: умлаут можно раскрыть (как в десктопном уроке).
    typed = next(
        (
            d for d in lesson["exercises"]
            if d["type"] == "fill" and any(ch in d["a"][0] for ch in "äöü")
        ),
        None,
    )
    if typed:
        expanded = typed["a"][0].replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
        accepted = client.post(
            "/api/languages/de/grammar/check",
            json={"lesson_id": lesson["id"], "drill_id": typed["id"], "answer": expanded},
        ).json()
        assert accepted["correct"] is True, accepted


@pytest.mark.skipif(not DESKTOP.is_dir(), reason="desktop catalog not available")
def test_known_progress_lives_on_server_per_language() -> None:
    _register()
    card = client.get("/api/languages/fr/lookup?q=bonjour").json()
    slug = card["slug"]
    assert card["known"] is False
    assert client.post("/api/languages/fr/known", json={"slug": slug, "known": True}).json()["known"]
    assert client.get(f"/api/languages/fr/lookup?q={slug}").json()["known"] is True
    # Тот же пилот, другой язык: отметка не протекает через аккаунт.
    assert client.get("/api/languages/de/lookup?q=Haus").json()["known"] is False


def test_unknown_language_is_404() -> None:
    assert client.get("/api/languages/xx/sets").status_code == 404
