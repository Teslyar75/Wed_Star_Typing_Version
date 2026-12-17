# -*- coding: utf-8 -*-
"""Список глаголов без запроса = вкладка «ГЛАГОЛЫ · 12 ВРЕМЁН» десктопа (299 глаголов)."""
from fastapi.testclient import TestClient

from app import english_packs as packs
from app.main import app


def test_tab_verbs_match_desktop_expanded_list():
    tab = packs.tab_verbs()
    lemmas = [v["lemma"] for v in tab]
    assert len(lemmas) == len(set(lemmas)) == 299
    assert lemmas[:5] == ["have", "do", "be", "know", "get"]
    assert {"learn", "teach", "swim", "like", "want", "download", "delete", "install"} <= set(lemmas)
    assert all(v.get("ru") for v in tab)
    assert [v["lemma"] for v in packs.search_verbs("", 400)] == lemmas


def test_verbs_api_returns_full_tab_list():
    c = TestClient(app)
    r = c.get("/api/english/verbs?limit=400")
    assert r.status_code == 200
    items = r.json()["items"]
    assert len(items) == 299
    r = c.get("/api/english/verbs?q=download&limit=400")
    assert any(i["lemma"] == "download" for i in r.json()["items"])
