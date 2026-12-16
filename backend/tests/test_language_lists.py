"""Отсеки языков плагинов: те же маршруты, что у английского, данные в прогрессе языка."""

from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest


def _find_desktop() -> Path | None:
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
    ]
    for candidate in candidates:
        if (candidate / "stamina" / "languages" / "core").is_dir():
            return candidate
    return None


DESKTOP = _find_desktop()
os.environ["DATABASE_URL"] = "sqlite:///./test_lang_lists.db"

from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine, init_db  # noqa: E402
from app.main import app  # noqa: E402

Base.metadata.drop_all(bind=engine)
init_db()
client = TestClient(app)

needs_desktop = pytest.mark.skipif(DESKTOP is None, reason="desktop catalog not available")


def _register(c: TestClient) -> None:
    cs = f"Lists-{uuid.uuid4().hex[:8]}"
    res = c.post("/api/pilots/register", json={"callsign": cs, "pin": "1234"})
    assert res.status_code == 200, res.text
    token = res.cookies.get("st_token")
    if token:
        c.cookies.set("st_token", token)


def test_guest_sees_no_lists() -> None:
    guest = TestClient(app)
    assert guest.get("/api/languages/de/lists").json() == []


def test_guest_cannot_create() -> None:
    guest = TestClient(app)
    res = guest.post("/api/languages/de/lists", json={"name": "Мои"})
    assert res.status_code == 401


def test_favorites_exist_and_are_protected() -> None:
    c = TestClient(app)
    _register(c)
    rows = c.get("/api/languages/de/lists").json()
    assert [row["id"] for row in rows] == ["favorites"], "как в десктопном прогрессе"
    assert rows[0]["kind"] == "favorite"
    assert c.delete("/api/languages/de/lists/favorites").status_code == 400


def test_create_list_and_unknown_delete_is_404() -> None:
    c = TestClient(app)
    _register(c)
    made = c.post("/api/languages/fr/lists", json={"name": "  Поездка  "}).json()
    assert made["name"] == "Поездка"
    assert made["count"] == 0
    assert any(row["id"] == made["id"] for row in c.get("/api/languages/fr/lists").json())
    assert c.delete("/api/languages/fr/lists/nope").status_code == 404
    assert c.delete(f"/api/languages/fr/lists/{made['id']}").json()["ok"] is True


def test_lists_are_per_language() -> None:
    c = TestClient(app)
    _register(c)
    c.post("/api/languages/fr/lists", json={"name": "Только FR"})
    de = c.get("/api/languages/de/lists").json()
    assert [row["id"] for row in de] == ["favorites"], "чужой язык не подмешивается"


@needs_desktop
def test_add_word_and_read_it_back() -> None:
    c = TestClient(app)
    _register(c)
    card = c.get("/api/languages/de/lookup?q=Haus").json()
    slug = card["slug"]

    lists = c.get("/api/languages/de/lists").json()
    fav = lists[0]["id"]
    added = c.post(f"/api/languages/de/lists/{fav}/words", json={"slug": slug})
    assert added.status_code == 200, added.text
    assert added.json()["count"] == 1

    again = c.post(f"/api/languages/de/lists/{fav}/words", json={"slug": slug})
    assert again.json()["count"] == 1, "повтор не дублирует слово"

    words = c.get(f"/api/languages/de/lists/{fav}/words").json()
    assert [item["slug"] for item in words["items"]] == [slug]
    assert words["items"][0]["word"]

    removed = c.delete(f"/api/languages/de/lists/{fav}/words/{slug}")
    assert removed.json()["count"] == 0
    assert c.get(f"/api/languages/de/lists/{fav}/words").json()["items"] == []


@needs_desktop
def test_unknown_word_is_404() -> None:
    c = TestClient(app)
    _register(c)
    fav = c.get("/api/languages/de/lists").json()[0]["id"]
    res = c.post(f"/api/languages/de/lists/{fav}/words", json={"slug": "no-such-word"})
    assert res.status_code == 404
