"""Карточки предложений из прочитанных книг (порт stamina/english/book_sentences.py).

Общий движок для Английского и Иностранных языков (DE/FR/ES/IT):
- извлекает предложения из книг на полке пилота до текущей позиции чтения;
- хранит SM-2 прогресс по каждому предложению (изоляция по pilot_id и lang);
- проверяет произношение вслух (порог FLIP_OK = 60%) и ручную оценку 1..4.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
import re

from sqlalchemy import Date, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db import Base
from app.english_score import score_sentence, verdict

FLIP_OK = 60
MIN_WORDS = 3
_WS = re.compile(r"\s+")


class BookSentenceCard(Base):
    __tablename__ = "book_sentence_cards"
    __table_args__ = (
        UniqueConstraint(
            "pilot_id", "lang", "text_id", "segment_idx", name="uq_book_sent_card"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    lang: Mapped[str] = mapped_column(String(16), default="en", index=True)
    text_id: Mapped[int] = mapped_column(Integer, index=True)
    segment_idx: Mapped[int] = mapped_column(Integer)
    original: Mapped[str] = mapped_column(Text, default="")
    translation: Mapped[str] = mapped_column(Text, default="")
    due: Mapped[date] = mapped_column(Date, default=date.today)
    interval: Mapped[int] = mapped_column(Integer, default=0)
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    lapses: Mapped[int] = mapped_column(Integer, default=0)
    last_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


def _norm(text: str) -> str:
    return _WS.sub(" ", (text or "")).strip()


def _lang_matches(doc_lang: str, target_lang: str) -> bool:
    """Книга подходит языку: точное совпадение, префикс (en-US) или und (неразмечена)."""
    dl = (doc_lang or "").strip().lower()
    tl = (target_lang or "en").strip().lower()
    if not dl or dl == "und":
        return True
    return dl == tl or dl.startswith(tl + "-") or dl.startswith(tl + "_")


def sm2_apply(card: BookSentenceCard, q: int) -> None:
    """Стандартный шаг SM-2 (как stamina/english/sm2.py)."""
    q = max(0, min(5, int(q)))
    if q < 3:
        card.reps = 0
        card.interval = 1
        card.lapses = (card.lapses or 0) + 1
    else:
        reps = card.reps or 0
        if reps == 0:
            card.interval = 1
        elif reps == 1:
            card.interval = 6
        else:
            card.interval = max(1, round((card.interval or 1) * (card.ease or 2.5)))
        card.reps = reps + 1
        ef = (card.ease or 2.5) + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
        card.ease = max(1.3, round(ef, 4))
    card.due = date.today() + timedelta(days=max(1, card.interval or 1))
    card.updated_at = datetime.utcnow()


def sync_book_cards(
    db: Session,
    pilot_id: int,
    lang: str,
    text_id: int | None = None,
    up_to_sentence_id: int | None = None,
) -> dict:
    """Собрать предложения из прочитанных книг пилота до позиции чтения."""
    from app.api_library import PilotText
    from app.models import Segment, TextDoc

    q = db.query(PilotText).filter_by(pilot_id=pilot_id)
    if text_id is not None:
        q = q.filter_by(text_id=text_id)
    shelf_rows = q.order_by(PilotText.updated_at.desc()).limit(30).all()

    books_synced = 0
    added = 0
    updated = 0
    total_ready = 0

    for prow in shelf_rows:
        doc = db.get(TextDoc, prow.text_id)
        if doc is None:
            continue
        if text_id is None and not _lang_matches(doc.lang, lang):
            continue

        # Позиция чтения: если явно передана — берём её; иначе из полки (при 0 — первые 20 сегментов).
        pos = up_to_sentence_id if up_to_sentence_id is not None else int(prow.sentence_id or 0)
        limit_idx = pos if pos > 0 else 20

        segs = (
            db.query(Segment)
            .filter(Segment.text_id == doc.id, Segment.idx <= limit_idx)
            .order_by(Segment.idx)
            .limit(400)
            .all()
        )
        if not segs:
            continue

        existing = {
            c.segment_idx: c
            for c in db.query(BookSentenceCard)
            .filter_by(pilot_id=pilot_id, lang=lang, text_id=doc.id)
            .all()
        }

        book_had = False
        for seg in segs:
            orig = _norm(seg.original)
            trans = _norm(seg.translation)
            if len(orig.split()) < MIN_WORDS or len(orig) < 10:
                continue
            book_had = True
            cur = existing.get(seg.idx)
            if cur is None:
                cur = BookSentenceCard(
                    pilot_id=pilot_id,
                    lang=lang,
                    text_id=doc.id,
                    segment_idx=seg.idx,
                    original=orig,
                    translation=trans,
                    due=date.today(),
                )
                db.add(cur)
                existing[seg.idx] = cur
                added += 1
            else:
                changed = False
                if orig and cur.original != orig:
                    cur.original = orig
                    changed = True
                if trans and cur.translation != trans:
                    cur.translation = trans
                    changed = True
                if changed:
                    cur.updated_at = datetime.utcnow()
                    updated += 1
            if trans:
                total_ready += 1

        if book_had:
            books_synced += 1

    db.commit()
    return {
        "books": books_synced,
        "added": added,
        "updated": updated,
        "ready": total_ready,
    }


def hub_summary(db: Session, pilot_id: int, lang: str) -> list[dict]:
    """Книги на полке + статистика карточек предложений (total, ready, due)."""
    from app.api_library import PilotText, _stats
    from app.models import TextDoc

    rows = (
        db.query(PilotText)
        .filter_by(pilot_id=pilot_id)
        .order_by(PilotText.updated_at.desc())
        .limit(30)
        .all()
    )
    today = date.today()
    cards = (
        db.query(BookSentenceCard)
        .filter_by(pilot_id=pilot_id, lang=lang)
        .all()
    )
    by_text: dict[int, dict[str, int]] = {}
    for c in cards:
        st = by_text.setdefault(c.text_id, {"total": 0, "ready": 0, "due": 0})
        st["total"] += 1
        if (c.translation or "").strip():
            st["ready"] += 1
            if c.due <= today:
                st["due"] += 1

    out: list[dict] = []
    for prow in rows:
        d = db.get(TextDoc, prow.text_id)
        if d is None:
            continue
        if not _lang_matches(d.lang, lang) and d.id not in by_text:
            continue
        chars, words, n = _stats(db, d.id)
        st = by_text.get(d.id, {"total": 0, "ready": 0, "due": 0})
        out.append(
            {
                "text_id": d.id,
                "title": d.title or f"#{d.id}",
                "lang": d.lang or "und",
                "segments": n,
                "sentence_id": int(prow.sentence_id or 0),
                "chars": chars,
                "words": words,
                "total": st["total"],
                "ready": st["ready"],
                "due": st["due"],
            }
        )
    return out


def build_queue(
    db: Session,
    pilot_id: int,
    lang: str,
    text_id: int | None = None,
    due_only: bool = True,
    limit: int = 50,
) -> list[dict]:
    """Очередь карточек предложений для практики (RU → целевой язык)."""
    from app.models import TextDoc

    q = db.query(BookSentenceCard).filter(
        BookSentenceCard.pilot_id == pilot_id,
        BookSentenceCard.lang == lang,
        BookSentenceCard.translation != "",
    )
    if text_id is not None:
        q = q.filter(BookSentenceCard.text_id == text_id)
    today = date.today()
    if due_only:
        q = q.filter(BookSentenceCard.due <= today)
    rows = (
        q.order_by(BookSentenceCard.due.asc(), BookSentenceCard.segment_idx.asc())
        .limit(max(1, min(int(limit), 100)))
        .all()
    )
    if not rows and due_only:
        # Как на десктопе: если к повтору пусто, отдаём доступные готовые карточки.
        q2 = db.query(BookSentenceCard).filter(
            BookSentenceCard.pilot_id == pilot_id,
            BookSentenceCard.lang == lang,
            BookSentenceCard.translation != "",
        )
        if text_id is not None:
            q2 = q2.filter(BookSentenceCard.text_id == text_id)
        rows = (
            q2.order_by(BookSentenceCard.due.asc(), BookSentenceCard.segment_idx.asc())
            .limit(max(1, min(int(limit), 100)))
            .all()
        )

    tids = {r.text_id for r in rows}
    titles = (
        {d.id: d.title or f"#{d.id}" for d in db.query(TextDoc).filter(TextDoc.id.in_(tids)).all()}
        if tids
        else {}
    )
    return [
        {
            "id": r.id,
            "text_id": r.text_id,
            "title": titles.get(r.text_id, f"#{r.text_id}"),
            "segment_idx": r.segment_idx,
            "original": r.original,
            "translation": r.translation,
            "reps": r.reps or 0,
            "interval": r.interval or 0,
            "last_score": r.last_score,
            "due": r.due.isoformat() if r.due else None,
        }
        for r in rows
    ]


def record_speech(
    db: Session,
    pilot_id: int,
    card_id: int,
    score: int,
    alternatives: list[str] | None = None,
    strictness: str = "normal",
) -> dict:
    """Зачесть произношение карточки предложения (порог FLIP_OK = 60%)."""
    card = db.get(BookSentenceCard, card_id)
    if card is None or card.pilot_id != pilot_id:
        return {"error": "not_found"}

    marks = None
    heard = ""
    best_score = int(score)
    if alternatives:
        ranked = [
            (score_sentence(card.original, alt), alt)
            for alt in alternatives
            if (alt or "").strip()
        ]
        if ranked:
            (best_score, marks), heard = max(ranked, key=lambda x: x[0][0])

    best_score = max(0, min(100, int(best_score)))
    card.last_score = best_score
    ok = best_score >= FLIP_OK
    q = (5 if best_score >= 90 else (4 if best_score >= 75 else 3)) if ok else 1
    sm2_apply(card, q)
    db.commit()
    v_text, v_tone = verdict(best_score)
    return {
        "ok": ok,
        "card_id": card.id,
        "score": best_score,
        "need": FLIP_OK,
        "verdict": v_text,
        "tone": v_tone,
        "heard": heard,
        "marks": marks,
        "q": q,
        "xp": 2 if ok else 0,
        "due": card.due.isoformat(),
        "interval": card.interval,
    }


def grade_card(db: Session, pilot_id: int, card_id: int, grade: int) -> dict:
    """Ручная оценка SM-2: кнопки 1..4 (1→1 Снова, 2→3 Трудно, 3→4 Хорошо, 4→5 Легко)."""
    card = db.get(BookSentenceCard, card_id)
    if card is None or card.pilot_id != pilot_id:
        return {"error": "not_found"}
    q_map = {1: 1, 2: 3, 3: 4, 4: 5}
    q = q_map.get(int(grade), max(1, min(5, int(grade))))
    sm2_apply(card, q)
    db.commit()
    return {
        "ok": True,
        "card_id": card.id,
        "q": q,
        "xp": 2 if q >= 3 else 1,
        "due": card.due.isoformat(),
        "interval": card.interval,
        "repeat": q < 3,
    }
