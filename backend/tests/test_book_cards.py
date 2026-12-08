"""Тесты карточек предложений из книг (Английский + Иностранные языки)."""

from __future__ import annotations

import os
import uuid
from fastapi.testclient import TestClient

os.environ.setdefault("ALLOW_DEV_SECRET", "1")

from app.db import SessionLocal, init_db
from app.main import app
from app.api_library import PilotText
from app.models import Segment, TextDoc


def _register_and_login(client: TestClient, callsign: str) -> int:
    r = client.post("/api/pilots/register", json={"callsign": callsign, "pin": "1234"})
    if r.status_code == 409:
        r = client.post("/api/pilots/login", json={"callsign": callsign, "pin": "1234"})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _seed_book(pilot_id: int, title: str, lang: str, pairs: list[tuple[str, str]], pos: int) -> int:
    db = SessionLocal()
    try:
        doc = TextDoc(title=title, lang=lang, source="bilingual", is_public=False)
        db.add(doc)
        db.flush()
        for idx, (orig, trans) in enumerate(pairs):
            db.add(Segment(text_id=doc.id, idx=idx, para_idx=0, original=orig, translation=trans))
        db.add(PilotText(pilot_id=pilot_id, text_id=doc.id, sentence_id=pos))
        db.commit()
        return doc.id
    finally:
        db.close()


def test_english_book_cards_flow_and_isolation():
    init_db()
    c1 = TestClient(app)
    c2 = TestClient(app)

    p1 = _register_and_login(c1, f"BkA{uuid.uuid4().hex[:6]}")
    _register_and_login(c2, f"BkB{uuid.uuid4().hex[:6]}")

    tid = _seed_book(
        p1,
        "Star Voyager",
        "en",
        [
            ("The starship crosses the quiet nebula.", "Звездолёт пересекает тихую туманность."),
            ("Navigation systems are online now.", "Системы навигации сейчас в сети."),
            ("Unread future sentence here.", "Непрочитанное предложение."),
        ],
        pos=1,
    )

    # Sync только до позиции чтения (idx 0 и 1, без idx 2)
    r = c1.post("/api/english/book/sync", json={"text_id": tid})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["books"] == 1
    assert body["ready"] == 2

    # Hub возвращает total/ready/due
    hub = c1.get("/api/english/book/hub").json()
    row = next(x for x in hub if x["text_id"] == tid)
    assert row["total"] == 2
    assert row["ready"] == 2
    assert row["due"] == 2

    # Queue возвращает 2 карточки
    q = c1.get(f"/api/english/book/queue?text_id={tid}").json()
    assert len(q) == 2
    assert q[0]["original"] == "The starship crosses the quiet nebula."

    # Speech pass (alternatives совпадает)
    sp = c1.post(
        "/api/english/book/speech",
        json={"card_id": q[0]["id"], "score": 0, "alternatives": ["The starship crosses the quiet nebula"]},
    )
    assert sp.status_code == 200, sp.text
    spj = sp.json()
    assert spj["ok"] is True
    assert spj["score"] >= 90

    # Чужой пилот не может оценивать карточку p1
    bad = c2.post("/api/english/book/grade", json={"card_id": q[0]["id"], "grade": 3})
    assert bad.status_code == 404

    # Ручная оценка SM-2
    gr = c1.post("/api/english/book/grade", json={"card_id": q[1]["id"], "grade": 4})
    assert gr.status_code == 200, gr.text
    assert gr.json()["ok"] is True
    assert gr.json()["interval"] >= 1


def test_german_book_cards_flow():
    init_db()
    c = TestClient(app)
    pid = _register_and_login(c, f"BkD{uuid.uuid4().hex[:6]}")

    tid = _seed_book(
        pid,
        "Sternenreise",
        "de",
        [
            ("Das Raumschiff fliegt durch die Nacht.", "Звездолёт летит сквозь ночь."),
            ("Wir lernen jeden Tag neue Wörter.", "Мы учим каждый день новые слова."),
        ],
        pos=1,
    )

    r = c.post("/api/languages/de/book/sync", json={"text_id": tid})
    assert r.status_code == 200, r.text
    assert r.json()["ready"] == 2

    hub = c.get("/api/languages/de/book/hub").json()
    row = next(x for x in hub if x["text_id"] == tid)
    assert row["ready"] == 2
    assert row["due"] == 2

    q = c.get(f"/api/languages/de/book/queue?text_id={tid}").json()
    assert len(q) == 2
    gr = c.post("/api/languages/de/book/grade", json={"card_id": q[0]["id"], "grade": 3})
    assert gr.status_code == 200
    assert gr.json()["ok"] is True
