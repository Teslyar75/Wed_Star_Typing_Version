"""Тесты спряжения 12 времён и сохранения прогресса глаголов."""

from __future__ import annotations

import os
import uuid
from fastapi.testclient import TestClient

os.environ.setdefault("ALLOW_DEV_SECRET", "1")

from app.db import init_db
from app.main import app


def test_verb_conjugation_and_scores():
    init_db()
    c = TestClient(app)
    callsign = f"Vb{uuid.uuid4().hex[:6]}"
    r = c.post("/api/pilots/register", json={"callsign": callsign, "pin": "1234"})
    assert r.status_code == 200, r.text

    # 12 времён × 5 лиц × 3 формы для неправильного глагола go
    conj = c.get("/api/english/verbs/go/conjugation")
    assert conj.status_code == 200, conj.text
    j = conj.json()
    assert len(j["tenses"]) == 12
    assert len(j["persons"]) == 5
    assert j["tables"]["question"]["past_simple"]["he"] == "Did he go?"
    assert j["tables"]["affirmative"]["present_simple"]["he"] == "he goes"
    assert j["tables"]["negative"]["future_simple"]["I"] == "I will not go"

    # Сохранение лучшего балла
    s1 = c.post("/api/english/verbs/score", json={"lemma": "go", "tense": "past_simple", "score": 88})
    assert s1.status_code == 200, s1.text
    assert s1.json()["best_score"] == 88
    assert s1.json()["passed"] is True

    # Более низкий балл не затирает лучший
    s2 = c.post("/api/english/verbs/score", json={"lemma": "go", "tense": "past_simple", "score": 65})
    assert s2.status_code == 200
    assert s2.json()["best_score"] == 88

    # Чтение всех баллов пилота
    sc = c.get("/api/english/verbs/scores")
    assert sc.status_code == 200
    assert sc.json()["scores"]["go:past_simple"] == 88
