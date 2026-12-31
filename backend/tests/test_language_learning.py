"""Общий контент языков плагинов: слова, наборы, грамматика, прогресс, чтение."""

from __future__ import annotations

import os
import uuid
from pathlib import Path


def _find_desktop() -> Path | None:
    """Десктопный репозиторий с движком языков: env, соседний клон или родитель."""
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    candidates: list[Path] = []
    env = os.environ.get("STAMINA_REPO_ROOT")
    if env:
        candidates.append(Path(env))
    candidates += [
        web_root.parent,
        web_root.parent / "Star_Typing",
        web_root,
        web_root.parent / "My_Stamina",
        web_root.parent / "My_New_Stamina",
    ]
    for candidate in candidates:
        if (candidate / "stamina" / "languages" / "core").is_dir():
            return candidate
    return None


DESKTOP = _find_desktop()
if DESKTOP is not None:
    os.environ.setdefault("STAMINA_REPO_ROOT", str(DESKTOP))
os.environ["DATABASE_URL"] = "sqlite:///./test_language_learning.db"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)

needs_desktop = pytest.mark.skipif(DESKTOP is None, reason="desktop catalog not available")


def _register() -> dict:
    cs = f"Learn-{uuid.uuid4().hex[:8]}"
    res = client.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        client.cookies.set("st_token", token)
    return res.json()


@needs_desktop
def test_sections_reflect_real_content() -> None:
    rows = {r["code"]: r for r in client.get("/api/languages").json()["languages"]}
    for code in ("de", "es", "fr", "it"):
        sections = set(rows[code]["available_sections"])
        assert {"words", "cefr", "frequency", "grammar"} <= sections, (code, sections)
        assert "verbs" not in sections, f"у {code} нет conjugation deck"
    en = set(rows["en"]["available_sections"])
    assert {"warehouse", "verbs", "books", "grammar"} <= en


@needs_desktop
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


@needs_desktop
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


@needs_desktop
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


@needs_desktop
def test_known_progress_lives_on_server_per_language() -> None:
    _register()
    card = client.get("/api/languages/fr/lookup?q=bonjour").json()
    slug = card["slug"]
    assert card["known"] is False
    assert client.post("/api/languages/fr/known", json={"slug": slug, "known": True}).json()["known"]
    assert client.get(f"/api/languages/fr/lookup?q={slug}").json()["known"] is True
    # Тот же пилот, другой язык: отметка не протекает через аккаунт.
    assert client.get("/api/languages/de/lookup?q=Haus").json()["known"] is False
    # «Не знаю» видно в карточке слова: её открывают из книги и удержанием слова.
    haus = client.get("/api/languages/de/lookup?q=Haus").json()
    assert haus["mark"] == ""
    client.post("/api/languages/de/mark", json={"slug": haus["slug"], "mark": "unknown"})
    assert client.get("/api/languages/de/lookup?q=Haus").json()["mark"] == "unknown"


@needs_desktop
def test_english_word_of_day_review_and_warehouse() -> None:
    """`en` — такой же язык раздела, как de/fr/es/it: слово дня, повторение и склад."""
    word = client.get("/api/languages/en/word-of-day")
    assert word.status_code == 200, word.text
    assert word.json()["word"]

    _register()
    due = client.get("/api/languages/en/review?limit=5")
    assert due.status_code == 200, due.text
    rows = due.json()
    assert rows and rows[0]["slug"]

    graded = client.post(
        "/api/languages/en/review",
        json={"slug": rows[0]["slug"], "quality": 4},
    )
    assert graded.status_code == 200, graded.text
    assert graded.json()["interval"] >= 1

    warehouse = client.get("/api/languages/en/warehouse?limit=5")
    assert warehouse.status_code == 200, warehouse.text
    assert len(warehouse.json()) == 5


def test_unknown_language_is_404() -> None:
    assert client.get("/api/languages/xx/sets").status_code == 404


def test_engine_missing_is_503(monkeypatch) -> None:
    """Без десктопного движка языковая зона честно отвечает 503, а не падает."""
    from pathlib import Path

    from app.config import settings

    monkeypatch.setattr(settings, "stamina_repo_root", Path("Z:/no-such-stamina-engine"))
    res = client.get("/api/languages/de/progress")
    assert res.status_code == 503
    assert res.json()["detail"]["code"] == "engine_unavailable"


@needs_desktop
def test_progress_shape_matches_frontend() -> None:
    _register()
    data = client.get("/api/languages/de/progress").json()
    assert data["xp"]["total"] == 0
    assert data["cards"] == {}
    assert data["words"] == {}
    # Настройки — полный набор по умолчанию, как в stamina/languages/core/progress.py.
    assert data["settings"]["daily_goal"] == 30
    assert data["settings"]["gloss_lang"] == "ui"
    assert data["settings"]["quality_goal"] == 20
    assert "best_streak" in data["data"]["xp"]


@needs_desktop
def test_known_awards_xp_once_and_stays_in_progress() -> None:
    _register()
    card = client.get("/api/languages/fr/lookup?q=bonjour").json()
    slug = card["slug"]
    first = client.post("/api/languages/fr/known", json={"slug": slug, "known": True}).json()
    assert first["known"] is True
    xp_first = first["xp"]
    assert xp_first >= 2, first
    # Повторная отметка того же слова опыт не удваивает (award_once).
    second = client.post("/api/languages/fr/known", json={"slug": slug, "known": True}).json()
    assert second["xp"] == xp_first
    progress = client.get("/api/languages/fr/progress").json()
    assert progress["xp"]["total"] == xp_first
    assert progress["words"].get(slug) is True


@needs_desktop
def test_settings_roundtrip_and_unknown_keys_ignored() -> None:
    _register()
    saved = client.post(
        "/api/languages/de/settings",
        json={"settings": {"daily_goal": 45, "autoplay": False, "nonsense": 1}},
    ).json()["settings"]
    assert saved["daily_goal"] == 45
    assert saved["autoplay"] is False
    assert "nonsense" not in saved
    again = client.get("/api/languages/de/progress").json()["settings"]
    assert again["daily_goal"] == 45
    assert again["autoplay"] is False


@needs_desktop
def test_reading_flow_scores_with_desktop_engine() -> None:
    """Балл чтения считает движок десктопа по alternatives, а не догадка браузера."""
    _register()
    queue = client.get("/api/languages/de/reading/queue").json()
    assert queue["total"] > 0, "очередь чтения не должна быть пустой"
    slug = queue["items"][0]["slug"]

    data = client.get(f"/api/languages/de/reading/sentences/{slug}").json()
    assert data["sentences"], data
    assert 0 <= data["next_unread_sentence"] < len(data["sentences"])
    assert data["translation"], "перевод карточки берётся из glosses"
    total = len(data["sentences"])
    text = data["sentences"][0]["text"]

    good = client.post(
        "/api/languages/de/reading/record",
        json={
            "slug": slug,
            "score": 0,
            "sentence_index": 0,
            "total_sentences": total,
            "self_rated": False,
            "alternatives": [text],
        },
    ).json()
    assert good["score"] >= 80, good
    assert good["result"] == "ok", good
    assert good["quality_filled"] >= 1
    assert good["quality_goal"] >= 1

    bad = client.post(
        "/api/languages/de/reading/record",
        json={
            "slug": slug,
            "score": 100,
            "sentence_index": 0,
            "total_sentences": total,
            "self_rated": False,
            "alternatives": ["voelliger unsinn hier"],
        },
    ).json()
    # Точный балл сервер пересчитывает сам: присланная сотня не спасает.
    assert bad["score"] < 80, bad
    assert bad["result"] in {"low", "cap"}, bad


def test_reading_requires_engine(monkeypatch) -> None:
    from pathlib import Path

    from app.config import settings

    monkeypatch.setattr(settings, "stamina_repo_root", Path("Z:/no-such-stamina-engine"))
    res = client.get("/api/languages/de/reading/queue")
    assert res.status_code == 503


@needs_desktop
def test_known_word_lands_on_warehouse_shelf() -> None:
    """Znayu puts the card on the shelf; back to the set clears it."""
    _register()
    card = client.get("/api/languages/de/lookup?q=ich").json()
    slug = card["slug"]
    marked = client.post("/api/languages/de/known", json={"slug": slug, "known": True}).json()
    assert marked["known"] is True
    assert marked["wh_state"] == "shelf"
    shelf = client.get("/api/languages/de/warehouse/cards?state=shelf").json()
    assert any(row["slug"] == slug and row["wh_state"] == "shelf" for row in shelf["cards"])
    assert shelf["counts"]["shelf"] >= 1
    worked = client.post("/api/languages/de/warehouse/move", json={"slug": slug, "state": "away"})
    assert worked.status_code == 200
    away = client.get("/api/languages/de/warehouse/cards?state=away").json()
    assert any(row["slug"] == slug for row in away["cards"])
    back = client.post("/api/languages/de/warehouse/move", json={"slug": slug, "state": "set"})
    assert back.status_code == 200
    assert back.json()["known"] is False
    shelf = client.get("/api/languages/de/warehouse/cards?state=shelf").json()
    assert all(row["slug"] != slug for row in shelf["cards"])
    legacy = client.get("/api/languages/de/warehouse?limit=5")
    assert legacy.status_code == 200 and isinstance(legacy.json(), list)


@needs_desktop
def test_warehouse_shelf_stays_inside_one_language() -> None:
    """A card marked known in German stays out of the French, Spanish and Italian shelves."""
    _register()
    slug = "air-noun"
    marked = client.post("/api/languages/de/known", json={"slug": slug, "known": True}).json()
    assert marked["wh_state"] == "shelf"
    de = client.get("/api/languages/de/warehouse/cards?state=shelf").json()
    assert any(row["slug"] == slug and row["lang"] == "de" for row in de["cards"])
    for code in ("fr", "es", "it"):
        other = client.get(f"/api/languages/{code}/warehouse/cards?state=shelf").json()
        assert all(row["slug"] != slug for row in other["cards"]), code
        assert all(row.get("lang") == code for row in other["cards"]), code
