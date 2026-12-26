"""АНГЛИЙСКИЙ: словарь (seed из stamina), SM-2, склад due-карт."""

from __future__ import annotations

import hashlib
import json
import os
import random
import re
import shutil
import subprocess
import threading
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, Date, DateTime, Float, Integer, String, Text, UniqueConstraint, and_, case, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column, Session

from app.auth_deps import get_current_pilot, get_optional_pilot
from app.db import Base, get_db
from app.pilots import Pilot, is_developer
from app import english_warehouse as whm
from app import english_packs as packs
from app import english_quality as qeng
from app import grammar_data as gdata
from app import book_cards
from app import course_progress as course
from app import study_log, word_sort

router = APIRouter(prefix="/api/english", tags=["english"])

FALLBACK_SEED = [
    ("the", "определённый артикль", "the cat"),
    ("and", "и", "cats and dogs"),
    ("learn", "учить", "I learn English"),
    ("type", "печатать", "type faster"),
    ("space", "космос / пробел", "outer space"),
]


@lru_cache(maxsize=1)
def _grammar_vocab_by_slug() -> dict[str, dict]:
    """Как desktop Vocab.by_slug: slug -> запись словаря, собираем один раз."""
    from app.english_vocab import load_raw_words

    out: dict[str, dict] = {}
    for item in load_raw_words(limit=20000, include_dev=True):
        if not isinstance(item, dict):
            continue
        word = str(item.get("word") or "").strip()
        if not word or not item.get("rank"):
            continue
        slug = str(item.get("slug") or word.lower()).strip().lower()
        if not slug:
            continue
        out[slug] = {
            "word": word,
            "ru": str(item.get("ru") or ""),
            "ipa": str(item.get("ipa") or ""),
            "respelling": str(item.get("respelling") or ""),
        }
    return out


def _extract_grammar_vocabulary(lesson: dict) -> list[dict]:
    """Точный порт desktop _extract_vocabulary: порядок первого появления, без лимита."""
    vocab = _grammar_vocab_by_slug()
    seen: set[str] = set()
    vocab_items: list[dict] = []

    def add_word(form: str | None) -> None:
        form = (form or "").strip().lower()
        if not form or form in seen:
            return
        seen.add(form)
        word = vocab.get(form)
        if not word:
            return
        translation = word.get("ru", "")
        ipa = word.get("ipa", "")
        respelling = word.get("respelling", "")
        if translation:
            pronunciation = ipa if ipa else (respelling if respelling else "—")
            vocab_items.append({
                "lemma": word.get("word", form),
                "translation": translation,
                "pronunciation": pronunciation,
                "word": word.get("word", form),
                "ru": translation,
                "ipa": ipa or None,
                "respelling": respelling or None,
            })

    for ex in lesson.get("examples") or []:
        for token in re.findall(r"[a-zA-Z']+", str(ex.get("en") or "")):
            add_word(token)

    for ex in lesson.get("exercises") or []:
        for token in re.findall(r"[a-zA-Z']+", str(ex.get("q") or "")):
            add_word(token)
        for opt in ex.get("options") or []:
            for token in re.findall(r"[a-zA-Z']+", str(opt)):
                add_word(token)
        a = ex.get("a")
        if isinstance(a, list):
            for ans in a:
                for token in re.findall(r"[a-zA-Z']+", str(ans)):
                    add_word(token)
        elif a:
            for token in re.findall(r"[a-zA-Z']+", str(a)):
                add_word(token)

    for trap in lesson.get("traps") or []:
        for token in re.findall(r"[a-zA-Z']+", str(trap.get("good") or "")):
            add_word(token)

    return vocab_items


class VocabWord(Base):
    __tablename__ = "vocab_words"
    __table_args__ = (UniqueConstraint("word", name="uq_word"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    word: Mapped[str] = mapped_column(String(64), index=True)
    translation: Mapped[str] = mapped_column(String(256), default="")
    example: Mapped[str] = mapped_column(Text, default="")
    slug: Mapped[str] = mapped_column(String(80), default="", index=True)
    rank: Mapped[int] = mapped_column(Integer, default=0, index=True)
    # JSON: ipa, definition, pos, sentences, sets, … (ENGLISH_DATA.md)
    meta: Mapped[str] = mapped_column(Text, default="")


class CardProgress(Base):
    __tablename__ = "card_progress"
    __table_args__ = (UniqueConstraint("pilot_id", "word_id", name="uq_card"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    word_id: Mapped[int] = mapped_column(Integer)
    ease: Mapped[float] = mapped_column(Float, default=2.5)
    interval: Mapped[int] = mapped_column(Integer, default=0)
    reps: Mapped[int] = mapped_column(Integer, default=0)
    due: Mapped[date] = mapped_column(Date, default=date.today)
    bin: Mapped[str] = mapped_column(String(32), default="inbox")  # inbox|favorite|learned
    english_xp: Mapped[int] = mapped_column(Integer, default=0)
    known: Mapped[int] = mapped_column(Integer, default=0)  # 1 = «ЗНАЮ» в сканере
    my_tr: Mapped[str] = mapped_column(String(256), default="")
    # Быстрая сортировка набора свайпом: "" | known | unknown.
    # Пустая метка — слово лежит в основном списке набора.
    mark: Mapped[str] = mapped_column(String(16), default="")
    # Когда слово вернули в основной список (мс): такие слова идут в конец (app/word_sort.py).
    returned_at: Mapped[int] = mapped_column(BigInteger, default=0)
    # Склад карточек (WAREHOUSE_CARDS.md): shelf | away | done | ""
    wh_state: Mapped[str] = mapped_column(String(16), default="")
    wh_runs: Mapped[int] = mapped_column(Integer, default=0)
    wh_goal: Mapped[int] = mapped_column(Integer, default=2)
    wh_stars: Mapped[int] = mapped_column(Integer, default=0)
    wh_avg: Mapped[float] = mapped_column(Float, default=0.0)
    wh_q: Mapped[str] = mapped_column(Text, default="")
    wh_run: Mapped[str] = mapped_column(Text, default="")


class EnglishList(Base):
    """Пользовательский отсек (Избранное / свои списки)."""

    __tablename__ = "english_lists"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    name: Mapped[str] = mapped_column(String(128), default="")
    kind: Mapped[str] = mapped_column(String(32), default="custom")  # favorite|custom
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EnglishListItem(Base):
    __tablename__ = "english_list_items"
    __table_args__ = (UniqueConstraint("list_id", "word_id", name="uq_list_word"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    list_id: Mapped[int] = mapped_column(Integer, index=True)
    word_id: Mapped[int] = mapped_column(Integer, index=True)


class EnglishSettings(Base):
    __tablename__ = "english_settings"
    __table_args__ = (UniqueConstraint("pilot_id", name="uq_en_settings"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    data: Mapped[str] = mapped_column(Text, default="{}")


class ReviewLog(Base):
    __tablename__ = "english_review_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    word_id: Mapped[int] = mapped_column(Integer)
    grade: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SpeechAttempt(Base):
    """Попытка произношения / ответа — для точности по режимам в журнале."""

    __tablename__ = "english_speech_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    word_id: Mapped[int] = mapped_column(Integer, default=0)
    mode: Mapped[str] = mapped_column(String(32), default="speaking")  # speaking|reading|questions|review
    score: Mapped[int] = mapped_column(Integer, default=0)
    ok: Mapped[int] = mapped_column(Integer, default=0)  # 1 если score >= 60
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


ENGLISH_RANKS = [
    (0, "Кадет EN"),
    (40, "Слушатель"),
    (120, "Голос экипажа"),
    (300, "Переводчик"),
    (700, "Лингвист флота"),
]


def rank_for_xp(xp: int) -> tuple[str, int, int | None]:
    current = ENGLISH_RANKS[0]
    nxt: int | None = None
    for i, (thr, name) in enumerate(ENGLISH_RANKS):
        if xp >= thr:
            current = (thr, name)
            nxt = ENGLISH_RANKS[i + 1][0] if i + 1 < len(ENGLISH_RANKS) else None
    return current[1], current[0], nxt


def sm2(ease: float, interval: int, reps: int, grade: int) -> tuple[float, int, int]:
    q = {1: 1, 2: 3, 3: 4, 4: 5}.get(grade, grade)
    if q < 3:
        return max(1.3, ease - 0.2), 0, 0
    if reps == 0:
        interval = 1
    elif reps == 1:
        interval = 6
    else:
        interval = max(1, int(round(interval * ease)))
    ease = max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    return ease, interval, reps + 1


class WordOut(BaseModel):
    id: int
    word: str
    translation: str
    example: str
    slug: str = ""
    rank: int = 0
    pos: str = ""
    difficulty: str = ""
    definition: str = ""
    ipa: str = ""
    respelling: str = ""
    guide: str = ""
    notes: list[str] = []
    example_ru: str = ""
    sentences: list[dict] = []
    sets: list[str] = []
    my_tr: str = ""
    known: bool = False
    # known | unknown | "" — список быстрой сортировки набора (свайп в мобильном)
    mark: str = ""
    wh_state: str = ""
    wh_runs: int = 0
    wh_goal: int = 2
    wh_stars: int = 0
    wh_avg: float = 0.0
    q_filled: int = 0
    q_goal: int = 20
    q_hint: str = ""
    n_sents: int = 0
    left_today: int = 4
    q_by: dict = Field(default_factory=dict)
    q_done_keys: list[str] = Field(default_factory=list)
    difficulty_n: int = 0
    worked: bool = False

    model_config = {"from_attributes": True}


def _parse_meta(raw: str | None) -> dict:
    if not (raw or "").strip():
        return {}
    try:
        j = json.loads(raw)
        return j if isinstance(j, dict) else {}
    except json.JSONDecodeError:
        return {}


def serialize_word(w: VocabWord, card: CardProgress | None = None) -> WordOut:
    m = _parse_meta(w.meta)
    tr = (card.my_tr if card and (card.my_tr or "").strip() else "") or w.translation or m.get("ru") or ""
    return WordOut(
        id=w.id,
        word=w.word,
        translation=tr,
        example=w.example or "",
        slug=(w.slug or m.get("slug") or w.word.lower()),
        rank=int(w.rank or m.get("rank") or 0),
        pos=(m.get("pos") or ""),
        difficulty=(m.get("difficulty") or ""),
        definition=(m.get("definition") or ""),
        ipa=(m.get("ipa") or ""),
        respelling=(m.get("respelling") or ""),
        guide=(m.get("guide") or ""),
        notes=list(m.get("notes") or []),
        example_ru=(m.get("example_ru") or ""),
        sentences=list(m.get("sentences") or []),
        sets=[str(x) for x in (m.get("sets") or [])],
        my_tr=(card.my_tr if card else "") or "",
        known=bool(card and card.known),
        mark=(card.mark if card else "") or "",
        wh_state=(card.wh_state if card else "") or "",
        wh_runs=int(card.wh_runs if card else 0),
        wh_goal=int(card.wh_goal if card else 2) or 2,
        wh_stars=int(card.wh_stars if card else 0),
        wh_avg=float(card.wh_avg if card else 0),
    )



def _stars_for_avg(avg: float) -> int:
    if avg >= 95:
        return 3
    if avg >= 80:
        return 2
    if avg >= 60:
        return 1
    return 0


def _q_rec(card: CardProgress) -> dict:
    raw = (getattr(card, "wh_q", None) or "").strip()
    if not raw:
        return {}
    try:
        d = json.loads(raw)
        return d if isinstance(d, dict) else {}
    except (json.JSONDecodeError, TypeError):
        return {}


class _QP:
    """Адаптер CardProgress.wh_q → quality.py (progress.data['quality'][slug])."""

    def __init__(self, rec: dict, settings: dict, slug: str):
        self.settings = dict(settings or {})
        store = {slug: rec} if rec else {}
        self.data = {"quality": store, "settings": self.settings, "version": 2}

    def save(self) -> None:
        pass


def _qp_from_card(card: CardProgress, settings: dict) -> tuple[_QP, str]:
    slug = str(card.word_id)
    return _QP(_q_rec(card), settings, slug), slug


def _q_flush(card: CardProgress, qp: _QP, slug: str) -> None:
    rec = (qp.data.get("quality") or {}).get(slug) or {}
    card.wh_q = json.dumps(rec, ensure_ascii=False)


def _qp_bundle(rows: list[CardProgress], settings: dict) -> _QP:
    store: dict = {}
    for c in rows:
        rec = _q_rec(c)
        if rec:
            store[str(c.word_id)] = rec
    qp = _QP({}, settings, "0")
    qp.data["quality"] = store
    return qp


def _card_sents(w: VocabWord) -> list[dict]:
    m = _parse_meta(w.meta)
    out: list[dict] = []
    for s in (m.get("sentences") or [])[:5]:
        if not isinstance(s, dict):
            continue
        en = (s.get("en") or "").strip()
        if not en:
            continue
        out.append({"en": en, "ru": (s.get("ru") or "").strip()})
    if not out and (w.example or "").strip():
        out.append({"en": w.example.strip(), "ru": (m.get("example_ru") or "").strip()})
    return out


def _pack_wh(w: VocabWord, card: CardProgress, settings: dict, sents: list[dict]) -> WordOut:
    wo = serialize_word(w, card)
    n = len(sents)
    qp, slug = _qp_from_card(card, settings)
    cnt = qeng.counts(qp, slug, n_sents=n)
    wo.sentences = sents
    wo.n_sents = n
    wo.q_filled = int(cnt["filled"])
    wo.q_goal = int(cnt["goal"])
    wo.q_hint = qeng.hint(qp, slug, n_sents=n)
    wo.left_today = qeng.left_today(qp, slug)
    wo.q_by = {k: list(v) for k, v in (cnt.get("by") or {}).items()}
    wo.q_done_keys = sorted(str(x) for x in (cnt.get("done_keys") or []))
    wo.difficulty_n = max(1, min(5, n))
    return wo


DEFAULT_EN_SETTINGS = {
    "tts_rate": 1.0,
    "auto_speak": False,
    "asr": True,
    "self_score": True,
    "current_set": "top-1000",
    "daily_goal": 30,
    "new_per_day": 20,
    "mission_len": 10,
    "reverse_cards": False,
    "xp_to_rank": True,
    "warehouse_passes": 2,
    "quality_goal": 20,
    "quality_daily_cap": 4,
}


class ReviewIn(BaseModel):
    word_id: int
    grade: int = Field(ge=1, le=4)


class AttemptIn(BaseModel):
    word_id: int = 0
    mode: str = Field(default="speaking", pattern="^(speaking|reading|questions|review)$")
    score: int = Field(ge=0, le=100)


class MoveIn(BaseModel):
    word_id: int
    bin: str = Field(pattern="^(inbox|favorite|learned)$")


class KnownIn(BaseModel):
    word_id: int
    known: bool = True
    my_tr: str = ""


class MarkIn(BaseModel):
    """Быстрая сортировка набора: свайп вправо/влево и возврат в основной список."""

    word_id: int = 0
    slug: str = ""
    mark: str = Field(default="", pattern="^(known|unknown|)$")


class EnsureWordIn(BaseModel):
    word: str
    slug: str = ""
    pos: str = ""
    translation: str = ""
    definition: str = ""
    ipa: str = ""
    difficulty: str = ""
    example: str = ""


class WarehouseMoveIn(BaseModel):
    word_id: int
    state: str = Field(pattern="^(shelf|away|done|set)$")


class WarehouseRunIn(BaseModel):
    word_id: int
    avg: float = Field(ge=0, le=100)
    goal: int | None = Field(default=None, ge=1, le=5)


class WarehouseQualityIn(BaseModel):
    word_id: int
    group: str = Field(pattern="^[ABCDE]$")
    score: int = Field(ge=0, le=100)
    si: int | None = None
    self_rated: bool = False


class WarehouseGoalIn(BaseModel):
    word_id: int
    goal: int = Field(ge=1, le=20)


class WarehouseQualityGoalIn(BaseModel):
    word_id: int
    goal: int = Field(ge=5, le=20)


class ListCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class ListWordIn(BaseModel):
    word_id: int


class MissionStartIn(BaseModel):
    mode: str = Field(pattern="^(random|speaking|reading|questions)$")
    set_id: str = "top-3000"
    length: int = Field(default=10, ge=5, le=20)
    source: str = "set"  # set | due | inbox | favorite | list | mistakes | book
    list_id: int | None = None
    single: str | None = None  # одно слово (сканер → миссия)
    speech_ok: bool = True


class SettingsIn(BaseModel):
    tts_rate: float | None = None
    auto_speak: bool | None = None
    asr: bool | None = None
    self_score: bool | None = None
    current_set: str | None = None
    daily_goal: int | None = None
    new_per_day: int | None = None
    mission_len: int | None = None
    reverse_cards: bool | None = None
    xp_to_rank: bool | None = None
    warehouse_passes: int | None = None
    quality_goal: int | None = None
    quality_daily_cap: int | None = None


class FromBookIn(BaseModel):
    text_id: int
    up_to_sentence_id: int = 50
    limit: int = Field(default=20, ge=1, le=100)


_SEED_ROWS_CACHE: dict[int, list[dict]] = {}
_SEED_LOCK = threading.RLock()
_SEED_ROWS_BUILD_LOCK = threading.Lock()


def _iter_seed_rows(limit: int) -> list[dict]:
    """Полные записи словаря (ENGLISH_DATA) + fallback seed."""
    from app.english_vocab import load_raw_words, word_meta

    cached = _SEED_ROWS_CACHE.get(limit)
    if cached is not None:
        return cached
    with _SEED_ROWS_BUILD_LOCK:
        cached = _SEED_ROWS_CACHE.get(limit)
        if cached is not None:
            return cached
        return _build_seed_rows(limit)


def _build_seed_rows(limit: int) -> list[dict]:
    from app.english_vocab import load_raw_words, word_meta

    raw = load_raw_words(limit, include_dev=True)
    rows: list[dict] = []
    for item in raw:
        w = (item.get("word") or "").strip()
        if not w:
            continue
        meta = word_meta(item)
        # example: первое предложение или поле example
        ex = (item.get("example") or "")[:400]
        if not ex and meta.get("sentences"):
            ex = (meta["sentences"][0].get("en") or "")[:400]
        rows.append(
            {
                "word": w,
                "translation": (item.get("ru") or item.get("translation") or "")[:240],
                "example": ex,
                "slug": meta.get("slug") or w.lower(),
                "rank": int(meta.get("rank") or 0),
                "meta": json.dumps(meta, ensure_ascii=False),
            }
        )
    if not rows:
        rows = [
            {
                "word": w,
                "translation": tr,
                "example": ex,
                "slug": w.lower(),
                "rank": i + 1,
                "meta": "{}",
            }
            for i, (w, tr, ex) in enumerate(FALLBACK_SEED)
        ]
    _SEED_ROWS_CACHE[limit] = rows
    return rows


def _seed_vocab(db: Session, limit: int = 20000, batch: int = 400) -> dict[str, int | bool]:
    """Досеять словарь порцией + починить rank/slug у уже вставленных слов.

    Ранний сид мог вставить top-слова с rank=0; повторный insert их пропускал —
    из-за этого S-1000 показывал НАЙДЕНО: 0 при полном словаре.
    """
    limit = max(1, min(int(limit), 20580))
    batch = max(1, min(int(batch), 2000))
    import sys

    # Playwright e2e (CI, не pytest): не грузить 29MB vocab.json на каждый POST /seed.
    e2e = bool(os.environ.get("CI")) and "pytest" not in sys.modules
    with _SEED_LOCK:
        return _seed_vocab_body(db, limit, batch, e2e)


def _seed_vocab_body(db: Session, limit: int, batch: int, e2e: bool) -> dict[str, int | bool]:
    if e2e:
        total = db.query(VocabWord).count()
        if total == 0:
            for i, (w, tr, ex) in enumerate(FALLBACK_SEED):
                db.add(
                    VocabWord(
                        word=w,
                        translation=tr,
                        example=ex,
                        slug=w.lower(),
                        rank=i + 1,
                        meta="{}",
                    )
                )
            try:
                db.commit()
            except IntegrityError:
                db.rollback()
            total = db.query(VocabWord).count()
        return {
            "added": 0,
            "updated": 0,
            "total": total,
            "done": True,
            "target": total,
            "zero_rank": 0,
        }
    # JSON без открытой транзакции — иначе UI съедает QueuePool.
    rows = _iter_seed_rows(20000)
    target = max(limit, 20000)
    total = db.query(VocabWord).count()
    by_src = {r["word"].lower(): r for r in rows}

    n_add = 0
    n_upd = 0

    # 1) Починить порцию rank=0 (частотные слова без ранга)
    zeros = (
        db.query(VocabWord)
        .filter(VocabWord.rank == 0)
        .filter(~VocabWord.slug.like("dev:%"))
        .order_by(VocabWord.id)
        .limit(batch)
        .all()
    )
    for w in zeros:
        src = by_src.get((w.word or "").lower())
        if not src:
            continue
        want = int(src.get("rank") or 0)
        if want <= 0:
            continue
        w.rank = want
        slug = (src.get("slug") or w.word.lower()).strip()
        if slug:
            w.slug = slug
        if (src.get("meta") or "") and (not w.meta or w.meta == "{}"):
            w.meta = src["meta"]
        if (src.get("translation") or "") and not (w.translation or "").strip():
            w.translation = src["translation"]
        n_upd += 1

    # 2) Досев недостающих слов (по курсору total → конец источника)
    if total < len(rows):
        start = min(total, len(rows))
        chunk = rows[start : start + batch]
        words = [r["word"] for r in chunk]
        have = {
            (x or "").lower()
            for (x,) in db.query(VocabWord.word).filter(VocabWord.word.in_(words or ["__none__"])).all()
        }
        for r in chunk:
            key = r["word"].lower()
            if key in have:
                continue
            db.add(
                VocabWord(
                    word=r["word"],
                    translation=r["translation"],
                    example=r["example"],
                    slug=(r.get("slug") or r["word"].lower()).strip(),
                    rank=int(r.get("rank") or 0),
                    meta=r.get("meta") or "",
                )
            )
            n_add += 1
            have.add(key)

    if n_add or n_upd:
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
        total = db.query(VocabWord).count()

    zero_left = (
        db.query(VocabWord)
        .filter(VocabWord.rank == 0)
        .filter(~VocabWord.slug.like("dev:%"))
        .count()
    )
    done = total >= len(rows) and zero_left == 0
    return {
        "added": n_add,
        "updated": n_upd,
        "total": total,
        "done": done,
        "target": target,
        "zero_rank": zero_left,
    }



def _ensure_seeded_for(db: Session, need_rank: int, max_rounds: int = 40, *, need_dev: bool = False) -> None:
    """Досеять словарь, пока набор с лимитом need_rank не заполнен целиком."""
    if os.environ.get("CI"):
        return

    def _full() -> bool:
        have = db.query(VocabWord).filter(VocabWord.rank > 0, VocabWord.rank <= need_rank).count()
        dev_ok = not need_dev or db.query(VocabWord).filter(VocabWord.slug.like("dev:%")).count() > 0
        return have >= need_rank and dev_ok

    if _full():
        return
    with _SEED_LOCK:
        db.expire_all()
        _ensure_seeded_locked(db, need_rank, max_rounds, need_dev)


def _ensure_seeded_locked(db: Session, need_rank: int, max_rounds: int, need_dev: bool) -> None:
    for _ in range(max_rounds):
        have = db.query(VocabWord).filter(VocabWord.rank > 0, VocabWord.rank <= need_rank).count()
        dev_ok = not need_dev or db.query(VocabWord).filter(VocabWord.slug.like("dev:%")).count() > 0
        if have >= need_rank and dev_ok:
            return
        res = _seed_vocab(db, 20000, 2000)
        if res.get("done") or not (res.get("added") or res.get("updated")):
            return


def start_seed_worker() -> None:
    """Фоновый досев полного словаря при старте сервера (свежая БД сразу полная)."""
    import sys

    if "pytest" in sys.modules or os.environ.get("CI"):
        return

    def _run() -> None:
        from app.db import SessionLocal

        db = SessionLocal()
        try:
            # сначала S-3000 (карты/сканер), потом полный словарь — не держать lock на 20k
            _ensure_seeded_for(db, 3000)
            _ensure_seeded_for(db, 20000, need_dev=True)
        except Exception:  # noqa: BLE001 — досев догонят запросы /set и /sets
            db.rollback()
        finally:
            db.close()

    threading.Thread(target=_run, name="vocab-seed", daemon=True).start()

@router.post("/seed")
def seed_vocab(
    db: Session = Depends(get_db),
    limit: int = Query(20000, ge=1, le=21000),
    batch: int = Query(400, ge=1, le=2000),
) -> dict[str, int | bool]:
    return _seed_vocab(db, limit, batch)


@router.get("/words", response_model=list[WordOut])
def list_words(limit: int = 50, offset: int = 0, db: Session = Depends(get_db)) -> list[VocabWord]:
    _ensure_seeded_for(db, 1000)
    return (
        db.query(VocabWord)
        .order_by(VocabWord.id)
        .offset(max(0, offset))
        .limit(max(1, min(limit, 500)))
        .all()
    )


@router.get("/warehouse", response_model=list[WordOut])
def warehouse_due(
    limit: int = 20,
    bin: str = Query("due"),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[VocabWord]:
    """Склад: due | favorite | learned | inbox."""
    _ensure_seeded_for(db, 1000)
    pid = pilot.id if pilot else 0
    limit = max(1, min(limit, 100))

    if bin == "favorite":
        ids = [
            r.word_id
            for r in db.query(CardProgress).filter_by(pilot_id=pid, bin="favorite").limit(limit).all()
        ]
        return db.query(VocabWord).filter(VocabWord.id.in_(ids)).all() if ids else []

    if bin == "learned":
        ids = [
            r.word_id
            for r in db.query(CardProgress)
            .filter(CardProgress.pilot_id == pid, CardProgress.bin == "learned")
            .limit(limit)
            .all()
        ]
        return db.query(VocabWord).filter(VocabWord.id.in_(ids)).all() if ids else []

    if bin == "inbox":
        ids = [
            r.word_id
            for r in db.query(CardProgress).filter_by(pilot_id=pid, bin="inbox").limit(limit).all()
        ]
        if ids:
            return db.query(VocabWord).filter(VocabWord.id.in_(ids)).all()
        seen = {r.word_id for r in db.query(CardProgress).filter_by(pilot_id=pid).all()}
        q = db.query(VocabWord).order_by(VocabWord.id)
        if seen:
            q = q.filter(~VocabWord.id.in_(seen))
        return q.limit(limit).all()

    # due (default)
    due_ids = [
        r.word_id
        for r in db.query(CardProgress)
        .filter(
            CardProgress.pilot_id == pid,
            CardProgress.due <= date.today(),
            CardProgress.bin != "learned",
        )
        .order_by(CardProgress.due)
        .limit(limit)
        .all()
    ]
    if due_ids:
        return db.query(VocabWord).filter(VocabWord.id.in_(due_ids)).all()
    seen = {r.word_id for r in db.query(CardProgress).filter_by(pilot_id=pid).all()}
    q = db.query(VocabWord).order_by(VocabWord.id)
    if seen:
        q = q.filter(~VocabWord.id.in_(seen))
    return q.limit(limit).all()


@router.post("/move")
def move_word(
    body: MoveIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=body.word_id).first()
    if card is None:
        card = CardProgress(pilot_id=pid, word_id=body.word_id, due=date.today())
        db.add(card)
    card.bin = body.bin
    db.commit()
    return {"ok": True, "bin": card.bin}


@router.post("/from-book")
def from_book(
    body: FromBookIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Карточки из сегментов книги: EN слово ← translation как подсказка."""
    import re

    from app.models import Segment
    from app.text_access import require_read

    if pilot is None:
        raise HTTPException(401, "login required")
    require_read(db, pilot, body.text_id)
    segs = (
        db.query(Segment)
        .filter(Segment.text_id == body.text_id, Segment.idx <= body.up_to_sentence_id)
        .order_by(Segment.idx)
        .all()
    )
    added = 0
    word_ids: list[int] = []
    for seg in segs:
        tokens = re.findall(r"[A-Za-z']{3,}", seg.original or "")
        hint = (seg.translation or "")[:240]
        for tok in tokens[:4]:
            w = tok.lower()
            row = db.query(VocabWord).filter_by(word=w).first()
            if row is None:
                row = VocabWord(word=w, translation=hint, example=(seg.original or "")[:400])
                db.add(row)
                db.flush()
                added += 1
            word_ids.append(row.id)
            if len(word_ids) >= body.limit:
                break
        if len(word_ids) >= body.limit:
            break
    pid = pilot.id if pilot else 0
    for wid in word_ids:
        if db.query(CardProgress).filter_by(pilot_id=pid, word_id=wid).first() is None:
            db.add(CardProgress(pilot_id=pid, word_id=wid, due=date.today(), bin="inbox"))
    db.commit()
    return {"added_vocab": added, "cards": len(word_ids), "word_ids": word_ids}


@router.get("/progress")
def english_progress(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    cards = db.query(CardProgress).filter_by(pilot_id=pid).all()
    xp = sum(c.english_xp for c in cards)
    name, thr, nxt = rank_for_xp(xp)
    today = date.today()
    streak = 0
    day_flags: list[bool] = []
    for i in range(14):
        day = today - timedelta(days=13 - i)
        start = datetime.combine(day, datetime.min.time())
        end = datetime.combine(day, datetime.max.time())
        n = (
            db.query(ReviewLog)
            .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= start, ReviewLog.created_at <= end)
            .count()
        )
        day_flags.append(n > 0)
    for i in range(30):
        day = today - timedelta(days=i)
        start = datetime.combine(day, datetime.min.time())
        end = datetime.combine(day, datetime.max.time())
        n = (
            db.query(ReviewLog)
            .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= start, ReviewLog.created_at <= end)
            .count()
        )
        if n == 0:
            if i == 0:
                continue
            break
        streak += 1
    start_t = datetime.combine(today, datetime.min.time())
    end_t = datetime.combine(today, datetime.max.time())
    reviews_today = (
        db.query(ReviewLog)
        .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= start_t, ReviewLog.created_at <= end_t)
        .count()
    )
    xp_today = reviews_today * 3
    daily_goal = 30
    new_per_day = 20
    # грубый уровень по XP (как UI телеметрии)
    level = 1
    lo, hi = 0, 40
    for i, (thr, _) in enumerate(ENGLISH_RANKS):
        if xp >= thr:
            level = i + 1
            lo = thr
            hi = ENGLISH_RANKS[i + 1][0] if i + 1 < len(ENGLISH_RANKS) else thr + 400
    learned = sum(1 for c in cards if c.bin == "learned")
    due = sum(1 for c in cards if c.bin != "learned" and c.due <= date.today())
    return {
        "xp": xp,
        "rank": name,
        "rank_threshold": thr,
        "next_threshold": nxt,
        "favorite": sum(1 for c in cards if c.bin == "favorite"),
        "learned": learned,
        "inbox": sum(1 for c in cards if c.bin == "inbox"),
        "due": due,
        "streak_days": streak,
        "best_streak": max(streak, sum(1 for f in day_flags if f)),
        "day_flags": day_flags,
        "daily_goal": daily_goal,
        "xp_today": xp_today,
        "new_available": new_per_day,
        "level": level,
        "level_lo": lo,
        "level_hi": hi,
        "vocab_total": db.query(VocabWord).count(),
    }


@router.get("/word-of-day")
def word_of_day(db: Session = Depends(get_db)) -> dict:
    _ensure_seeded_for(db, 1000)
    rows = db.query(VocabWord).order_by(VocabWord.id).limit(500).all()
    if not rows:
        return {"id": 0, "word": "—", "translation": "", "example": "", "rank": 0, "pos": "—"}
    idx = date.today().toordinal() % len(rows)
    w = rows[idx]
    return {
        "id": w.id,
        "word": w.word,
        "translation": w.translation,
        "example": w.example,
        "rank": w.id,
        "pos": "NOUN",
    }


@router.get("/log")
def english_log(
    limit: int = 40,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    pid = pilot.id if pilot else 0
    rows = (
        db.query(ReviewLog)
        .filter_by(pilot_id=pid)
        .order_by(ReviewLog.id.desc())
        .limit(max(1, min(limit, 100)))
        .all()
    )
    out = []
    for r in rows:
        w = db.get(VocabWord, r.word_id)
        out.append(
            {
                "id": r.id,
                "word_id": r.word_id,
                "word": w.word if w else "?",
                "grade": r.grade,
                "at": r.created_at.isoformat() if r.created_at else None,
            }
        )
    return out


@router.post("/review")
def review(
    body: ReviewIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=body.word_id).first()
    if card is None:
        card = CardProgress(pilot_id=pid, word_id=body.word_id, due=date.today())
        db.add(card)
        db.flush()
    ease, interval, reps = sm2(card.ease, card.interval, card.reps, body.grade)
    card.ease, card.interval, card.reps = ease, interval, reps
    card.due = date.today() + timedelta(days=max(1, interval) if interval else 1)
    gain = 3 if body.grade >= 3 else 1
    card.english_xp = (card.english_xp or 0) + gain
    if body.grade >= 4 and card.reps >= 3:
        card.bin = "learned"
        word_sort.place(card, "known")
    # Склад: выученное (interval≥21) с примерами → shelf
    if card.interval >= 21 and (card.wh_state or "") not in ("away", "done"):
        meta = _parse_meta(w.meta)
        if meta.get("sentences") or (w.example or "").strip():
            card.wh_state = card.wh_state or "shelf"
    db.add(ReviewLog(pilot_id=pid, word_id=body.word_id, grade=body.grade))
    if pilot is not None:
        pilot.xp += 2
    db.commit()
    return {
        "ease": ease,
        "interval": interval,
        "reps": reps,
        "due": str(card.due),
        "pilot_id": pid,
        "english_xp": card.english_xp,
        "preview_days": interval,
    }


def _record_speech_attempt(
    db: Session, pilot: Pilot | None, word_id: int, mode: str, score: int, checked: bool = False
) -> tuple[bool, int]:
    """One attempt row and XP, shared by /attempt and /asr."""
    pid = pilot.id if pilot else 0
    ok = 1 if score >= 60 else 0
    row = SpeechAttempt(pilot_id=pid, word_id=word_id, mode=mode, score=score, ok=ok)
    row.study_checked = checked       # для журнала: оценку поставил сервер
    db.add(row)
    # XP as desktop scanner speaking: 5 / 3 / 0
    xp = 5 if score >= 85 else (3 if score >= 60 else 0)
    if xp and word_id:
        card = _card(db, pid, word_id)
        card.english_xp = (card.english_xp or 0) + xp
    if xp and pilot is not None:
        pilot.xp += xp
    db.commit()
    return bool(ok), xp


@router.post("/attempt")
def record_attempt(
    body: AttemptIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Desktop progress.record_attempt port: accuracy journal."""
    ok, xp = _record_speech_attempt(db, pilot, body.word_id, body.mode, body.score)
    return {"ok": ok, "score": body.score, "xp": xp}


def _asr_wav(raw: bytes) -> bytes:
    """WAV as-is; phone recordings (m4a/webm) go through ffmpeg when present."""
    if raw[:4] == b"RIFF" and raw[8:12] == b"WAVE":
        return raw
    if not shutil.which('ffmpeg'):
        raise HTTPException(status_code=422, detail="audio needs WAV; ffmpeg not installed")
    try:
        done = subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", "pipe:0",
                "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", "pipe:1",
            ],
            input=raw,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=30,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(status_code=422, detail=f"audio conversion failed: {exc}") from exc
    if done.returncode != 0 or not done.stdout:
        raise HTTPException(status_code=422, detail="audio conversion failed")
    return done.stdout


@router.get("/asr/status")
def english_asr_status(lang: str = "en") -> dict:
    """Доступен ли серверный Vosk (модель + pip vosk) для языка."""
    from app.english_asr import LANGS, asr_status

    if lang not in LANGS:
        raise HTTPException(status_code=400, detail="unknown language")
    return asr_status(lang)


@router.post("/asr")
async def english_asr(
    audio: UploadFile = File(...),
    expected: str = Form(...),
    target_word: str = Form(""),
    mode: str = Form("sentence"),
    word_id: int = Form(0),
    sounds_like: str = Form(""),
    lang: str = Form("en"),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """
    Server ASR for browser and phone. WAV 16-bit PCM is preferred; m4a/webm
    are transcoded with ffmpeg when available. word mode uses score_word,
    sentence mode uses score_best - same scoring as the desktop service.
    """
    from app import lang_score
    from app.english_asr import LANGS, asr_status, recognize_wav
    from app.english_score import score_best, score_word, tokens, verdict, word_forms

    if lang not in LANGS:
        raise HTTPException(status_code=400, detail="unknown language")
    st = asr_status(lang)
    if not st.get("ok"):
        raise HTTPException(status_code=503, detail=st.get("reason") or "asr unavailable")

    raw = await audio.read()
    if not raw or len(raw) < 44:
        raise HTTPException(status_code=400, detail="empty audio")
    if len(raw) > 12_000_000:
        raise HTTPException(status_code=413, detail="audio too large")

    try:
        wav = _asr_wav(raw)
        alts = await run_in_threadpool(recognize_wav, wav, lang)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=422, detail=f"recognize failed: {exc}") from exc

    target = target_word.strip() or None
    if lang != "en":
        if mode == "word":
            score, heard = lang_score.score_word(expected, alts, lang)
            marks = [(expected.strip(), score >= 80)]
        else:
            score, marks, heard = lang_score.score_best(expected, alts, lang)
    elif mode == "word":
        forms = word_forms(expected.strip())
        heard = next((a for a in alts if any(t in forms for t in tokens(a))), alts[0] if alts else "")
        like = [s.strip() for s in sounds_like.split(',') if s.strip()]
        score = score_word(expected.strip(), alts, like)
        marks = [(expected.strip(), score >= 80)]
    else:
        score, marks, heard = score_best(expected, alts, target)

    label, color = verdict(score)
    if lang == "en":
        _record_speech_attempt(db, pilot, word_id, 'speaking', score, checked=True)
    elif pilot is not None:
        # Карточка и точность в `english_*` — только английские: здесь опыт пилота и общий журнал.
        pilot.xp += 5 if score >= 85 else (3 if score >= 60 else 0)
        study_log.add(db, pilot.id, section="speaking", lang=lang, score=score, ok=score >= 60, checked=True)
        db.commit()
    return {
        "ok": True,
        "engine": "vosk-server",
        "lang": lang,
        "mode": mode,
        "passed": score >= 80,
        "need": 80,
        "transcript": heard,
        "alternatives": alts,
        "score": score,
        "marks": [{"word": w, "ok": ok} for w, ok in marks],
        "error": None if heard else ("no-words" if not alts else "empty"),
        "verdict": label,
        "color": color,
        "xp": 5 if score >= 85 else (3 if score >= 60 else 0),
    }


def _card(db: Session, pid: int, word_id: int) -> CardProgress:
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=word_id).first()
    if card is None:
        card = CardProgress(pilot_id=pid, word_id=word_id, due=date.today())
        db.add(card)
        db.flush()
    return card


def _settings(db: Session, pid: int) -> dict:
    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    data = dict(DEFAULT_EN_SETTINGS)
    if row and (row.data or "").strip():
        try:
            data.update(json.loads(row.data))
        except json.JSONDecodeError:
            pass
    return data


# Частотные наборы — отдельная цепочка: каждый следующий требует 80% предыдущего.
# CEFR-уровни здесь не участвуют; разработчику (DEV_PILOTS) всё открыто сразу.
FREQUENCY_SET_CHAIN = ("top-1000", "top-3000", "top-10000", "top-20000", "dev-interview")


def _frequency_set_progress(db: Session, pid: int, developer: bool = False) -> dict[str, dict]:
    """Процент выученного в наборе и цепочка замков по 80% предыдущего набора."""
    from app.english_vocab import SET_LIMIT, THEMATIC_SETS

    known_ids = {
        c.word_id
        for c in db.query(CardProgress).filter_by(pilot_id=pid or 0).all()
        if c.known or c.bin == "learned" or c.interval >= 21
    }
    progress: dict[str, dict] = {}
    prev_id = None
    prev_ok = True
    prev_pct = 0
    for sid in FREQUENCY_SET_CHAIN:
        if sid in THEMATIC_SETS:
            rows = db.query(VocabWord).filter(
                (VocabWord.slug.like("dev:%"))
                | (VocabWord.slug.like("dev-%"))
                | (VocabWord.word.ilike("dev:%"))
            )
            counted = rows.count()
            total = counted or max(1, int(SET_LIMIT.get(sid) or 0) or 579)
            known = sum(1 for w in rows.limit(2000).all() if w.id in known_ids) if counted else 0
        else:
            lim = int(SET_LIMIT.get(sid) or 0)
            counted = db.query(VocabWord).filter(VocabWord.rank > 0, VocabWord.rank <= lim).count()
            total = lim if counted < lim else counted
            known = (
                db.query(VocabWord)
                .filter(VocabWord.rank > 0, VocabWord.rank <= lim, VocabWord.id.in_(known_ids or [-1]))
                .count()
                if known_ids
                else 0
            )
        pct = int(100 * known / total) if total else 0
        unlocked = bool(prev_ok or developer)
        hint = ""
        if prev_id and not unlocked:
            hint = (
                f"{sid} откроется, когда пройдёшь {packs.UNLOCK_PCT}% набора {prev_id} "
                f"(сейчас {prev_pct}%)"
            )
        progress[sid] = {
            "prev": prev_id,
            "total": total,
            "known": known,
            "pct": pct,
            "unlocked": unlocked,
            "hint": hint,
        }
        prev_ok = unlocked and pct >= packs.UNLOCK_PCT
        prev_id = sid
        prev_pct = pct
    return progress


def _set_access(progress: dict[str, dict], set_id: str, developer: bool) -> dict:
    """Замок набора решает сервер: цепочка частотных наборов, не CEFR."""
    row = progress.get(set_id) or {}
    unlocked = True if developer else bool(row.get("unlocked"))
    return {
        "prev": row.get("prev"),
        "unlocked": unlocked,
        "hint": "" if unlocked else (row.get("hint") or "set locked"),
    }


@router.get("/sets")
def list_sets(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> list[dict]:
    from app.english_vocab import SET_LIMIT, in_set, sets_catalog

    _ensure_seeded_for(db, max(SET_LIMIT.values()), need_dev=True)
    pid = pilot.id if pilot else 0
    dev = is_developer(pilot)
    progress = _frequency_set_progress(db, pid, dev)
    out = []
    for s in sets_catalog():
        sid = s["id"]
        row = progress.get(sid) or {}
        out.append({
            **s,
            "total": row.get("total", s.get("limit", 0)),
            "known": row.get("known", 0),
            "pct": row.get("pct", 0),
            **_set_access(progress, sid, dev),
        })
    return out


@router.get("/lookup")
def lookup_word(
    q: str = Query(..., min_length=1),
    set_id: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> WordOut:
    """Обычный английский case != SQL CASE из S-DEV (slug dev:case)."""
    from app.english_vocab import THEMATIC_SETS

    _ensure_seeded_for(db, 500)
    needle = q.strip().lower()
    want_dev = (set_id in THEMATIC_SETS) or needle.startswith("dev:") or needle.startswith("dev-")
    w = None
    if needle:
        w = db.query(VocabWord).filter(VocabWord.slug == needle).first()
        if w is not None and not want_dev and str(w.slug or "").startswith("dev:"):
            w = None
    if w is None and want_dev:
        slug = needle if needle.startswith("dev:") else f"dev:{needle}"
        w = db.query(VocabWord).filter(VocabWord.slug == slug).first()
    if w is None:
        qn = db.query(VocabWord).filter(func.lower(VocabWord.word) == needle)
        if not want_dev:
            qn = qn.filter(~VocabWord.slug.like("dev:%"))
        w = qn.order_by(VocabWord.rank.asc()).first()
    packed = None if want_dev else packs.find_cefr_word(needle)
    if w is None and packed:
        w = _ensure_vocab_from_pack(db, packed)
        if w is not None and str(w.slug or "").startswith("dev:"):
            # омоним SQL CASE / IT: не подменяем английский смысл
            pid = pilot.id if pilot else 0
            card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=w.id).first()
            base = serialize_word(w, card)
            sents = packed.get("sentences") or []
            ex = ""
            if sents and isinstance(sents[0], dict):
                ex = str(sents[0].get("en") or "")
            return base.model_copy(update={
                "word": packed.get("word") or base.word,
                "translation": packed.get("ru") or base.translation,
                "definition": packed.get("definition") or "",
                "ipa": packed.get("ipa") or "",
                "pos": packed.get("pos") or base.pos,
                "example": ex,
                "example_ru": (sents[0].get("ru") if sents and isinstance(sents[0], dict) else "") or "",
                "sentences": sents,
                "slug": packed.get("slug") or needle,
                "rank": int(packed.get("cefr_order") or 0) + 1,
                "difficulty": packed.get("difficulty") or base.difficulty,
            })
    if w is None:
        pref = db.query(VocabWord).filter(VocabWord.word.ilike(f"{needle}%"))
        if not want_dev:
            pref = pref.filter(~VocabWord.slug.like("dev:%"))
        w = pref.order_by(VocabWord.rank.asc()).first()
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=w.id).first()
    return serialize_word(w, card)


class ScanResponse(BaseModel):
    word: WordOut
    neighbors: list[str] = []
    lists: list[dict] = []


@router.get("/scan", response_model=ScanResponse)
def scan_word(
    q: str = Query(..., min_length=1),
    set: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> ScanResponse:
    """ScannerPage compact parity: word + neighbors + user lists."""
    from app.english_vocab import THEMATIC_SETS

    _ensure_seeded_for(db, 500)
    needle = q.strip().lower()
    want_dev = (set in THEMATIC_SETS) or needle.startswith("dev:") or needle.startswith("dev-")
    w = None
    if needle:
        w = db.query(VocabWord).filter(VocabWord.slug == needle).first()
        if w is not None and not want_dev and str(w.slug or "").startswith("dev:"):
            w = None
    if w is None and want_dev:
        slug = needle if needle.startswith("dev:") else f"dev:{needle}"
        w = db.query(VocabWord).filter(VocabWord.slug == slug).first()
    if w is None:
        qn = db.query(VocabWord).filter(func.lower(VocabWord.word) == needle)
        if not want_dev:
            qn = qn.filter(~VocabWord.slug.like("dev:%"))
        w = qn.order_by(VocabWord.rank.asc()).first()
    packed = None if want_dev else packs.find_cefr_word(needle)
    if w is None and packed:
        w = _ensure_vocab_from_pack(db, packed)
        if w is not None and str(w.slug or "").startswith("dev:"):
            pid = pilot.id if pilot else 0
            card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=w.id).first()
            base = serialize_word(w, card)
            sents = packed.get("sentences") or []
            ex = ""
            if sents and isinstance(sents[0], dict):
                ex = str(sents[0].get("en") or "")
            word_out = base.model_copy(update={
                "word": packed.get("word") or base.word,
                "translation": packed.get("ru") or base.translation,
                "definition": packed.get("definition") or "",
                "ipa": packed.get("ipa") or "",
                "pos": packed.get("pos") or base.pos,
                "example": ex,
                "example_ru": (sents[0].get("ru") if sents and isinstance(sents[0], dict) else "") or "",
                "sentences": sents,
                "slug": packed.get("slug") or needle,
                "rank": int(packed.get("cefr_order") or 0) + 1,
                "difficulty": packed.get("difficulty") or base.difficulty,
            })
            neighbors = []
            lists = []
            if pilot:
                lists = db.query(EnglishList.id, EnglishList.name).filter_by(pilot_id=pilot.id).all()
                lists = [{"id": l.id, "name": l.name} for l in lists]
            return ScanResponse(word=word_out, neighbors=neighbors, lists=lists)
    if w is None:
        pref = db.query(VocabWord).filter(VocabWord.word.ilike(f"{needle}%"))
        if not want_dev:
            pref = pref.filter(~VocabWord.slug.like("dev:%"))
        w = pref.order_by(VocabWord.rank.asc()).first()
    if w is None:
        raise HTTPException(404, "word not found")

    pid = pilot.id if pilot else 0
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=w.id).first()
    word_out = serialize_word(w, card)

    # Neighbors: previous/next word in the same set (by rank)
    neighbors = []
    if set and set in THEMATIC_SETS:
        set_words = db.query(VocabWord.word).filter(VocabWord.slug.like("dev:%")).order_by(VocabWord.rank).all()
        words_list = [sw.word for sw in set_words]
        try:
            idx = words_list.index(w.word)
            if idx > 0:
                neighbors.append(words_list[idx - 1])
            if idx < len(words_list) - 1:
                neighbors.append(words_list[idx + 1])
        except ValueError:
            pass

    # User lists for "add to list" dropdown
    lists = []
    if pilot:
        lists = db.query(EnglishList.id, EnglishList.name).filter_by(pilot_id=pilot.id).all()
        lists = [{"id": l.id, "name": l.name} for l in lists]

    return ScanResponse(word=word_out, neighbors=neighbors, lists=lists)


@router.get("/words/{word_id}", response_model=WordOut)
def get_word(
    word_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> WordOut:
    w = db.get(VocabWord, word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = db.query(CardProgress).filter_by(pilot_id=pid, word_id=word_id).first()
    return serialize_word(w, card)


_POS_MAIN = ("noun", "verb", "adjective", "adverb", "pronoun", "preposition", "conjunction")


def _meta_text(key: str):
    """Поле из JSON `vocab_words.meta`. Пустая строка не ломает cast."""
    from app.db import engine

    raw = func.nullif(VocabWord.meta, "")
    if engine.dialect.name == "postgresql":
        from sqlalchemy import cast
        from sqlalchemy.dialects.postgresql import JSONB

        return cast(raw, JSONB).op("->>")(key)
    return func.json_extract(raw, f"$.{key}")


def _mark_where(mark: str):
    """Условие быстрой сортировки. Слово, отмеченное в сканере (known), считается «знаю»."""
    if mark == "known":
        return or_(
            CardProgress.mark == "known",
            and_(
                or_(CardProgress.mark.is_(None), CardProgress.mark == ""),
                CardProgress.known == 1,
            ),
        )
    if mark == "unknown":
        return CardProgress.mark == "unknown"
    # main: ещё не сортировали (ни «знаю», ни «не знаю»)
    return or_(
        CardProgress.id.is_(None),
        and_(
            or_(CardProgress.mark.is_(None), CardProgress.mark == ""),
            CardProgress.known == 0,
        ),
    )


def _set_word_query(
    db: Session,
    set_id: str,
    q: str,
    pos: str,
    difficulty: str,
    status: str,
    length: str,
    pid: int,
    mark: str = "",
):
    """Фильтры набора в SQL. Случайная сортировка применяется к id отдельно."""
    from app.english_vocab import SET_LIMIT, THEMATIC_SETS

    query = db.query(VocabWord)
    if set_id in THEMATIC_SETS:
        query = query.filter(VocabWord.slug.like("dev:%"))
    else:
        lim = SET_LIMIT.get(set_id, 3000)
        query = query.filter(VocabWord.rank > 0, VocabWord.rank <= lim)
    if q.strip():
        query = query.filter(VocabWord.word.ilike(f"%{q.strip().lower()}%"))

    n = func.length(VocabWord.word)
    if length == "short":
        query = query.filter(n <= 4)
    elif length == "mid":
        query = query.filter(and_(n >= 5, n <= 7))
    elif length == "long":
        query = query.filter(n >= 8)

    pos_expr = func.lower(_meta_text("pos"))
    if pos and pos != "all":
        if pos == "other":
            query = query.filter(or_(pos_expr.is_(None), pos_expr == "", pos_expr.notin_(_POS_MAIN)))
        else:
            query = query.filter(pos_expr == pos)

    diff_expr = func.lower(_meta_text("difficulty"))
    if difficulty and difficulty != "all":
        query = query.filter(diff_expr == difficulty)

    card_on = and_(CardProgress.word_id == VocabWord.id, CardProgress.pilot_id == pid)
    joined = False
    if status == "known":
        query = query.join(CardProgress, card_on).filter(CardProgress.known == 1)
        joined = True
    elif status == "unknown":
        query = query.outerjoin(CardProgress, card_on).filter(
            or_(CardProgress.id.is_(None), CardProgress.known == 0)
        )
        joined = True
    elif status == "review":
        query = query.join(CardProgress, card_on).filter(CardProgress.known == 0)
        joined = True

    if mark in ("main", "known", "unknown"):
        # Одна связка с карточкой на запрос: второй join SQLAlchemy не переживёт.
        if not joined:
            query = query.outerjoin(CardProgress, card_on)
        query = query.filter(_mark_where(mark))
    return query



def _ordered_set_page(
    query,
    sort: str,
    seed: int,
    offset: int,
    limit: int,
    db: Session,
    worked_ids: set[int] | None = None,
    returned_last: bool = False,
) -> tuple[int, list[VocabWord]]:
    """`returned_last` — слова, возвращённые из «Знаю / Не знаю», идут в конец в порядке возврата."""
    back = func.coalesce(CardProgress.returned_at, 0)
    if sort == "random":
        if returned_last:
            pairs = [(i, int(at or 0)) for i, at in query.with_entities(VocabWord.id, back).order_by(VocabWord.id)]
            random.Random(max(1, int(seed) or 1)).shuffle(pairs)
            ids = [i for i, _at in sorted(pairs, key=lambda p: p[1])]
        else:
            ids = [row[0] for row in query.with_entities(VocabWord.id).all()]
            random.Random(max(1, int(seed) or 1)).shuffle(ids)
        page_ids = ids[offset : offset + limit]
        if not page_ids:
            return len(ids), []
        by_id = {w.id: w for w in db.query(VocabWord).filter(VocabWord.id.in_(page_ids)).all()}
        return len(ids), [by_id[i] for i in page_ids if i in by_id]

    total = query.count()
    diff_expr = func.lower(_meta_text("difficulty"))
    diff_rank = case((diff_expr == "easy", 0), (diff_expr == "tricky", 2), else_=1)
    if returned_last:
        query = query.order_by(back)
    if sort == "alpha":
        query = query.order_by(func.lower(VocabWord.word), VocabWord.id)
    elif sort == "difficulty":
        query = query.order_by(diff_rank, VocabWord.rank, VocabWord.id)
    elif sort == "todo":
        # Непроработанные слова первыми; внутри группы — частотный порядок.
        done = case((VocabWord.id.in_(worked_ids or ()), 1), else_=0)
        query = query.order_by(done, VocabWord.rank, VocabWord.id)
    else:
        query = query.order_by(VocabWord.rank, VocabWord.id)
    return total, query.offset(offset).limit(limit).all()


@router.get("/set/{set_id}")
def words_in_set(
    set_id: str,
    limit: int = 60,
    offset: int = 0,
    q: str = "",
    pos: str = "",
    difficulty: str = "",
    status: str = "all",
    length: str = "all",
    sort: str = "todo",
    seed: int = 1,
    mark: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Фильтры как desktop vocab.filtered — до пагинации, страница в SQL.

    `mark` — быстрая сортировка мобильного клиента: main | known | unknown.
    Пустой параметр (веб) — прежнее поведение со статусами.
    """
    from app.english_vocab import SET_LIMIT, THEMATIC_SETS

    dev = is_developer(pilot)
    pid = pilot.id if pilot else 0
    access = _set_access(_frequency_set_progress(db, pid, dev), set_id, dev)
    if not access["unlocked"]:
        raise HTTPException(403, access["hint"] or "set locked")

    if set_id in THEMATIC_SETS:
        if db.query(VocabWord).filter(VocabWord.slug.like("dev:%")).count() == 0:
            _ensure_seeded_for(db, 20000, need_dev=True)
    else:
        _ensure_seeded_for(db, SET_LIMIT.get(set_id, 3000))
    limit = max(1, min(limit, 120))
    offset = max(0, offset)
    status_n = (status or "all").lower()
    length_n = (length or "all").lower()
    sort_n = (sort or "freq").lower()
    mark_n = (mark or "").lower()
    if mark_n not in ("main", "known", "unknown"):
        mark_n = ""
    query = _set_word_query(
        db,
        set_id,
        q,
        (pos or "").strip().lower(),
        (difficulty or "").strip().lower(),
        status_n,
        length_n,
        pid,
        mark_n,
    )
    worked_words = course.worked_keys(db, pid, "en", "word")
    worked_ids = {int(k[2:]) for k in worked_words if k.startswith("w:") and k[2:].isdigit()}
    total, rows = _ordered_set_page(
        query, sort_n, seed, offset, limit, db, worked_ids, returned_last=mark_n == "main")
    ids = [r.id for r in rows]
    cards = {}
    if pid and ids:
        cards = {
            c.word_id: c
            for c in db.query(CardProgress)
            .filter(CardProgress.pilot_id == pid, CardProgress.word_id.in_(ids))
            .all()
        }
    page = [serialize_word(r, cards.get(r.id)) for r in rows]
    for row in page:
        row.worked = row.id in worked_ids
    out = {"set_id": set_id, "total": total, "offset": offset, "items": page, **access}
    if mark_n:
        # Счётчики плиток «Слова / Знаю / Не знаю» — по тем же фильтрам, что и список.
        base = dict(
            set_id=set_id,
            q=q,
            pos=(pos or "").strip().lower(),
            difficulty=(difficulty or "").strip().lower(),
            status=status_n,
            length=length_n,
            pid=pid,
        )
        out["marks"] = {
            name: _set_word_query(db, mark=name, **base).count()
            for name in ("main", "known", "unknown")
        }
        out["mark"] = mark_n
    return out


@router.post("/mark")
def set_mark(
    body: MarkIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Быстрая сортировка набора свайпом: known | unknown | "" (вернуть в основной).

    Метка живёт в карточке слова рядом с галочкой сканера: `mark` — где лежит слово,
    `known` — старая отметка «знаю». Возврат в основной список снимает обе.
    """
    w = db.get(VocabWord, body.word_id) if body.word_id else None
    if w is None and body.slug.strip():
        needle = body.slug.strip().lower()
        w = db.query(VocabWord).filter(func.lower(VocabWord.slug) == needle).first()
        if w is None:
            w = db.query(VocabWord).filter(func.lower(VocabWord.word) == needle).first()
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, w.id)
    word_sort.place(card, body.mark)
    db.commit()
    return {"ok": True, "word_id": w.id, "mark": card.mark, "known": bool(card.known)}


@router.post("/known")
def mark_known(
    body: KnownIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    if bool(body.known) != (word_sort.mark_of(card) == "known"):
        word_sort.place(card, "known" if body.known else "")
    if body.my_tr.strip():
        card.my_tr = body.my_tr.strip()[:240]
    meta = _parse_meta(w.meta)
    if body.known and (meta.get("sentences") or (w.example or "").strip()):
        if (card.wh_state or "") not in ("away", "done"):
            card.wh_state = "shelf"
    db.commit()
    return {"ok": True, "known": bool(card.known), "wh_state": card.wh_state}


class WordIdIn(BaseModel):
    word_id: int


class MyTrIn(BaseModel):
    word_id: int
    my_tr: str = ""


@router.post("/word/my-tr")
def word_my_tr(
    body: MyTrIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """«Мой перевод» в сканере — Progress.set_my_tr на десктопе; пустая строка убирает свой перевод."""
    if db.get(VocabWord, body.word_id) is None:
        raise HTTPException(404, "word not found")
    card = _card(db, pilot.id if pilot else 0, body.word_id)
    card.my_tr = body.my_tr.strip()[:240]
    db.commit()
    return {"ok": True, "my_tr": card.my_tr}


@router.post("/word/to-review")
def word_to_review(
    body: WordIdIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """«В проверку» в сканере: завести карточку слова, как Progress.add_card на десктопе."""
    if db.get(VocabWord, body.word_id) is None:
        raise HTTPException(404, "word not found")
    card = _card(db, pilot.id if pilot else 0, body.word_id)
    if not card.reps:
        card.due = date.today()
    db.commit()
    return {"ok": True}


@router.get("/warehouse/cards")
def warehouse_cards(
    state: str = Query("shelf"),
    diff: int | None = Query(None),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Склад: shelf | away | done | today. Качество — слоты как на десктопе."""
    if state not in ("shelf", "away", "done", "today"):
        raise HTTPException(400, "state must be shelf|away|done|today")
    pid = pilot.id if pilot else 0
    settings = _settings(db, pid)
    rows = (
        db.query(CardProgress)
        .filter(CardProgress.pilot_id == pid)
        .limit(800)
        .all()
    )
    ids = [c.word_id for c in rows]
    words = {w.id: w for w in db.query(VocabWord).filter(VocabWord.id.in_(ids)).all()} if ids else {}
    shelf: list[WordOut] = []
    away: list[WordOut] = []
    done: list[WordOut] = []
    dirty = False
    for c in rows:
        w = words.get(c.word_id)
        if w is None:
            continue
        sents = _card_sents(w)
        if not sents:
            continue
        st = (c.wh_state or "")
        # «В набор»: слово снова в списке набора, на склад само не возвращается.
        if st == "set":
            continue
        qp, slug = _qp_from_card(c, settings)
        complete = qeng.is_complete(qp, slug, n_sents=len(sents))
        if complete and st not in ("away", "done"):
            avg = qeng.average_score(qp, slug)
            c.wh_state = "done"
            c.wh_avg = avg
            c.wh_stars = _stars_for_avg(avg)
            st = "done"
            dirty = True
        pack = _pack_wh(w, c, settings, sents)
        if st == "away":
            away.append(pack)
        elif st == "done":
            done.append(pack)
        elif c.known or (c.interval or 0) >= 21:
            if not complete:
                shelf.append(pack)
    if dirty:
        db.commit()
    bundle = _qp_bundle(rows, settings)
    due_ids = set(qeng.due_today(bundle, [str(c.word_id) for c in rows]))
    today = [x for x in (shelf + away) if str(x.id) in due_ids]
    pool = {"shelf": shelf, "away": away, "done": done, "today": today}[state]
    if diff in (1, 2, 3):
        if state == "done":
            pool = [x for x in pool if int(x.wh_stars or 0) == diff]
        else:
            pool = [x for x in pool if int(x.difficulty_n or 0) == diff]
    if state == "done":
        pool.sort(key=lambda x: (-(x.wh_stars or 0), -(x.wh_avg or 0), x.rank or 0))
    else:
        pool.sort(key=lambda x: (x.difficulty_n or 0, x.rank or 0, (x.word or "").lower()))
    cap = qeng.daily_cap(_QP({}, settings, "0"))
    return {
        "cards": pool,
        "counts": {
            "shelf": len(shelf),
            "away": len(away),
            "done": len(done),
            "today": len(today),
        },
        "cap": cap,
    }


@router.post("/warehouse/move")
def warehouse_move(
    body: WarehouseMoveIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    prev = (card.wh_state or "")
    if body.state == "shelf":
        card.wh_state = "shelf"
        card.wh_runs = 0
        card.wh_stars = 0
        card.wh_avg = 0
        word_sort.place(card, "known")
        if prev == "done":
            settings = _settings(db, pid)
            qp, slug = _qp_from_card(card, settings)
            if qeng.get(qp, slug):
                qeng.reset(qp, slug)
                _q_flush(card, qp, slug)
    elif body.state == "away":
        card.wh_state = "away"
        card.known = 0
        card.due = date.today()
    elif body.state == "set":
        card.wh_state = "set"
        word_sort.place(card, "")
    else:
        card.wh_state = "done"
    db.commit()
    return {"ok": True, "state": card.wh_state}



class WarehouseAttemptIn(BaseModel):
    word_id: int
    key: int = Field(ge=-1, le=2)  # -1 = слово, 0..2 = предложение
    score: int = Field(ge=0, le=100)

class WarehouseSelectIn(BaseModel):
    word_id: int
    sel: list[bool]

@router.post("/warehouse/attempt")
def warehouse_attempt(
    body: WarehouseAttemptIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Попытка по слову (key=-1) или предложению (key=0..2) — порт pages_warehouse.on_speech.

    Балл — автоматическая оценка распознанной речи (score_word / score_sentence).
    Совпадение ≥ FLIP_OK (80%) — задание закрыто; прогон засчитывается сам (finish_pass).
    """
    from app import english_warehouse as whm
    from app.english_score import verdict

    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    n = min(whm.MAX_DIFF, len(_parse_meta(w.meta).get("sentences") or []))
    if body.key >= n:
        raise HTTPException(400, "bad sentence index")
    st = whm.load_state(card.wh_run)
    sel = whm.selection(st, n)
    if not card.wh_goal:
        card.wh_goal = int(_settings(db, pid).get("warehouse_passes") or whm.DEFAULT_PASSES)
    if card.wh_state in ("", "away") and card.known:
        card.wh_state = "shelf"
    slug = (w.slug or w.word).lower()
    scores = whm.current_scores(st)
    score = int(body.score)
    scores[body.key] = max(scores.get(body.key, 0), score)
    ok = score >= whm.FLIP_OK
    xp = 0
    if True:  # десктоп пишет и слово (si=-1), и предложения
        xp += whm.record_sentence(st, slug, body.key, score, ok=ok, today=date.today().isoformat())
        db.add(SpeechAttempt(pilot_id=pid, word_id=body.word_id, mode="warehouse", score=score, ok=1 if ok else 0))
    next_key = body.key
    res: dict = {"status": "incomplete"}
    if ok:
        next_key = whm.next_active(scores, sel, body.key)
        res = whm.finish_pass(card, st, slug, scores, sel, int(card.wh_goal or 2))
        if res["status"] in ("weak", "pass", "cleared"):
            scores = {}
            if res["status"] != "cleared":
                next_key = whm.WORD_KEY
        xp += int(res.get("xp") or 0)
    else:
        whm.save_current(st, scores)
    if xp:
        card.english_xp = (card.english_xp or 0) + xp
        if pilot is not None:
            pilot.xp += xp
    card.wh_run = whm.dump_state(st)
    db.commit()
    label, color = verdict(score)
    return {
        "score": score, "ok": ok, "need": whm.FLIP_OK, "verdict": label, "color": color,
        "xp": xp, "next_key": next_key, "scores": {str(k): v for k, v in scores.items()},
        "sel": sel, "runs": card.wh_runs, "goal": int(card.wh_goal or 2), "state": card.wh_state,
        "stars": int(card.wh_stars or 0), "avg": float(card.wh_avg or 0), **{"result": res},
    }

@router.post("/warehouse/select")
def warehouse_select(
    body: WarehouseSelectIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Отметка предложений для прогона (хотя бы одно остаётся)."""
    from app import english_warehouse as whm

    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    n = min(whm.MAX_DIFF, len(_parse_meta(w.meta).get("sentences") or []))
    st = whm.load_state(card.wh_run)
    sel = (list(body.sel) + [False] * n)[:n]
    sel = whm.set_selection(st, sel) if n else []
    card.wh_run = whm.dump_state(st)
    db.commit()
    return {"sel": sel}

@router.post("/warehouse/quality")
def warehouse_quality(
    body: WarehouseQualityIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Зачесть слот качества (A слово / B чтение / C перевод / D аудио / E своё)."""
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    sents = _card_sents(w)
    if not sents:
        raise HTTPException(400, "no sentences")
    settings = _settings(db, pid)
    qp, slug = _qp_from_card(card, settings)
    n = len(sents)
    qeng.ensure(qp, slug, n_sents=n)
    res, key = qeng.auto(
        qp, slug, body.group, body.score,
        si=body.si, self_rated=body.self_rated, n_sents=n,
    )
    _q_flush(card, qp, slug)
    cnt = qeng.counts(qp, slug, n_sents=n)
    complete = False
    if qeng.is_complete(qp, slug, n_sents=n) and (card.wh_state or "") != "done":
        avg = qeng.average_score(qp, slug)
        card.wh_avg = avg
        card.wh_stars = _stars_for_avg(avg)
        card.wh_state = "done"
        card.english_xp = (card.english_xp or 0) + (10 if card.wh_stars >= 2 else 5)
        complete = True
    elif (card.wh_state or "") not in ("away", "done"):
        card.wh_state = card.wh_state or "shelf"
    db.commit()
    need = None
    if res == "low" and key:
        sm = qeng.slot_map("word", n)
        need = int((sm.get(key) or {}).get("threshold") or 0)
    return {
        "ok": True,
        "result": res,
        "key": key,
        "need": need,
        "filled": int(cnt["filled"]),
        "goal": int(cnt["goal"]),
        "hint": qeng.hint(qp, slug, n_sents=n),
        "by": {k: list(v) for k, v in (cnt.get("by") or {}).items()},
        "done_keys": sorted(str(x) for x in (cnt.get("done_keys") or [])),
        "left_today": qeng.left_today(qp, slug),
        "complete": complete,
        "stars": int(card.wh_stars or 0),
        "avg": float(card.wh_avg or 0),
        "state": card.wh_state,
        "cap": qeng.daily_cap(qp),
    }


@router.post("/warehouse/quality/goal")
def warehouse_quality_goal(
    body: WarehouseQualityGoalIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Число качественных повторений на карточке склада: 5/10/15/20 как на десктопе."""
    w = db.get(VocabWord, body.word_id)
    if w is None:
        raise HTTPException(404, "word not found")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    settings = _settings(db, pid)
    qp, slug = _qp_from_card(card, settings)
    goal = qeng.set_goal(qp, slug, body.goal, n_sents=len(_card_sents(w)))
    _q_flush(card, qp, slug)
    db.commit()
    cnt = qeng.counts(qp, slug, n_sents=len(_card_sents(w)))
    return {
        "ok": True,
        "goal": goal,
        "filled": int(cnt["filled"]),
        "hint": qeng.hint(qp, slug, n_sents=len(_card_sents(w))),
        "complete": bool(qeng.is_complete(qp, slug, n_sents=len(_card_sents(w)))),
    }


@router.post("/warehouse/goal")
def warehouse_goal(
    body: WarehouseGoalIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """set_run_goal: число прогонов 1/2/3/5."""
    from app import english_warehouse as whm

    if body.goal not in whm.PASS_CHOICES:
        raise HTTPException(400, "goal must be one of 1,2,3,5")
    pid = pilot.id if pilot else 0
    card = _card(db, pid, body.word_id)
    card.wh_goal = max(1, min(5, body.goal))
    db.commit()
    return {"goal": card.wh_goal}



def _cefr_level_for_set(set_id: str) -> str:
    """cefr-a1 / cefr-b1-1 -> A1 / B1.1; иначе пустая строка."""
    sid = (set_id or "").lower()
    if not sid.startswith("cefr-"):
        return ""
    for lv, _t, _d in packs.LEVELS:
        if sid == "cefr-" + lv.lower().replace(".", "-"):
            return lv
    return ""


@router.post("/missions/start")
def mission_start(
    body: MissionStartIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    from app.english_tasks import MODES, TaskFactory
    from app.english_vocab import SET_LIMIT, THEMATIC_SETS

    _ensure_seeded_for(db, 500)
    pid = pilot.id if pilot else 0
    words_orm: list[VocabWord] = []
    if body.single:
        q = body.single.strip().lower()
        one = (
            db.query(VocabWord)
            .filter((VocabWord.word == q) | (VocabWord.slug == q) | (VocabWord.word.ilike(q)))
            .first()
        )
        words_orm = [one] if one else []
    elif body.source == "due":
        ids = [
            c.word_id
            for c in db.query(CardProgress)
            .filter(CardProgress.pilot_id == pid, CardProgress.due <= date.today(), CardProgress.bin != "learned")
            .limit(body.length * 2)
            .all()
        ]
        words_orm = db.query(VocabWord).filter(VocabWord.id.in_(ids or [-1])).all() if ids else []
    elif body.source == "favorite":
        ids = [c.word_id for c in db.query(CardProgress).filter_by(pilot_id=pid, bin="favorite").limit(40).all()]
        words_orm = db.query(VocabWord).filter(VocabWord.id.in_(ids or [-1])).all() if ids else []
    elif body.source == "inbox":
        ids = [c.word_id for c in db.query(CardProgress).filter_by(pilot_id=pid, bin="inbox").limit(40).all()]
        words_orm = db.query(VocabWord).filter(VocabWord.id.in_(ids or [-1])).all() if ids else []
    elif body.source == "list" and body.list_id:
        ids = [i.word_id for i in db.query(EnglishListItem).filter_by(list_id=body.list_id).limit(80).all()]
        words_orm = db.query(VocabWord).filter(VocabWord.id.in_(ids or [-1])).all() if ids else []
    elif body.source in ("mistakes", "book"):
        # mistakes / book: недавние карточки к повтору как пул
        ids = [
            c.word_id
            for c in db.query(CardProgress)
            .filter(CardProgress.pilot_id == pid, CardProgress.bin != "learned")
            .order_by(CardProgress.due)
            .limit(body.length * 3)
            .all()
        ]
        words_orm = db.query(VocabWord).filter(VocabWord.id.in_(ids or [-1])).all() if ids else []
    else:
        cefr_lv = _cefr_level_for_set(body.set_id)
        if cefr_lv:
            # Миссия по уровню CEFR: слова из пакета уровня (как на десктопе), не top-3000.
            pack_words = [w for b in packs.cefr_blocks(cefr_lv) for w in b][:400]
            needles = [str(w.get("slug") or w.get("word") or "").lower() for w in pack_words]
            needles = [n for n in needles if n]
            words_orm = (
                db.query(VocabWord)
                .filter(or_(VocabWord.slug.in_(needles or ["__none__"]), func.lower(VocabWord.word).in_(needles or ["__none__"])))
                .filter(~VocabWord.slug.like("dev:%"))
                .limit(400)
                .all()
            )
        elif body.set_id in THEMATIC_SETS:
            words_orm = db.query(VocabWord).filter(VocabWord.slug.like("dev:%")).order_by(VocabWord.id).limit(200).all()
        else:
            lim = SET_LIMIT.get(body.set_id, 3000)
            words_orm = (
                db.query(VocabWord)
                .filter(VocabWord.rank > 0, VocabWord.rank <= lim)
                .order_by(VocabWord.rank)
                .limit(400)
                .all()
            )
    if not words_orm:
        words_orm = db.query(VocabWord).order_by(VocabWord.id).limit(80).all()
    pool = [serialize_word(w).model_dump() for w in words_orm]
    rng = random.Random()
    rng.shuffle(pool)
    pick = pool[: body.length]
    factory = TaskFactory(pool, rng)
    tasks = factory.build(body.mode, pick, speech_ok=body.speech_ok)
    title, code, blurb = MODES[body.mode]
    return {
        "mode": body.mode,
        "code": code,
        "title": title,
        "blurb": blurb,
        "length": len(tasks),
        "tasks": tasks,
    }


@router.get("/lists")
def list_lists(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> list[dict]:
    pid = pilot.id if pilot else 0
    rows = db.query(EnglishList).filter_by(pilot_id=pid).order_by(EnglishList.id).all()
    # авто-создать «Избранное»
    if not any(r.kind == "favorite" for r in rows):
        fav = EnglishList(pilot_id=pid, name="Избранное", kind="favorite")
        db.add(fav)
        db.commit()
        db.refresh(fav)
        rows = [fav, *rows]
    out = []
    for r in rows:
        n = db.query(EnglishListItem).filter_by(list_id=r.id).count()
        out.append({"id": r.id, "name": r.name, "kind": r.kind, "count": n})
    return out


@router.post("/lists")
def create_list(
    body: ListCreateIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    row = EnglishList(pilot_id=pid, name=body.name.strip()[:128], kind="custom")
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": row.id, "name": row.name, "kind": row.kind, "count": 0}


@router.delete("/lists/{list_id}")
def delete_list(
    list_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    row = db.get(EnglishList, list_id)
    if row is None or row.pilot_id != pid:
        raise HTTPException(404, "list not found")
    if row.kind == "favorite":
        raise HTTPException(400, "cannot delete favorite")
    db.query(EnglishListItem).filter_by(list_id=list_id).delete()
    db.delete(row)
    db.commit()
    return {"ok": True}


@router.get("/lists/{list_id}/words", response_model=list[WordOut])
def list_words_in_list(
    list_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[WordOut]:
    pid = pilot.id if pilot else 0
    row = db.get(EnglishList, list_id)
    if row is None or row.pilot_id != pid:
        raise HTTPException(404, "list not found")
    ids = [i.word_id for i in db.query(EnglishListItem).filter_by(list_id=list_id).all()]
    if not ids:
        return []
    words = db.query(VocabWord).filter(VocabWord.id.in_(ids)).all()
    cards = {
        c.word_id: c
        for c in db.query(CardProgress).filter(CardProgress.pilot_id == pid, CardProgress.word_id.in_(ids)).all()
    }
    return [serialize_word(w, cards.get(w.id)) for w in words]


@router.post("/lists/{list_id}/words")
def add_word_to_list(
    list_id: int,
    body: ListWordIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    row = db.get(EnglishList, list_id)
    if row is None or row.pilot_id != pid:
        raise HTTPException(404, "list not found")
    if db.get(VocabWord, body.word_id) is None:
        raise HTTPException(404, "word not found")
    if db.query(EnglishListItem).filter_by(list_id=list_id, word_id=body.word_id).first() is None:
        db.add(EnglishListItem(list_id=list_id, word_id=body.word_id))
        db.commit()
    return {"ok": True}


@router.delete("/lists/{list_id}/words/{word_id}")
def remove_word_from_list(
    list_id: int,
    word_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    row = db.get(EnglishList, list_id)
    if row is None or row.pilot_id != pid:
        raise HTTPException(404, "list not found")
    db.query(EnglishListItem).filter_by(list_id=list_id, word_id=word_id).delete()
    db.commit()
    return {"ok": True}


@router.get("/journal")
def english_journal(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Журнал EN — паритет stamina/english/pages_misc.LogPage."""
    from app.pilots import rank_for as st_rank_for

    pid = pilot.id if pilot else 0
    prog = english_progress(db=db, pilot=pilot)
    today = date.today()
    goal = int(prog.get("daily_goal") or 30)

    # звание Star Typing (общий XP пилота), не EN-ранг
    st_rank = "—"
    if pilot is not None:
        st_rank, _, _ = st_rank_for(int(pilot.xp or 0))

    # теплокарта: XP по дням за 12 недель (как desktop by_day)
    start_heat = today - timedelta(days=today.weekday() + 7 * 11)
    heat: list[dict] = []
    for i in range(12 * 7):
        day = start_heat + timedelta(days=i)
        if day > today:
            break
        start = datetime.combine(day, datetime.min.time())
        end = datetime.combine(day, datetime.max.time())
        n_rev = (
            db.query(ReviewLog)
            .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= start, ReviewLog.created_at <= end)
            .count()
        )
        n_spk = (
            db.query(SpeechAttempt)
            .filter(SpeechAttempt.pilot_id == pid, SpeechAttempt.created_at >= start, SpeechAttempt.created_at <= end)
            .count()
        )
        xp_day = n_rev * 3 + int(n_spk) * 3
        heat.append({"date": day.isoformat(), "xp": xp_day, "today": day == today})

    weeks: list[int] = []
    for w in range(12):
        end = today - timedelta(days=w * 7)
        start = end - timedelta(days=6)
        chunk = [h["xp"] for h in heat if start.isoformat() <= h["date"] <= end.isoformat()]
        weeks.append(sum(chunk))
    weeks.reverse()

    # точность по режимам (90 дн) — attempts + review
    since90 = datetime.combine(today - timedelta(days=89), datetime.min.time())
    attempts = (
        db.query(SpeechAttempt)
        .filter(SpeechAttempt.pilot_id == pid, SpeechAttempt.created_at >= since90)
        .all()
    )
    modes: dict[str, dict] = {
        m: {"ok": 0, "n": 0, "pct": None} for m in ("reading", "questions", "speaking", "review")
    }
    for a in attempts:
        m = a.mode if a.mode in modes else "speaking"
        modes[m]["n"] += 1
        modes[m]["ok"] += 1 if a.ok else 0
    rev_rows = (
        db.query(ReviewLog)
        .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= since90)
        .all()
    )
    for r in rev_rows:
        modes["review"]["n"] += 1
        modes["review"]["ok"] += 1 if r.grade >= 3 else 0
    for m, v in modes.items():
        v["pct"] = round(100 * v["ok"] / v["n"], 1) if v["n"] else None

    tot_ok = sum(v["ok"] for v in modes.values())
    tot_n = sum(v["n"] for v in modes.values())
    overall = round(100 * tot_ok / tot_n, 1) if tot_n else None

    # освоение наборов — как /sets (S-1000…S-DEV)
    set_mastery = []
    try:
        from app.english_vocab import SET_LIMIT, THEMATIC_SETS, sets_catalog

        cards = {c.word_id: c for c in db.query(CardProgress).filter_by(pilot_id=pid).all()}
        known_ids = {wid for wid, c in cards.items() if c.known or c.bin == "learned" or c.interval >= 21}
        for s in sets_catalog():
            sid = s["id"]
            code = s.get("code") or sid
            name = s.get("name") or sid
            if sid in THEMATIC_SETS:
                q = db.query(VocabWord).filter(
                    (VocabWord.slug.like("dev:%")) | (VocabWord.slug.like("dev-%"))
                )
                counted = q.count()
                cat_lim = max(1, int(s.get("limit") or 0) or 579)
                total = counted if counted > 0 else cat_lim
                known_n = sum(1 for w in q.limit(2000).all() if w.id in known_ids) if counted else 0
            else:
                lim = SET_LIMIT[sid]
                counted = db.query(VocabWord).filter(VocabWord.rank > 0, VocabWord.rank <= lim).count()
                total = lim if counted < lim else counted
                known_n = (
                    db.query(VocabWord)
                    .filter(VocabWord.rank > 0, VocabWord.rank <= lim, VocabWord.id.in_(known_ids or [-1]))
                    .count()
                    if known_ids
                    else 0
                )
            set_mastery.append(
                {
                    "id": sid,
                    "code": code,
                    "name": f"{code} · {name}",
                    "known": known_n,
                    "total": total,
                }
            )
    except Exception:
        for sid, label, lim in (
            ("top-1000", "S-1000 · Essential 1000", 1000),
            ("top-3000", "S-3000 · Core 3000", 3000),
            ("top-10000", "S-10K · Advanced 10 000", 10000),
            ("top-20000", "S-20K · Master 20 000", 20000),
            ("dev-interview", "S-DEV · IT Interview", 579),
        ):
            known_n = (
                db.query(CardProgress)
                .join(VocabWord, VocabWord.id == CardProgress.word_id)
                .filter(CardProgress.pilot_id == pid, CardProgress.known == 1, VocabWord.rank <= lim)
                .count()
                if sid != "dev-interview"
                else 0
            )
            set_mastery.append({"id": sid, "code": sid, "name": label, "known": known_n, "total": lim})

    start7 = datetime.combine(today - timedelta(days=6), datetime.min.time())
    bad = (
        db.query(ReviewLog)
        .filter(ReviewLog.pilot_id == pid, ReviewLog.created_at >= start7, ReviewLog.grade <= 2)
        .order_by(ReviewLog.id.desc())
        .limit(40)
        .all()
    )
    mistakes = []
    seen_mis: set[int] = set()
    for r in bad:
        if r.word_id in seen_mis:
            continue
        seen_mis.add(r.word_id)
        w = db.get(VocabWord, r.word_id)
        mistakes.append({"word_id": r.word_id, "word": w.word if w else "?", "grade": r.grade})

    # Знаки отличия — из общих достижений: одни и те же даты на сайте, десктопе и в телефоне.
    from app import api_achievements, achievements as ach_rules

    got = api_achievements.earned(db, pilot) if pilot else {}
    badges = []
    for x in ach_rules.view({k: v for k, v in got.items() if k.startswith("en:")}, {}, ("en",)):
        if x["lang"] == "en":
            title, desc = ach_rules.TEXT[x["text"]]
            badges.append({"id": x["id"], "title": title.format(x["arg"], x["need"]),
                           "desc": desc.format(x["arg"], x["need"]), "ok": x["earned"], "date": x["day"] or None})

    return {
        **prog,
        "st_rank": st_rank,
        "weeks": weeks,
        "heat": heat,
        "daily_goal": goal,
        "accuracy": {"overall": overall, "total": tot_n, "modes": modes},
        "sets": set_mastery,
        "mistakes": mistakes,
        "badges": badges,
    }


@router.get("/settings")
def get_settings(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    return _settings(db, pilot.id if pilot else 0)


@router.put("/settings")
def put_settings(
    body: SettingsIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    data = _settings(db, pid)
    patch = body.model_dump(exclude_none=True)
    data.update(patch)
    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    if row is None:
        row = EnglishSettings(pilot_id=pid, data=json.dumps(data, ensure_ascii=False))
        db.add(row)
    else:
        row.data = json.dumps(data, ensure_ascii=False)
    db.commit()
    return data


class BookSyncIn(BaseModel):
    text_id: int | None = None
    up_to_sentence_id: int | None = None


class BookSpeechIn(BaseModel):
    card_id: int
    score: int = 0
    alternatives: list[str] = Field(default_factory=list)


class BookGradeIn(BaseModel):
    card_id: int
    grade: int = Field(ge=1, le=5)


@router.get("/book/hub")
def book_hub(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    """Книги на полке + статистика карточек предложений — для «Из книги»."""
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    return book_cards.hub_summary(db, pilot.id, "en")


@router.post("/book/sync")
def book_sync(
    body: BookSyncIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Собрать карточки предложений из прочитанных английских книг."""
    from app import book_cards
    from app.text_access import require_read

    if pilot is None:
        raise HTTPException(401, "login required")
    if body.text_id is not None:
        require_read(db, pilot, body.text_id)
    return book_cards.sync_book_cards(
        db,
        pilot.id,
        "en",
        text_id=body.text_id,
        up_to_sentence_id=body.up_to_sentence_id,
    )


@router.get("/book/queue")
def book_queue(
    text_id: int | None = Query(None),
    due_only: bool = Query(True),
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    """Очередь карточек предложений для практики RU → EN."""
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    return book_cards.build_queue(
        db, pilot.id, "en", text_id=text_id, due_only=due_only, limit=limit
    )


@router.post("/book/speech")
def book_speech(
    body: BookSpeechIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Зачесть произношение карточки предложения (порог 60%)."""
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    res = book_cards.record_speech(
        db, pilot.id, body.card_id, body.score, alternatives=body.alternatives
    )
    if res.get("error") == "not_found":
        raise HTTPException(404, "card not found")
    return res


@router.post("/book/grade")
def book_grade(
    body: BookGradeIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Ручная SM-2 оценка карточки предложения (1..4)."""
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    res = book_cards.grade_card(db, pilot.id, body.card_id, body.grade)
    if res.get("error") == "not_found":
        raise HTTPException(404, "card not found")
    return res


# ---------- хаб НАБОРЫ: CEFR · глаголы (данные десктопа) ----------
from app import english_packs as packs



def _ensure_vocab_from_pack(db: Session, rec: dict) -> VocabWord:
    slug = str(rec.get("slug") or rec.get("word") or "").strip().lower()
    word = str(rec.get("word") or "").strip()
    if not word:
        raise HTTPException(400, "word")
    row = (
        db.query(VocabWord)
        .filter((VocabWord.slug == slug) | (VocabWord.word == word) | (VocabWord.word == word.lower()))
        .first()
    )
    if row is not None:
        return row
    sents = rec.get("sentences") or []
    example = ""
    if sents and isinstance(sents[0], dict):
        example = str(sents[0].get("en") or "")
    level = str(rec.get("level") or "a1")
    meta = {
        "pos": rec.get("pos") or "",
        "ru": rec.get("ru") or rec.get("translation") or "",
        "definition": rec.get("definition") or "",
        "ipa": rec.get("ipa") or "",
        "difficulty": rec.get("difficulty") or "",
        "slug": slug,
        "sentences": sents[:5],
        "sets": [f"cefr-{level.lower().replace('.', '-')}"],
    }
    row = VocabWord(
        word=word[:64],
        translation=str(rec.get("ru") or rec.get("translation") or "")[:256],
        example=example[:500] if example else "",
        slug=slug[:80],
        rank=int(rec.get("cefr_order") or rec.get("rank") or 0) + 1,
        meta=json.dumps(meta, ensure_ascii=False),
    )
    db.add(row)
    try:
        db.commit()
        db.refresh(row)
    except Exception:
        db.rollback()
        row = (
            db.query(VocabWord)
            .filter((VocabWord.slug == slug) | (VocabWord.word == word) | (VocabWord.word == word.lower()))
            .first()
        )
        if row is None:
            raise
    return row


def _attach_ids(db: Session, words: list[dict]) -> list[dict]:
    if not words:
        return words
    needles = []
    for w in words:
        if w.get("slug"):
            needles.append(w["slug"])
        if w.get("word"):
            needles.append(w["word"])
            needles.append(w["word"].lower())
    rows = (
        db.query(VocabWord.id, VocabWord.slug, VocabWord.word)
        .filter(or_(VocabWord.slug.in_(needles), VocabWord.word.in_(needles)))
        .all()
    )
    by: dict[str, int] = {}
    for i, slug, word in rows:
        if slug:
            by[slug.lower()] = i
        if word:
            by[word.lower()] = i
    for w in words:
        w["id"] = by.get((w.get("slug") or "").lower()) or by.get((w.get("word") or "").lower()) or 0
    return words


def _pilot_known_slugs(db: Session, pid: int | None) -> set[str]:
    if not pid:
        return set()
    rows = (
        db.query(VocabWord.slug, VocabWord.word)
        .join(CardProgress, CardProgress.word_id == VocabWord.id)
        .filter(CardProgress.pilot_id == pid)
        .filter((CardProgress.known == 1) | (CardProgress.bin == "learned") | (CardProgress.interval >= 21))
        .all()
    )
    out: set[str] = set()
    for slug, word in rows:
        if slug:
            out.add(slug.lower())
        if word:
            out.add(word.lower())
    return out


def _cefr_level_info(
    db: Session,
    pid: int | None,
    stop_at: str | None = None,
    warm_only: bool = False,
    developer: bool = False,
) -> list[dict]:
    known = _pilot_known_slugs(db, pid)
    prev_ok = True
    rows = []
    for lv, title, _d in packs.LEVELS:
        exists = packs.cefr_path(lv).exists()
        slugs = packs.cefr_slugs_if_warm(lv)
        if slugs is None and exists and not warm_only:
            slugs = packs.cefr_slugs(lv)
        if slugs is None:
            # холодный уровень: A1 открыт, остальные ждут прогресс — без разбора JSON
            unlocked = (bool(exists) and (not rows)) or developer
            rows.append({
                "id": lv, "title": title, "total": 0, "known": 0, "pct": 0,
                "unlocked": unlocked, "ready": bool(exists),
            })
            prev_ok = False
            if stop_at and lv == stop_at:
                break
            continue
        kn = sum(1 for s in slugs if s.lower() in known)
        total = len(slugs)
        pct = int(100 * kn / total) if total else 0
        unlocked = prev_ok or developer
        rows.append({
            "id": lv, "title": title, "total": total, "known": kn, "pct": pct,
            "unlocked": unlocked, "ready": True,
        })
        prev_ok = unlocked and pct >= packs.UNLOCK_PCT
        if stop_at and lv == stop_at:
            break
    # Underlining the real chain: every next level needs the previous one at 80%.
    for i, row in enumerate(rows):
        prev = rows[i - 1] if i else None
        row["prev"] = prev["id"] if prev else None
        if prev and not row["unlocked"]:
            row["hint"] = (
                f"{row['id']} откроется, когда пройдёшь "
                f"{packs.UNLOCK_PCT}% уровня {prev['id']} (сейчас {prev['pct']}%)"
            )
    return rows


def _known_slugs(db: Session, pid: int | None, slugs: list[str]) -> set[str]:
    if not pid or not slugs:
        return set()
    rows = db.query(VocabWord).filter(VocabWord.slug.in_(slugs)).all()
    if not rows:
        rows = db.query(VocabWord).filter(VocabWord.word.in_(slugs)).all()
    ids = {w.id: (w.slug or w.word.lower()) for w in rows}
    if not ids:
        return set()
    cards = (
        db.query(CardProgress)
        .filter(CardProgress.pilot_id == pid, CardProgress.word_id.in_(list(ids)))
        .all()
    )
    out = set()
    for c in cards:
        if c.known or c.bin == "learned" or c.interval >= 21:
            slug = ids.get(c.word_id)
            if slug:
                out.add(slug)
    return out


def _wf_entry_id(entry: dict) -> str:
    return str(entry.get("id") or f"{entry.get('category','wf')}__{entry.get('base','')}__{entry.get('derived','')}")


@router.get("/word-formation")
def word_formation_index(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    data = packs.load_word_formation()
    entries = packs.word_formation_entries()
    pid = pilot.id if pilot else 0
    settings = _settings(db, pid)
    wf_reps = (settings.get("wf_reps") or {}) if isinstance(settings.get("wf_reps"), dict) else {}
    wf_known = set(settings.get("wf_known") or []) if isinstance(settings.get("wf_known"), list) else set()
    wf_target = int(settings.get("wf_rep_target") or 5)
    if wf_target not in (5, 10, 15, 20):
        wf_target = 5
    items = []
    for e in entries:
        eid = _wf_entry_id(e)
        reps = int(wf_reps.get(eid) or 0)
        items.append({
            **e,
            "id": eid,
            "reps": reps,
            "rep_target": wf_target,
            "known": eid in wf_known,
        })
    return {
        "version": data.get("version", 1),
        "title": data.get("title", "Word formation"),
        "lang": data.get("lang", "en"),
        "categories": data.get("categories") or [],
        "entries": items,
        "rep_target": wf_target,
    }


class WordFormationKnownIn(BaseModel):
    entry_id: str
    known: bool = True


class WordFormationRepIn(BaseModel):
    entry_id: str
    score: int = 0


class WordFormationTargetIn(BaseModel):
    target: int = 5


@router.post("/word-formation/known")
def word_formation_known(
    body: WordFormationKnownIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    data = _settings(db, pid)
    known = set(data.get("wf_known") or []) if isinstance(data.get("wf_known"), list) else set()
    eid = str(body.entry_id)
    if body.known:
        known.add(eid)
    else:
        known.discard(eid)
    data["wf_known"] = sorted(known)
    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    if row is None:
        row = EnglishSettings(pilot_id=pid, data=json.dumps(data, ensure_ascii=False))
        db.add(row)
    else:
        row.data = json.dumps(data, ensure_ascii=False)
    db.commit()
    return {"ok": True, "entry_id": eid, "known": body.known}


@router.post("/word-formation/rep")
def word_formation_rep(
    body: WordFormationRepIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    data = _settings(db, pid)
    reps = dict(data.get("wf_reps") or {}) if isinstance(data.get("wf_reps"), dict) else {}
    target = int(data.get("wf_rep_target") or 5)
    if target not in (5, 10, 15, 20):
        target = 5
    eid = str(body.entry_id)
    score = max(0, min(100, int(body.score)))
    counted = score > 80
    if counted:
        reps[eid] = int(reps.get(eid) or 0) + 1
    data["wf_reps"] = reps
    study_log.add(db, pid, section="formation", lang="en", ref=f"wf:{eid}", score=score, ok=counted)
    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    if row is None:
        row = EnglishSettings(pilot_id=pid, data=json.dumps(data, ensure_ascii=False))
        db.add(row)
    else:
        row.data = json.dumps(data, ensure_ascii=False)
    db.commit()
    return {"ok": True, "entry_id": eid, "counted": counted, "reps": int(reps.get(eid) or 0), "target": target}


@router.post("/word-formation/target")
def word_formation_target(
    body: WordFormationTargetIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    pid = pilot.id if pilot else 0
    data = _settings(db, pid)
    target = int(body.target)
    if target not in (5, 10, 15, 20):
        raise HTTPException(400, "target must be one of 5,10,15,20")
    data["wf_rep_target"] = target
    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    if row is None:
        row = EnglishSettings(pilot_id=pid, data=json.dumps(data, ensure_ascii=False))
        db.add(row)
    else:
        row.data = json.dumps(data, ensure_ascii=False)
    db.commit()
    return {"ok": True, "target": target}


@router.get("/hub-stats")
def hub_stats(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    pid = pilot.id if pilot else None
    level_rows = _cefr_level_info(db, pid, warm_only=True)
    cefr_total = sum(r["total"] for r in level_rows)
    cefr_known = sum(r["known"] for r in level_rows)
    verbs = packs.all_verbs()
    v_slugs = [v.get("lemma") for v in verbs if v.get("lemma")]
    v_known = _known_slugs(db, pid, v_slugs)
    wf_entries = packs.word_formation_entries()
    wf_ids = {_wf_entry_id(e) for e in wf_entries}
    settings = _settings(db, pid or 0)
    wf_known = [x for x in (settings.get("wf_known") or []) if x in wf_ids] if isinstance(settings.get("wf_known"), list) else []
    return {
        "cefr": {"total": cefr_total, "known": cefr_known, "levels": level_rows, "ready": True},
        "verbs": {"total": len(verbs), "known": len(v_known), "ready": bool(verbs)},
        "book": {"ready": True},
        "word_formation": {"total": len(wf_entries), "known": len(wf_known), "ready": bool(wf_entries)},
    }


# ---------- грамматика десктопа: Мёрфи и Advanced, только чтение ----------
@router.get("/grammar/index")
def grammar_index(source: str | None = Query(None)) -> dict:
    """Списки уроков без тяжёлого тела:sources + levels + lessons."""
    if source is not None:
        src = str(source).strip().lower()
        if src not in gdata.SOURCES:
            raise HTTPException(400, "source")
        rows = gdata.index(src)
        module_rows = gdata.modules(src)
    else:
        rows = gdata.all_index()
        module_rows = gdata.modules("murphy") + gdata.modules("advanced")
    sources = [
        {
            "id": sid,
            "total": len(gdata.index(sid)),
            "levels": sorted(
                {str(row["level"]) for row in gdata.index(sid) if row["level"]},
                key=str.lower,
            ),
        }
        for sid in gdata.SOURCES
    ]
    return {
        "total": len(rows),
        "levels": sorted({row["level"] for row in rows if row["level"]}, key=str.lower),
        "sources": sources,
        "modules": module_rows,
        "lessons": rows,
    }


@router.get("/grammar/lessons/{unit_id}")
def grammar_lesson(
    unit_id: str,
    source: str | None = Query(None),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    if source is not None and str(source).strip().lower() not in gdata.SOURCES:
        raise HTTPException(400, "source")
    try:
        data = gdata.lesson(unit_id, source)
    except ValueError as exc:
        raise HTTPException(400, "unit_id") from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, "lesson not found") from exc
    # Как в десктопе: всегда перезаписываем словарь урока из примеров/заданий/ловушек.
    data["vocabulary"] = _extract_grammar_vocabulary(data)
    lesson_id = str(data.get("id") or unit_id).lower()
    worked = course.worked_keys(db, pilot.id if pilot else 0, "en")
    for i, ex in enumerate(data.get("exercises") or [], 1):
        ex["id"] = str(ex.get("id") or f"e{i}")
        ex["worked"] = course.exercise_key(lesson_id, ex["id"]) in worked
    data["worked"] = course.lesson_key(lesson_id) in worked
    return data


class GrammarCheckIn(BaseModel):
    lesson_id: str
    drill_id: str
    answer: str
    source: str | None = None


@router.post("/grammar/check")
def grammar_check_en(
    body: GrammarCheckIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Проверка урока десктопа и отметка «проработано» в общей базе."""
    src = str(body.source).strip().lower() if body.source else gdata.source_of(body.lesson_id)
    if src not in gdata.SOURCES:
        raise HTTPException(400, "source")
    try:
        data = gdata.lesson(body.lesson_id, src)
    except ValueError as exc:
        raise HTTPException(400, "lesson not found") from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, "lesson not found") from exc
    exercises = list(data.get("exercises") or [])
    ex = next(
        (item for i, item in enumerate(exercises, 1)
         if str(item.get("id") or f"e{i}") == body.drill_id),
        None,
    )
    if ex is None:
        raise HTTPException(404, "drill not found")
    # Старый web-API Мёрфи принимал и номер кнопки; Advanced — только текст, как десктоп.
    correct, answers = gdata.answer_verdict(ex, body.answer, allow_index=(src == "murphy"))
    lesson_id = str(data.get("id") or body.lesson_id).lower()
    drill_id = body.drill_id.lower()
    if pilot:
        study_log.add(db, pilot.id, section="grammar", lang="en", ref=f"{lesson_id}:{drill_id}", ok=correct,
                      checked=True)
        db.commit()
    if correct and pilot:
        course.mark_worked(
            db, pilot.id, "en", "exercise", course.exercise_key(lesson_id, drill_id)
        )
        course.finish_lesson(
            db,
            pilot.id,
            "en",
            lesson_id,
            [str(item.get("id") or f"e{i}") for i, item in enumerate(exercises, 1)],
        )
    return {
        "correct": correct,
        "score": 1.0 if correct else 0.0,
        "feedback": "" if correct else str(ex.get("why") or ""),
        "correct_answer": answers[0] if answers else "",
        "answers": answers,
    }


@router.get("/cefr/counts")
def cefr_counts() -> dict:
    """Счётчики A1–C2 без тела карточек. Отдельно от /cefr/{level} (страница 24)."""
    return packs.level_counts()


@router.get("/cefr/levels")
def cefr_levels(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    """Чипы уровней: без разбора холодных JSON (счётчики — когда набор уже в кэше)."""
    pid = pilot.id if pilot else None
    dev = is_developer(pilot)
    rows = _cefr_level_info(db, pid, warm_only=True, developer=dev)
    return {
        "total": sum(r["total"] for r in rows),
        "known": sum(r["known"] for r in rows),
        "levels": rows,
        "ready": True,
        "developer": dev,
    }


@router.post("/ensure-word")
def ensure_word(
    body: EnsureWordIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    del pilot
    packed = packs.find_cefr_word(body.word or body.slug) or {
        "word": body.word,
        "slug": body.slug or body.word.strip().lower(),
        "pos": body.pos,
        "ru": body.translation,
        "definition": body.definition,
        "ipa": body.ipa,
        "difficulty": body.difficulty,
        "sentences": [{"en": body.example, "ru": ""}] if body.example else [],
    }
    row = _ensure_vocab_from_pack(db, packed)
    return {"id": row.id, "word": row.word, "slug": row.slug}


def _card_marks(db: Session, pid: int | None, ids: list[int]) -> dict[int, str]:
    """word_id → "" | known | unknown. Старые отметки сканера (known без метки) — «знаю».

    Гость хранится как пилот 0 — это нормальный ключ, а не «нет пилота».
    """
    if not ids:
        return {}
    cards = (
        db.query(CardProgress)
        .filter(CardProgress.pilot_id == (pid if pid is not None else 0), CardProgress.word_id.in_(ids))
        .all()
    )
    out: dict[int, str] = {}
    for c in cards:
        value = (c.mark or "").strip()
        if not value and (c.known or c.bin == "learned" or c.interval >= 21):
            value = "known"
        out[c.word_id] = value
    return out


@router.get("/cefr/{level}")
def cefr_level(
    level: str,
    block: int = 0,
    page: int = 0,
    page_size: int = 24,
    offset: int | None = Query(None),
    limit: int | None = Query(None),
    mark: str = "",
    q: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Порция карточек: только этот уровень, страница 24, без hub_stats на 8 файлах.

    `mark` — быстрая сортировка мобильного клиента: main | known | unknown.
    Мобильный клиент листает по offset/limit, веб — по block/page.
    """
    if level not in {lv for lv, _t, _d in packs.LEVELS}:
        raise HTTPException(404, "cefr_level")
    if not packs.cefr_path(level).exists():
        raise HTTPException(404, "cefr_level")
    pid = pilot.id if pilot else None
    dev = is_developer(pilot)
    size = max(1, min(int(limit or page_size or 24), 120))
    start = max(0, int(offset)) if offset is not None else max(0, int(page)) * size
    mark_n = (mark or "").lower()
    if mark_n not in ("main", "known", "unknown"):
        mark_n = ""
    rows = _cefr_level_info(db, pid, stop_at=level, warm_only=False, developer=dev)
    info = next((r for r in rows if r["id"] == level), None)
    if info and not info["unlocked"]:
        hint = info.get("hint") or f"{level} откроется, когда пройдёшь {packs.UNLOCK_PCT}% предыдущего уровня"
        return {
            "level": level, "unlocked": False, "developer": dev,
            "block": 0, "blocks": 0, "page": 0, "pages": 0, "words": [], **info,
            "hint": hint,
        }

    if mark_n:
        all_words = [dict(w) for w in packs.cefr_words(level)]
        _attach_ids(db, all_words)
        by_id = _card_marks(db, pid or 0, [int(w["id"]) for w in all_words if w.get("id")])
        keys = [by_id.get(int(w.get("id") or 0), "") for w in all_words]
        want = "" if mark_n == "main" else mark_n
        needle = q.strip().lower()
        if needle:
            both = [(w, v) for w, v in zip(all_words, keys)
                    if needle in f"{w.get('word') or ''} {w.get('ru') or ''}".lower()]
            all_words, keys = [w for w, _v in both], [v for _w, v in both]
        picked = [w for w, value in zip(all_words, keys) if value == want]
        if mark_n == "main":
            back = {wid: int(at or 0) for wid, at in db.query(CardProgress.word_id, CardProgress.returned_at)
                    .filter(CardProgress.pilot_id == (pid or 0), CardProgress.returned_at > 0)}
            picked.sort(key=lambda w: back.get(int(w.get("id") or 0), 0))
        counts = {
            name: sum(1 for value in keys if value == ("" if name == "main" else name))
            for name in ("main", "known", "unknown")
        }
        chunk = picked[start : start + size]
        known = _known_slugs(db, pid, [w["slug"] for w in chunk])
        for w in chunk:
            w["known"] = w["slug"] in known
        return {
            "level": level,
            "title": packs.LEVEL_TITLE.get(level, level),
            "unlocked": True,
            "developer": dev,
            "block": 0,
            "blocks": 1,
            "page": start // size,
            "pages": max(1, (len(picked) + size - 1) // size),
            "page_size": size,
            "block_size": packs.BLOCK_SIZE,
            "block_words": len(picked),
            "total": len(picked),
            "known": info["known"] if info else 0,
            "marks": counts,
            "mark": mark_n,
            "words": [packs.card_view(w) for w in chunk],
        }

    data = packs.cefr_page(level, block, page, size)
    chunk = data["words"]
    slugs = [w["slug"] for w in chunk]
    known = _known_slugs(db, pid, slugs)
    for w in chunk:
        w["known"] = w["slug"] in known
    _attach_ids(db, chunk)
    words = [packs.card_view(w) for w in chunk]
    return {
        "level": level,
        "title": packs.LEVEL_TITLE.get(level, level),
        "unlocked": True,
        "developer": dev,
        "block": data["block"],
        "blocks": data["blocks"],
        "page": data["page"],
        "pages": data["pages"],
        "page_size": data["page_size"],
        "block_size": packs.BLOCK_SIZE,
        "block_words": data["block_words"],
        "total": info["total"] if info and info["total"] else data["total"],
        "known": info["known"] if info else 0,
        "words": words,
    }


@router.get("/verbs")
def verbs_list(
    q: str = "",
    limit: int = 80,
    view: str = Query("", pattern="^(main|known|unknown)?$"),
    kind: str = Query("", pattern="^(irregular|regular)?$"),
    status: str = Query("", max_length=16),
    level: str = Query("", max_length=4),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Глаголы: непроработанные первыми, отмеченные уходят в конец списка.

    С `view` — раздел вкладки «Глаголы» (app/verb_deck.py): возвращённые в основной список стоят в конце.
    """
    if view:
        from app.verb_deck import VerbDeck

        return VerbDeck(db, pilot).view(offset, max(1, min(int(limit), 200)), view=view, kind=kind, status=status,
                                        level=level.upper(), q=q)
    pid = pilot.id if pilot else 0
    worked = course.worked_keys(db, pid, "en", "verb")
    rows = packs.search_verbs(q, max(1, min(int(limit), 200)))
    rows = course.unworked_first(
        rows, lambda v: course.verb_key(str(v.get("lemma") or "")), worked
    )
    marks_map = _get_verb_marks_map(db, pid)
    items = []
    for verb in rows:
        row = packs.summarize_verb(verb)
        lm = str(row.get("lemma") or "").strip().lower()
        row["worked"] = course.verb_key(str(row.get("lemma") or "")) in worked
        row["mark"] = marks_map.get(lm, "")
        items.append(row)
    return {"total": len(packs.all_verbs()), "items": items, "marks": marks_map}


class VerbScore(Base):
    __tablename__ = "verb_scores"
    __table_args__ = (
        UniqueConstraint("pilot_id", "score_key", name="uq_verb_score_pilot_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    score_key: Mapped[str] = mapped_column(String(128), index=True)
    best_score: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class VerbScoreIn(BaseModel):
    lemma: str
    tense: str
    score: int = Field(ge=0, le=100)


@router.get("/verbs/scores")
def verbs_scores(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Сохранённые лучшие баллы по глаголам и временам (<lemma>:<tense>)."""
    pid = pilot.id if pilot else 0
    rows = db.query(VerbScore).filter_by(pilot_id=pid).all()
    return {"scores": {r.score_key: int(r.best_score or 0) for r in rows}}


VERB_MARKS_ALLOWED = ("", "known", "unknown")


class VerbMark(Base):
    __tablename__ = "verb_marks"
    __table_args__ = (
        UniqueConstraint("pilot_id", "lemma", name="uq_verb_mark_pilot_lemma"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    lemma: Mapped[str] = mapped_column(String(64), index=True)
    mark: Mapped[str] = mapped_column(String(16), default="")
    # Когда глагол вернули в основной список (мс), как у слов: app/word_sort.py.
    returned_at: Mapped[int] = mapped_column(BigInteger, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    @property
    def known(self) -> bool:
        return self.mark == "known"

    @known.setter
    def known(self, _value) -> None:
        """Отдельной галочки у глагола нет, раздел хранит mark."""


class VerbMarkIn(BaseModel):
    lemma: str = Field(min_length=1, max_length=64)
    mark: str = Field(default="")


def _ensure_verb_marks_table(db: Session) -> None:
    VerbMark.__table__.create(bind=db.get_bind(), checkfirst=True)


def _get_verb_marks_map(db: Session, pilot_id: int) -> dict[str, str]:
    _ensure_verb_marks_table(db)
    rows = db.query(VerbMark).filter_by(pilot_id=pilot_id).all()
    return {r.lemma: r.mark for r in rows if r.mark in ("known", "unknown")}


def place_verb(db: Session, pid: int, lemma: str, mark: str) -> None:
    """Положить глагол в раздел; без commit."""
    _ensure_verb_marks_table(db)
    row = db.query(VerbMark).filter_by(pilot_id=pid, lemma=lemma).first()
    if row is None:
        if not mark:
            return
        row = VerbMark(pilot_id=pid, lemma=lemma, mark="", returned_at=0)
        db.add(row)
    word_sort.place(row, mark)
    row.updated_at = datetime.utcnow()


@router.get("/verbs/marks")
def verbs_marks_list(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Отметки сортировки глаголов («known» / «unknown»)."""
    pid = pilot.id if pilot else 0
    return {"marks": _get_verb_marks_map(db, pid)}


@router.post("/verbs/mark")
def verbs_mark_set(
    body: VerbMarkIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Пометить глагол как «known» (свайп вправо), «unknown» (свайп влево) или снять отметку («»)."""
    mark = (body.mark or "").strip().lower()
    if mark not in VERB_MARKS_ALLOWED:
        raise HTTPException(status_code=422, detail="mark must be '', 'known', or 'unknown'")
    lemma = body.lemma.strip().lower()
    if not lemma:
        raise HTTPException(status_code=422, detail="lemma required")
    pid = pilot.id if pilot else 0
    place_verb(db, pid, lemma, mark)
    if pid and packs.find_verb(lemma):
        from app.verb_deck import VerbDeck

        VerbDeck(db, pilot).sort(lemma, mark)
    db.commit()
    return {"lemma": lemma, "mark": mark, "marks": _get_verb_marks_map(db, pid)}


class PhrasalKnown(Base):
    __tablename__ = "phrasal_known"
    __table_args__ = (
        UniqueConstraint("pilot_id", "entry_id", name="uq_phrasal_known_pilot_entry"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    entry_id: Mapped[str] = mapped_column(String(128), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class PhrasalKnownIn(BaseModel):
    entry_id: str = Field(min_length=1, max_length=128)
    known: bool


def _ensure_phrasal_known_table(db: Session) -> None:
    PhrasalKnown.__table__.create(bind=db.get_bind(), checkfirst=True)


def _get_phrasal_known_ids(db: Session, pilot_id: int) -> list[str]:
    _ensure_phrasal_known_table(db)
    rows = db.query(PhrasalKnown).filter_by(pilot_id=pilot_id).all()
    return sorted(r.entry_id for r in rows)



PHRASAL_REP_TARGETS = (5, 10, 15, 20)
PHRASAL_REP_THRESHOLD = 80


class PhrasalRep(Base):
    __tablename__ = "phrasal_reps"
    __table_args__ = (
        UniqueConstraint("pilot_id", "entry_id", name="uq_phrasal_rep_pilot_entry"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    entry_id: Mapped[str] = mapped_column(String(128), index=True)
    count: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class PhrasalRepTarget(Base):
    __tablename__ = "phrasal_rep_target"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    target: Mapped[int] = mapped_column(Integer, default=5)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class PhrasalRepIn(BaseModel):
    entry_id: str = Field(min_length=1, max_length=128)
    score: int = Field(ge=0, le=100)


class PhrasalRepTargetIn(BaseModel):
    target: int


def _ensure_phrasal_rep_tables(db: Session) -> None:
    bind = db.get_bind()
    PhrasalRep.__table__.create(bind=bind, checkfirst=True)
    PhrasalRepTarget.__table__.create(bind=bind, checkfirst=True)


def _get_phrasal_reps(db: Session, pilot_id: int) -> dict[str, int]:
    _ensure_phrasal_rep_tables(db)
    rows = db.query(PhrasalRep).filter_by(pilot_id=pilot_id).all()
    return {r.entry_id: int(r.count or 0) for r in rows}


def _get_phrasal_rep_target(db: Session, pilot_id: int) -> int:
    _ensure_phrasal_rep_tables(db)
    row = db.query(PhrasalRepTarget).filter_by(pilot_id=pilot_id).first()
    if row and int(row.target) in PHRASAL_REP_TARGETS:
        return int(row.target)
    return 5


@router.get("/phrasal-verbs")
def phrasal_verbs_list(
    verb: str | None = None,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Общая база фразовых глаголов (копия десктопного phrasal_verbs.json); ?verb=give — один глагол."""
    from .english_packs import load_phrasal_verbs

    rows = load_phrasal_verbs()
    if verb:
        rows = [v for v in rows if v.get("verb") == verb.strip().lower()]
    pid = pilot.id if pilot else 0
    return {
        "version": 1,
        "verbs": rows,
        "known_ids": _get_phrasal_known_ids(db, pid),
        "reps": _get_phrasal_reps(db, pid),
        "rep_target": _get_phrasal_rep_target(db, pid),
    }


@router.get("/phrasal-verbs/search")
def phrasal_verbs_search(
    q: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Поиск по фразовым глаголам по фразе, частицам, значению или примерам."""
    from .english_packs import load_phrasal_verbs

    verbs = load_phrasal_verbs()
    ql = (q or "").strip().lower()
    if not ql:
        return {"results": []}
    matched = []
    for v in verbs:
        for entry in v.get("entries", []):
            phrase = (entry.get("phrase") or "").lower()
            particles = [p.lower() for p in (entry.get("particles") or [])]
            meaning = (entry.get("meaning_ru") or "").lower()
            examples = " ".join(e.get("en", "") or "" for e in (entry.get("examples") or [])).lower()
            examples_ru = " ".join(e.get("ru", "") or "" for e in (entry.get("examples") or [])).lower()
            if (
                ql in phrase
                or any(ql in p for p in particles)
                or ql in meaning
                or ql in examples
                or ql in examples_ru
            ):
                matched.append(entry)
    return {"results": matched}


@router.get("/phrasal-verbs/known")
def phrasal_verbs_known_list(
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Список id фразовых глаголов с отметкой «Знаю»."""
    pid = pilot.id if pilot else 0
    return {"known_ids": _get_phrasal_known_ids(db, pid)}


@router.post("/phrasal-verbs/known")
def phrasal_verbs_known_toggle(
    body: PhrasalKnownIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Сохранить или снять отметку «Знаю» для фразового глагола."""
    pid = pilot.id if pilot else 0
    _ensure_phrasal_known_table(db)
    eid = body.entry_id.strip()
    existing = db.query(PhrasalKnown).filter_by(pilot_id=pid, entry_id=eid).first()
    if body.known and existing is None:
        db.add(PhrasalKnown(pilot_id=pid, entry_id=eid))
        db.commit()
    elif (not body.known) and existing is not None:
        db.delete(existing)
        db.commit()
    return {"entry_id": eid, "known": body.known, "known_ids": _get_phrasal_known_ids(db, pid)}


@router.post("/phrasal-verbs/reps")
def phrasal_verbs_reps_record(
    body: PhrasalRepIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Засчитать качественное повторение фразового глагола строго при score > 80."""
    pid = pilot.id if pilot else 0
    _ensure_phrasal_rep_tables(db)
    eid = body.entry_id.strip()
    row = db.query(PhrasalRep).filter_by(pilot_id=pid, entry_id=eid).first()
    incremented = int(body.score) > PHRASAL_REP_THRESHOLD
    study_log.add(db, pid, section="phrasal", lang="en", ref=f"pv:{eid}", score=int(body.score), ok=incremented)
    if incremented:
        if row is None:
            row = PhrasalRep(pilot_id=pid, entry_id=eid, count=1)
            db.add(row)
        else:
            row.count = int(row.count or 0) + 1
            row.updated_at = datetime.utcnow()
    db.commit()
    count = int(row.count or 0) if row is not None else 0
    target = _get_phrasal_rep_target(db, pid)
    return {
        "entry_id": eid,
        "count": count,
        "incremented": incremented,
        "target": target,
        "completed": count >= target,
    }


@router.post("/phrasal-verbs/rep-target")
def phrasal_verbs_rep_target_set(
    body: PhrasalRepTargetIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Сохранить целевое число качественных повторений (5 / 10 / 15 / 20)."""
    if int(body.target) not in PHRASAL_REP_TARGETS:
        raise HTTPException(status_code=422, detail="target must be one of 5, 10, 15, 20")
    pid = pilot.id if pilot else 0
    _ensure_phrasal_rep_tables(db)
    row = db.query(PhrasalRepTarget).filter_by(pilot_id=pid).first()
    if row is None:
        db.add(PhrasalRepTarget(pilot_id=pid, target=int(body.target)))
    else:
        row.target = int(body.target)
        row.updated_at = datetime.utcnow()
    db.commit()
    return {"target": int(body.target)}


@router.get("/phrasal-verbs/{verb}")
def phrasal_verbs_by_verb(
    verb: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Фразовые глаголы для конкретного базового глагола."""
    from .english_packs import load_phrasal_verbs

    rows = load_phrasal_verbs()
    rows = [v for v in rows if v.get("verb") == verb.lower()]
    return {"verbs": rows}


@router.post("/verbs/score")
def verbs_save_score(
    body: VerbScoreIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Сохранить результат произношения глагола в конкретном времени."""
    lemma = body.lemma.strip().lower()
    tense = body.tense.strip().lower()
    if not lemma or not tense:
        raise HTTPException(400, "lemma and tense required")
    pid = pilot.id if pilot else 0
    key = f"{lemma}:{tense}"
    row = db.query(VerbScore).filter_by(pilot_id=pid, score_key=key).first()
    sc = max(0, min(100, int(body.score)))
    if row is None:
        row = VerbScore(pilot_id=pid, score_key=key, best_score=sc)
        db.add(row)
    else:
        row.best_score = max(int(row.best_score or 0), sc)
        row.updated_at = datetime.utcnow()
    passed = sc >= 80
    study_log.add(db, pid, section="verbs", lang="en", ref=f"v:{key}", score=sc, ok=passed)
    if passed and pid:
        course.mark_worked(db, pid, "en", "verb", course.verb_key(lemma))
    db.commit()
    return {"score_key": key, "best_score": int(row.best_score), "passed": passed}


class VerbProgressIn(BaseModel):
    lemma: str = Field(min_length=1, max_length=64)
    #: номер времени; пусто — сам глагол
    step: int | None = Field(default=None, ge=0, le=11)
    score: int | None = Field(default=None, ge=0, le=100)
    mark: str | None = Field(default=None, pattern="^(known|review)?$")


@router.post("/verbs/progress")
def verbs_progress(
    body: VerbProgressIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Оценка речи или отметка одного времени — общая с «Путём» и мобильным модулем."""
    from app.verb_deck import VerbDeck

    if (body.score is None) == (body.mark is None) or (body.step is None and body.score is None):
        raise HTTPException(422, "score or mark")
    verb = packs.find_verb(body.lemma)
    if not verb:
        raise HTTPException(404, "verb not found")
    lemma = str(verb["lemma"]).lower()
    saved = {}
    if body.score is not None and body.step is not None:
        saved = verbs_save_score(
            VerbScoreIn(lemma=lemma, tense=packs.VERB_TENSES[body.step][0], score=body.score), db, pilot)
    deck = VerbDeck(db, pilot)
    if pilot:
        deck.record(lemma, body.step, score=body.score, mark=body.mark or "")
        if body.score is not None and body.step is None:
            study_log.add(db, pilot.id, section="verbs", lang="en", ref=f"v:{lemma}", score=body.score,
                          ok=body.score >= 80)
        db.commit()
    return {**saved, "item": deck.item(verb)}


@router.get("/verbs/{lemma}/conjugation")
def verb_conjugation(lemma: str) -> dict:
    """Таблица спряжения глагола: 12 времён × 5 лиц × 3 формы (question/affirmative/negative)."""
    from app import english_conjugation as cj

    clean = lemma.strip().lower()
    if not clean:
        raise HTTPException(400, "lemma required")
    v = packs.find_verb(clean)
    summary = packs.summarize_verb(v) if v is not None else {
        "lemma": clean,
        "ru": "",
        "v2": "",
        "v3": "",
        "s": "",
        "ing": "",
        "ipa": "",
        "cefr": "",
    }
    v2 = (summary.get("v2") or "").strip() or None
    v3 = (summary.get("v3") or "").strip() or None
    f = cj.forms(clean, v2, v3)
    return {
        "verb": summary,
        "forms": f,
        "irregular": sorted(cj.irregular_tokens(clean, v2, v3)),
        "tenses": [{"key": k, "en": en, "ru": ru} for k, en, ru in cj.TENSES],
        "persons": [{"key": k, "pronoun": pr, "label": lab} for k, pr, lab in cj.PERSONS],
        "tables": {
            mode: cj.table(clean, mode=mode, v2=v2, v3=v3)
            for mode in ("question", "affirmative", "negative")
        },
    }


@router.get("/verbs/{lemma}")
def verb_detail(
    lemma: str, db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    from app import english_conjugation as cj
    from app.verb_deck import VerbDeck

    v = packs.find_verb(lemma)
    if v is None:
        raise HTTPException(404, "verb")
    tables = {m: cj.table(v["lemma"], mode=m, v2=v.get("v2") or None, v3=v.get("v3") or None)
              for m in ("affirmative", "negative", "question")}
    tenses = [{**t, "forms": {m: list(dict.fromkeys((tables[m].get(t["key"]) or {}).values())) for m in tables}}
              for t in packs.verb_tenses(v)]
    return {"verb": packs.summarize_verb(v), "tenses": tenses, "item": VerbDeck(db, pilot).item(v)}


# ---------------------------------------------------------------------------
# Корзина заданий. Один конструктор: пилот собирает себе то же, что
# преподаватель назначает ученику. Слова выбираются из общих наборов, а
# «качественное повторение» — это оценка ≥ FLIP_OK (как прогон склада).
# ---------------------------------------------------------------------------


class PracticeTask(Base):
    __tablename__ = "practice_tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    creator_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    title: Mapped[str] = mapped_column(String(120), default="")
    note: Mapped[str] = mapped_column(String(400), default="")
    set_id: Mapped[str] = mapped_column(String(48), default="")
    goal: Mapped[int] = mapped_column(Integer, default=2)
    deadline: Mapped[str] = mapped_column(String(10), default="")
    word_ids: Mapped[str] = mapped_column(Text, default="[]")
    # Универсальные пункты задания: слово, пример предложения, урок, карточка и т.д.
    items: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    lang: Mapped[str] = mapped_column(String(8), default="en")
    # Выдано группе одним действием: у каждого ученика своё задание, `batch` у них общий.
    group_id: Mapped[int] = mapped_column(Integer, default=0, index=True)
    batch: Mapped[str] = mapped_column(String(32), default="", index=True)
    # Решение учителя: "" | accepted | returned
    review: Mapped[str] = mapped_column(String(12), default="")
    review_note: Mapped[str] = mapped_column(String(400), default="")
    # "homework" — повторять до зачёта; "check" — срез: один ответ на пункт, без подсказок, итог в процентах.
    kind: Mapped[str] = mapped_column(String(12), default="homework")


class PracticeRep(Base):
    __tablename__ = "practice_reps"
    __table_args__ = (
        UniqueConstraint("task_id", "pilot_id", "item_key", name="uq_practice_item_rep"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    word_id: Mapped[int] = mapped_column(Integer, index=True, default=0)
    item_key: Mapped[str] = mapped_column(String(64), default="", index=True)
    good: Mapped[int] = mapped_column(Integer, default=0)
    # Сколько из них проверил сам сервер; остальное — «оценка с устройства».
    checked: Mapped[int] = mapped_column(Integer, default=0)
    misses: Mapped[int] = mapped_column(Integer, default=0)      # неудач всего
    streak: Mapped[int] = mapped_column(Integer, default=0)      # неудач подряд: ученик застрял
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_score: Mapped[int] = mapped_column(Integer, default=0)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class PracticeTaskEvent(Base):
    """История статусов задания: назначено / начато / выполнено / просрочено.

    Один аккаунт и одна база: события пишутся рядом с заданием, а не в копии
    данных преподавателя. Уникальность по (задание, ученик, статус) делает
    повторные записи при пересмотре прогресса безопасными. После возврата задание
    сдают снова — такой статус записан с номером круга: `completed#2`.
    """

    __tablename__ = "practice_task_events"
    __table_args__ = (
        UniqueConstraint("task_id", "pilot_id", "kind", name="uq_practice_task_event"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    task_id: Mapped[int] = mapped_column(Integer, index=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    actor_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    kind: Mapped[str] = mapped_column(String(16), index=True)
    detail: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)
    # Когда ученик это сделал и какой у него был день: без сети ответ доходит позже (created_at).
    done_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    day: Mapped[str] = mapped_column(String(10), default="")


def _task_event(
    db: Session,
    task: PracticeTask,
    kind: str,
    *,
    actor_id: int | None = None,
    detail: str = "",
    done_at: datetime | None = None,
    day: str = "",
) -> PracticeTaskEvent:
    """Одно событие на статус: повторные запросы не создают дубликатов."""
    row = (
        db.query(PracticeTaskEvent)
        .filter_by(task_id=task.id, pilot_id=task.pilot_id, kind=kind)
        .first()
    )
    if row is None:
        row = PracticeTaskEvent(
            task_id=task.id,
            pilot_id=task.pilot_id,
            actor_id=actor_id,
            kind=kind,
            detail=(detail or "")[:200],
            done_at=done_at,
            day=day,
        )
        db.add(row)
        db.commit()
    return row


def _round(db: Session, task: PracticeTask) -> int:
    """Который раз задание сдают: 1 — впервые, после каждого возврата на один больше."""
    return 1 + db.query(PracticeTaskEvent).filter(
        PracticeTaskEvent.task_id == task.id, PracticeTaskEvent.kind.like("returned%")).count()


def round_kind(kind: str, n: int) -> str:
    return kind if n <= 1 else f"{kind}#{n}"


class PracticeItemIn(BaseModel):
    """Один пункт корзины: слово, пример, урок грамматики, карточка склада, глагол."""

    type: str = Field(default="word", max_length=20)
    word_id: int | None = None
    sentence_index: int | None = None
    source_id: str = Field(default="", max_length=48)
    label: str = Field(min_length=1, max_length=160)
    detail: str = Field(default="", max_length=240)
    meta: dict[str, str | int | float | bool | None] = Field(default_factory=dict)


class PracticeTaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=400)
    pilot_id: int | None = None  # без поля — задание себе
    set_id: str = ""
    word_ids: list[int] = Field(default_factory=list, max_length=50)
    items: list[PracticeItemIn] = Field(default_factory=list, max_length=100)
    goal: int = Field(default=2, ge=1, le=20)
    deadline: str = Field(default="", max_length=10)
    lang: str = Field(default="en", max_length=8)
    kind: str = Field(default="homework", pattern="^(homework|check)$")


class PracticeAttemptIn(BaseModel):
    word_id: int | None = None
    item_key: str | None = Field(default=None, max_length=64)
    sentence_index: int | None = None
    # Произношение оценивает устройство; письменный ответ (`answers`) — сервер.
    score: int = Field(default=0, ge=0, le=100)
    answers: dict[str, str] | None = Field(default=None, max_length=60)
    # Сделано без сети: номер ответа (повторная отправка не засчитается дважды), время и день ученика.
    event_id: str = Field(default="", max_length=60, pattern=r"^[\w.:-]*$")
    done_at: datetime | None = None
    day: str = Field(default="", pattern=r"^(\d{4}-\d\d-\d\d)?$")


_PRACTICE_TYPES = {"word", "sentence", "cefr", "grammar", "warehouse", "verb"}


def _practice_ids(task: PracticeTask) -> list[int]:
    try:
        ids = json.loads(task.word_ids or "[]")
    except (ValueError, TypeError):
        return []
    if not isinstance(ids, list):
        return []
    return [int(x) for x in ids if isinstance(x, int) or str(x).isdigit()][:50]


def _practice_item_key(item: dict) -> str:
    """Стабильный ключ слота качества: слово и каждый пример считаются отдельно."""
    typ = str(item.get("type") or "word")
    wid = int(item.get("word_id") or 0)
    src = str(item.get("source_id") or "").strip()
    label = str(item.get("label") or "").strip()
    if typ == "word":
        base = f"w:{wid or src}"
    elif typ == "sentence":
        base = f"s:{wid}:{int(item.get('sentence_index') or 0)}"
    elif typ == "cefr":
        base = f"cefr:{src}:{wid or label}"
    elif typ == "grammar":
        base = f"grammar:{src}:{wid or label}"
    elif typ == "warehouse":
        base = f"wh:{wid}"
    else:
        base = f"verb:{src}:{label}"
    if len(base) <= 64:
        return base
    return f"{base[:51]}-{hashlib.md5(base.encode('utf-8')).hexdigest()[:12]}"


def _practice_items(db: Session, task: PracticeTask) -> list[dict]:
    """Пункты задания. Старые задания читаются из word_ids как обычные слова."""
    try:
        raw = json.loads(task.items or "[]")
    except (ValueError, TypeError):
        raw = []
    if isinstance(raw, list) and raw:
        out = []
        for row in raw:
            if not isinstance(row, dict):
                continue
            item = dict(row)
            item["key"] = str(item.get("key") or _practice_item_key(item))
            out.append(item)
        return out
    ids = _practice_ids(task)
    rows = db.query(VocabWord).filter(VocabWord.id.in_(ids)).all() if ids else []
    by_id = {w.id: w.word for w in rows}
    return [
        {
            "key": f"w:{wid}",
            "type": "word",
            "word_id": wid,
            "label": by_id.get(wid, f"#{wid}"),
            "detail": "",
            "source_id": task.set_id or "",
            "sentence_index": None,
        }
        for wid in ids
    ]


def _practice_task_in(
    db: Session, body: PracticeTaskIn, pilot: Pilot
) -> tuple[list[int], list[dict], int]:
    raw_items = [row.model_dump() for row in body.items]
    if not raw_items:
        raw_items = [
            {"type": "word", "word_id": wid, "label": f"#{wid}"}
            for wid in body.word_ids
        ]
    if len(raw_items) > 100:
        raise HTTPException(400, "too many items")
    from app import practice_check

    lang = body.lang
    if lang not in practice_check.LANGS:
        raise HTTPException(400, "bad language")

    wids = {int(r["word_id"]) for r in raw_items if int(r.get("word_id") or 0) > 0}
    words_by_id = {}
    if wids:
        rows = db.query(VocabWord).filter(VocabWord.id.in_(wids)).all()
        words_by_id = {w.id: w.word for w in rows}
        if len(words_by_id) != len(wids):
            raise HTTPException(400, "word not found")

    levels = None
    if any(str(r.get("type")) == "cefr" for r in raw_items):
        levels = {
            row["id"]: row
            for row in _cefr_level_info(
                db, pilot.id, warm_only=False, developer=is_developer(pilot)
            )
        }
    lessons = None
    if any(str(r.get("type")) == "grammar" for r in raw_items):
        lessons = {row["id"] for row in gdata.all_index()}
    verbs = None
    if any(str(r.get("type")) == "verb" for r in raw_items):
        verbs = {row["lemma"].lower() for row in packs.all_verbs()}

    items: list[dict] = []
    seen: set[str] = set()
    ids: list[int] = []
    for raw in raw_items:
        typ = str(raw.get("type") or "word").strip().lower()
        if typ not in _PRACTICE_TYPES:
            raise HTTPException(400, "bad item type")
        wid = int(raw.get("word_id") or 0) or None
        idx = int(raw.get("sentence_index")) if raw.get("sentence_index") is not None else None
        src = str(raw.get("source_id") or "").strip()
        if typ == "sentence" and (not wid or idx is None):
            raise HTTPException(400, "sentence needs word_id and sentence_index")
        if lang != "en" and (wid or not practice_check.valid(lang, {**raw, "type": typ})):
            raise HTTPException(400, "item not found")
        if typ == "cefr":
            if src not in [row[0] for row in packs.LEVELS]:
                raise HTTPException(400, "bad cefr level")
            info = (levels or {}).get(src) or {}
            if not info.get("unlocked"):
                raise HTTPException(403, info.get("hint") or "level is locked")
        if lang == "en" and typ == "grammar" and lessons is not None and src and src not in lessons:
            raise HTTPException(400, "lesson not found")
        if typ == "verb" and verbs is not None and src.lower() not in verbs:
            raise HTTPException(400, "verb not found")
        label = (
            str(raw.get("label") or "").strip()
            or (words_by_id.get(wid) if wid else "")
            or src
            or typ
        )[:160]
        meta = raw.get("meta") if isinstance(raw.get("meta"), dict) else {}
        item = {
            "type": typ,
            "word_id": wid,
            "sentence_index": idx,
            "source_id": src[:48],
            "label": label,
            "detail": str(raw.get("detail") or "")[:240],
            "meta": {str(k): v for k, v in list(meta.items())[:12]},
        }
        item["key"] = _practice_item_key(item)
        if item["key"] in seen:
            continue
        seen.add(item["key"])
        items.append(item)
        if wid and wid not in ids:
            ids.append(wid)

    target = int(body.pilot_id or 0) or 0
    if body.deadline:
        try:
            date.fromisoformat(body.deadline)
        except ValueError as exc:
            raise HTTPException(400, "bad deadline") from exc
    return ids[:50], items, target


def _iso(at: datetime | None) -> str:
    return at.isoformat(timespec="seconds") + "Z" if at else ""


def _practice_view(db: Session, task: PracticeTask, me: int) -> dict:
    return _practice_views(db, [task], me)[0]


def _practice_views(db: Session, tasks: list[PracticeTask], me: int) -> list[dict]:
    """Карточки заданий; попытки, даты и имена берутся разом на весь список."""
    from app.teacher_access import TeacherGroup

    ids = [t.id for t in tasks]
    reps: dict[int, dict] = {}
    marks: dict[int, dict] = {}
    for i in range(0, len(ids), 500):
        part = ids[i : i + 500]
        for r in db.query(PracticeRep).filter(PracticeRep.task_id.in_(part)):
            reps.setdefault(r.task_id, {})[(r.pilot_id, str(r.item_key or f"w:{r.word_id}"))] = r
        for e in db.query(PracticeTaskEvent).filter(PracticeTaskEvent.task_id.in_(part)).order_by(PracticeTaskEvent.id):
            kind = e.kind.split("#")[0]
            row = marks.setdefault(e.task_id, {})
            if kind == "returned":
                row.pop("completed", None)
            row[kind] = e
    people = {t.creator_id for t in tasks if t.creator_id != t.pilot_id}
    names = {p.id: p.display_name or p.callsign for p in db.query(Pilot).filter(Pilot.id.in_(people))} if people else {}
    gids = {t.group_id for t in tasks if t.group_id}
    groups = {g.id: g.name for g in db.query(TeacherGroup).filter(TeacherGroup.id.in_(gids))} if gids else {}
    today = date.today().isoformat()
    out = []
    for t in tasks:
        mine = {key: r for (pid, key), r in reps.get(t.id, {}).items() if pid == t.pilot_id}
        view = _task_view(db, t, me, mine)
        view.update(_task_state(t, view, mine, marks.get(t.id, {}), today))
        view["teacher"] = names.get(t.creator_id, "")
        view["group"] = groups.get(t.group_id or 0, "")
        out.append(view)
    return out


def _task_state(task: PracticeTask, view: dict, reps: dict, marks: dict, today: str) -> dict:
    """Состояние: new | progress | overdue | returned | done | accepted. Срок — по дню ученика."""
    done = marks.get("completed") if view["complete"] else None
    done_at = (done.done_at or done.created_at) if done else None
    if view["complete"] and done is None and reps:
        done_at = max(r.updated_at for r in reps.values())
    day = (done.day if done else "") or (done_at.date().isoformat() if done_at else "")
    late = bool(task.deadline and day and day > task.deadline)
    if task.review == "accepted":
        state = "accepted"
    elif view["complete"]:
        state = "done"
    elif task.deadline and task.deadline < today:
        state = "overdue"
    elif task.review == "returned":
        state = "returned"
    else:
        state = "progress" if any(i["attempts"] for i in view["items"]) else "new"
    return {
        "state": state, "late": late, "done_at": _iso(done_at),
        "received_at": _iso(done.created_at) if done else _iso(done_at),
        "review": task.review or "", "review_note": task.review_note or "",
        "group_id": int(task.group_id or 0), "batch": task.batch or "",
        # Есть зачёты, которые поставило само устройство ученика (произношение).
        "device": any(i["good"] > i["checked"] for i in view["items"]),
    }


def _task_view(db: Session, task: PracticeTask, me: int, reps: dict) -> dict:
    from app import practice_check

    items = _practice_items(db, task)
    exam = task.kind == "check"
    goal = 1 if exam else max(1, int(task.goal or 1))
    view_items = []
    for item in items:
        rep = reps.get(str(item["key"]))
        good = int(rep.good or 0) if rep else 0
        view_items.append(
            {
                **item,
                "good": good,
                "attempts": int(rep.attempts or 0) if rep else 0,
                "checked": min(good, int(rep.checked or 0)) if rep else 0,
                "last_score": int(rep.last_score or 0) if rep else 0,
                # старые записи без счётчика неудач — по разнице, если задание не возвращали
                "misses": int(rep.misses or (0 if task.review else max(0, int(rep.attempts or 0) - good))) if rep else 0,
                "streak": int(rep.streak or 0) if rep else 0,
                "done": good >= goal,
            }
        )
        if exam:
            row = view_items[-1]
            row["passed"], row["done"] = row["done"], row["attempts"] > 0      # срез: отвечено — значит сделано
            if me != task.creator_id and not row["done"] and practice_check.written_word(task.lang or "en", item):
                row["label"] = item.get("detail") or "…"                         # ответ до ответа не показываем

    # Старое поле words[] оставляем: сканер и старые клиенты работают со словом.
    words = []
    by_word: dict[int, list[dict]] = {}
    for item in view_items:
        if item.get("word_id"):
            by_word.setdefault(int(item["word_id"]), []).append(item)
    for wid, group in by_word.items():
        good = min(int(i["good"]) for i in group)
        words.append(
            {
                "word_id": wid,
                "word": next(
                    (i["label"] for i in group if i.get("type") == "word"),
                    group[0]["label"],
                ),
                "good": good,
                "attempts": sum(int(i["attempts"]) for i in group),
                "done": all(i["done"] for i in group),
            }
        )
    word_ids = [wid for wid in _practice_ids(task) if wid in by_word]
    words.sort(key=lambda w: word_ids.index(w["word_id"]) if w["word_id"] in word_ids else 999)

    done_items = sum(1 for i in view_items if i["done"])
    done_words = sum(1 for w in words if w["done"])
    if task.creator_id == task.pilot_id == me:
        role = "own"
    elif task.creator_id == me:
        role = "created"
    else:
        role = "assigned"
    return {
        "id": task.id,
        "title": task.title,
        "note": task.note,
        "set_id": task.set_id,
        "pilot_id": task.pilot_id,
        "creator_id": task.creator_id,
        "goal": goal,
        "lang": task.lang or "en",
        "deadline": task.deadline,
        "role": role,
        "kind": task.kind or "homework",
        # Итог среза: средняя оценка по всем пунктам, пропущенный пункт — ноль.
        "result": round(sum(i["last_score"] for i in view_items) / len(view_items)) if exam and view_items else None,
        "created_at": task.created_at.isoformat() if task.created_at else None,
        "words": words,
        "items": view_items,
        "total_words": len(words),
        "done_words": done_words,
        "total_items": len(view_items),
        "done_items": done_items,
        "good_total": sum(min(i["good"], goal) for i in view_items),
        "need_total": goal * len(view_items),
        "complete": bool(view_items) and done_items == len(view_items),
        "pct": int(100 * done_items / len(view_items)) if view_items else 0,
    }


def _practice_task(db: Session, task_id: int, pilot: Pilot) -> PracticeTask:
    task = db.get(PracticeTask, task_id)
    if task is None:
        raise HTTPException(404, "task not found")
    if pilot.id not in (task.creator_id, task.pilot_id):
        raise HTTPException(403, "forbidden")
    return task


def _check_target(db: Session, author: Pilot, target_id: int) -> None:
    """Задание — себе или своему ученику. Есть ли пилот с таким номером, посторонним не говорим."""
    if target_id == author.id:
        return
    from app.pilots import is_teacher
    from app.teacher_access import teacher_student_ids

    if not is_teacher(author) or target_id not in teacher_student_ids(db, author.id):
        raise HTTPException(403, "target is not in your students")


def _seen_by_author(db: Session, author_id: int) -> set[int]:
    from app.teacher_access import teacher_student_ids

    return teacher_student_ids(db, author_id) | {author_id}


@router.post("/practice/tasks")
def practice_task_create(
    body: PracticeTaskIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    """Собрать корзину заданий: себе или ученику — одни и те же поля."""
    ids, items, target = _practice_task_in(db, body, pilot)
    target_id = target or pilot.id
    _check_target(db, pilot, target_id)
    task = PracticeTask(
        creator_id=pilot.id,
        pilot_id=target_id,
        title=body.title.strip(),
        note=body.note.strip(),
        set_id=body.set_id.strip(),
        goal=int(body.goal),
        deadline=body.deadline.strip(),
        word_ids=json.dumps(ids),
        items=json.dumps(items, ensure_ascii=False),
        lang=body.lang,
        kind=body.kind,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    _task_event(
        db,
        task,
        "assigned",
        actor_id=pilot.id,
        detail=task.title or f"Задание #{task.id}",
    )
    return _practice_view(db, task, pilot.id)


@router.get("/practice/tasks")
def practice_tasks_list(
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    rows = (
        db.query(PracticeTask)
        .filter(
            or_(PracticeTask.creator_id == pilot.id, PracticeTask.pilot_id == pilot.id)
        )
        .order_by(PracticeTask.created_at.desc())
        .limit(100)
        .all()
    )
    mine = _seen_by_author(db, pilot.id)
    return {"tasks": _practice_views(db, [t for t in rows if t.pilot_id in mine], pilot.id)}


@router.get("/practice/count")
def practice_count(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Сколько заданий учителя ждёт и номер последней новости: выдано или возвращено."""
    rows = db.query(PracticeTask).filter(
        PracticeTask.pilot_id == pilot.id, PracticeTask.creator_id != pilot.id, PracticeTask.review != "accepted").all()
    open_ = [v["id"] for v in _practice_views(db, rows, pilot.id) if v["state"] != "done"]
    latest = db.query(func.max(PracticeTaskEvent.id)).filter(
        PracticeTaskEvent.task_id.in_(open_),
        or_(PracticeTaskEvent.kind == "assigned", PracticeTaskEvent.kind.like("returned%"))).scalar() if open_ else 0
    return {"open": len(open_), "latest": int(latest or 0)}


@router.get("/practice/pack")
def practice_pack(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Мои незакрытые задания вместе с упражнениями — чтобы работать без сети."""
    from app import practice_check

    rows = (db.query(PracticeTask).filter(PracticeTask.pilot_id == pilot.id)
            .order_by(PracticeTask.created_at.desc()).limit(100).all())
    views = _practice_views(db, rows, pilot.id)
    for view in views:
        open_ = view["state"] not in ("done", "accepted")
        view["exercises"] = [practice_check.exercise(db, view["lang"], i) for i in view["items"]] if open_ else []
        if view["kind"] == "check":
            view["exercises"] = [practice_check.without_answers(x) for x in view["exercises"]]
    return {"tasks": views}


@router.get("/practice/tasks/{task_id}/exercise")
def practice_exercise(task_id: int, key: str = Query(max_length=64), db: Session = Depends(get_db),
                      pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Один пункт задания для показа: слово, предложение, глагол или упражнения урока."""
    from app import practice_check

    task = _practice_task(db, task_id, pilot)
    item = next((i for i in _practice_items(db, task) if i["key"] == key), None)
    if item is None:
        raise HTTPException(404, "item is not in this task")
    ex = practice_check.exercise(db, task.lang or "en", item)
    return practice_check.without_answers(ex) if task.kind == "check" and pilot.id == task.pilot_id else ex


@router.get("/practice/tasks/{task_id}")
def practice_task_detail(
    task_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    task = _practice_task(db, task_id, pilot)
    if task.pilot_id not in _seen_by_author(db, pilot.id):
        raise HTTPException(403, "forbidden")        # ученик вышел из группы
    return _practice_view(db, task, pilot.id)


@router.put("/practice/tasks/{task_id}")
def practice_task_update(
    task_id: int,
    body: PracticeTaskIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    task = _practice_task(db, task_id, pilot)
    if task.creator_id != pilot.id:
        raise HTTPException(403, "only the author can edit")
    ids, items, target = _practice_task_in(db, body, pilot)
    target_id = target or pilot.id
    _check_target(db, pilot, target_id)
    task.title = body.title.strip()
    task.note = body.note.strip()
    task.set_id = body.set_id.strip()
    task.goal = int(body.goal)
    task.deadline = body.deadline.strip()
    task.pilot_id = target_id
    task.word_ids = json.dumps(ids)
    task.items = json.dumps(items, ensure_ascii=False)
    task.lang = body.lang
    if "kind" in body.model_fields_set:              # старое приложение о срезах не знает: вид не трогаем
        task.kind = body.kind
    db.commit()
    db.refresh(task)
    return _practice_view(db, task, pilot.id)


@router.delete("/practice/tasks/{task_id}")
def practice_task_delete(
    task_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    task = _practice_task(db, task_id, pilot)
    if task.creator_id != pilot.id:
        raise HTTPException(403, "only the author can delete")
    db.query(PracticeRep).filter_by(task_id=task.id).delete()
    db.query(PracticeTaskEvent).filter_by(task_id=task.id).delete()
    db.delete(task)
    db.commit()
    return {"ok": True}


def _practice_log(db: Session, pilot: Pilot, task: PracticeTask, item: dict, body: PracticeAttemptIn,
                  score: int, counted: bool, parts: list[dict], at: datetime | None, day: str) -> None:
    """Попытка — в журнал занятий. Вслух по-английски — ещё и в журнал речи, как раньше."""
    lang = task.lang or "en"
    client = db.info.get("client", "web")
    common = dict(lang=lang, task_id=task.id, at=at, day=day, client=client)
    refs = [p for p in parts if p.get("ref")]
    if refs:                                          # урок: каждое упражнение отдельно — видны трудные темы
        for i, p in enumerate(refs):
            eid = (body.event_id if i == 0 else f"{body.event_id}#{i}") if body.event_id else ""
            study_log.add(db, pilot.id, section="grammar", ref=p["ref"], ok=p["ok"], checked=True,
                          event_id=eid, seconds=None if i == 0 else 0, **common)
    elif body.answers is not None or lang != "en":
        ref = f"w:{item['word_id']}" if item.get("word_id") else str(item.get("source_id") or item.get("label") or "")
        study_log.add(db, pilot.id, section="practice", ref=ref, ok=counted, score=None if body.answers is not None else score,
                      checked=body.answers is not None, event_id=body.event_id, **common)
    else:
        row = SpeechAttempt(pilot_id=pilot.id, word_id=int(item.get("word_id") or 0), mode="practice",
                            score=score, ok=1 if counted else 0)
        if at:
            row.created_at = at
        row.study_task = task.id                      # для журнала: чьё это задание
        row.study_event = body.event_id
        row.study_client = client
        db.add(row)
        db.flush()


@router.post("/practice/tasks/{task_id}/attempt")
def practice_attempt(
    task_id: int,
    body: PracticeAttemptIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    """Зачесть попытку как качественную, только если оценка ≥ 80%.

    Слот качества — отдельно слово и отдельно каждый пример предложения.
    XP и общий журнал уже пишет /api/english/asr, здесь ведётся только
    счётчик задания — иначе повторение начислялось бы дважды.
    """
    from app import practice_check

    task = _practice_task(db, task_id, pilot)
    items = _practice_items(db, task)
    chosen = None
    if body.item_key:
        chosen = next((i for i in items if i.get("key") == body.item_key), None)
    elif body.word_id and body.sentence_index is not None:
        chosen = next(
            (
                i
                for i in items
                if i.get("word_id") == body.word_id
                and i.get("sentence_index") == body.sentence_index
            ),
            None,
        )
    elif body.word_id:
        candidates = [i for i in items if i.get("word_id") == body.word_id]
        chosen = next(
            (i for i in candidates if i.get("type") == "word"),
            candidates[0] if candidates else None,
        )
    if chosen is None:
        raise HTTPException(400, "item is not in this task")

    item_key = str(chosen["key"])
    lang = task.lang or "en"
    now = datetime.utcnow()
    done_at = study_log._utc(body.done_at) if body.done_at else now
    if done_at > now or done_at < now - timedelta(days=60):
        done_at = now
    day = body.day if body.day and abs((date.fromisoformat(body.day) - done_at.date()).days) <= 1 else ""
    if not day:
        day = done_at.replace(tzinfo=timezone.utc).astimezone().date().isoformat()
    again = bool(body.event_id) and study_log.exists(db, pilot.id, body.event_id)
    exam = task.kind == "check"
    if exam and body.answers is None and practice_check.exercise(db, lang, chosen)["kind"] != "say":
        raise HTTPException(400, {"code": "answer_in_writing"})     # оценке с устройства срез не верит

    score, parts, checked = int(body.score), [], False
    if body.answers is not None:
        verdict = practice_check.check(db, lang, chosen, body.answers)
        if verdict is None:
            raise HTTPException(400, "item has no written check")
        score, parts = verdict
        checked = True

    rep = (
        db.query(PracticeRep)
        .filter_by(task_id=task.id, pilot_id=pilot.id, item_key=item_key)
        .first()
    )
    if rep is None:
        rep = PracticeRep(
            task_id=task.id,
            pilot_id=pilot.id,
            item_key=item_key,
            word_id=int(chosen.get("word_id") or 0),
        )
        db.add(rep)
    # В срезе ответ один: повторный не записываем, а приложение получает прежний итог.
    locked = exam and int(rep.attempts or 0) > 0
    if locked:
        again, score, parts = True, int(rep.last_score or 0), []
    counted = score >= whm.FLIP_OK
    if not again:
        rep.attempts = int(rep.attempts or 0) + 1
        rep.last_score = score
        if counted:
            rep.good = int(rep.good or 0) + 1
            rep.checked = int(rep.checked or 0) + (1 if checked else 0)
            rep.streak = 0
        else:
            rep.misses = int(rep.misses or 0) + 1
            rep.streak = int(rep.streak or 0) + 1
        rep.updated_at = done_at
        _practice_log(db, pilot, task, chosen, body, score, counted, parts, done_at if body.done_at else None, day)
    db.commit()
    view = _practice_view(db, task, pilot.id)
    row = next(i for i in view["items"] if i["key"] == item_key)

    # Отметки курса: закрытый пункт задания = проработанный слово/глагол/урок.
    if task.pilot_id == pilot.id:
        goal = max(1, int(view["goal"]))
        for item in view["items"]:
            if not item.get("passed", item.get("done")):
                continue
            typ = str(item.get("type") or "word")
            if typ in {"word", "sentence", "cefr", "warehouse"}:
                ref = item.get("word_id") or (item.get("source_id") if lang != "en" else "") or item.get("label")
                course.mark_worked(
                    db, pilot.id, lang, "word", course.word_key(ref),
                    progress=int(item.get("good") or 0), total=goal,
                )
            elif typ == "verb":
                course.mark_worked(
                    db, pilot.id, "en", "verb",
                    course.verb_key(str(item.get("source_id") or item.get("label") or "")),
                    progress=int(item.get("good") or 0), total=goal,
                )
            elif typ == "grammar":
                course.mark_worked(
                    db, pilot.id, lang, "lesson",
                    course.lesson_key(str(item.get("source_id") or item.get("label") or "")),
                    progress=int(item.get("good") or 0), total=goal,
                )
        if rep.attempts == 1:
            _task_event(db, task, "started", actor_id=pilot.id, done_at=done_at, day=day)
        if view["complete"]:
            if task.review == "returned":     # сдано заново — снова ждёт решения учителя
                task.review = ""
                db.commit()
            _task_event(db, task, round_kind("completed", _round(db, task)), actor_id=pilot.id,
                        done_at=done_at, day=day)

    return {
        "ok": True,
        "locked": locked,
        "counted": counted,
        "score": score,
        "parts": [{k: p[k] for k in ("id", "ok", "answer", "why")} for p in parts],
        "need": whm.FLIP_OK,
        "goal": view["goal"],
        "item_key": item_key,
        "word_id": chosen.get("word_id"),
        "good": row["good"],
        "attempts": row["attempts"],
        "done": row["done"],
        "complete": view["complete"],
        "task": {
            "id": view["id"],
            "done_items": view["done_items"],
            "total_items": view["total_items"],
            "done_words": view["done_words"],
            "total_words": view["total_words"],
            "pct": view["pct"],
        },
    }


@router.get("/practice/tasks/{task_id}/events")
def practice_task_events(
    task_id: int,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict:
    """История статусов задания: автор и ученик видят одну и ту же ленту."""
    task = _practice_task(db, task_id, pilot)
    if task.pilot_id not in _seen_by_author(db, pilot.id):
        raise HTTPException(403, "forbidden")
    rows = (
        db.query(PracticeTaskEvent)
        .filter_by(task_id=task.id)
        .order_by(PracticeTaskEvent.created_at.asc(), PracticeTaskEvent.id.asc())
        .limit(100)
        .all()
    )
    return {
        "task_id": task.id,
        "events": [
            {
                "kind": r.kind.split("#")[0],
                "actor_id": r.actor_id,
                "detail": r.detail,
                "created_at": r.created_at.isoformat() if r.created_at else "",
            }
            for r in rows
        ],
    }
