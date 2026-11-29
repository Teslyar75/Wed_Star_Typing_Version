"""Обучение языкам из плагинов основного приложения (не английский).

Мобильный клиент не хранит словари и правила: сервер читает плагины read-only
и отдаёт те же данные, что десктоп, — слова, частотные наборы, уровни, уроки,
таблицы и проверку ответов движком конкретного языка. Прогресс «знаю» живёт в
общем аккаунте, а не в телефоне.
"""
from __future__ import annotations

import unicodedata
import zlib
from datetime import datetime
from functools import lru_cache
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.api_languages import _ensure_repo_path
from app.auth_deps import get_current_pilot, get_optional_pilot
from app.db import Base, get_db
from app.pilots import Pilot
from app import course_progress as course

router = APIRouter(prefix="/api/languages/{code}", tags=["language-learning"])


class LanguageWordProgress(Base):
    """Отметки «знаю» по словам языков плагинов — один аккаунт на все устройства."""

    __tablename__ = "language_word_progress"
    __table_args__ = (
        UniqueConstraint("pilot_id", "language", "slug", name="uq_lang_word_pilot"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    language: Mapped[str] = mapped_column(String(8), nullable=False)
    slug: Mapped[str] = mapped_column(String(256), nullable=False)
    known: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class KnownIn(BaseModel):
    slug: str
    known: bool = True


class GrammarCheckIn(BaseModel):
    lesson_id: str
    drill_id: str
    answer: str


# --- Плагины и словари -----------------------------------------------------

@lru_cache(maxsize=8)
def _plugin(code: str):
    _ensure_repo_path()
    try:
        from stamina.i18n import set_language
        from stamina.languages.core import get_registry

        set_language("ru")
        return get_registry().get(code)
    except Exception:
        return None


def _require_plugin(code: str):
    plugin = _plugin(code)
    if plugin is None:
        raise HTTPException(404, "unknown learning language")
    return plugin


@lru_cache(maxsize=8)
def _vocab(code: str):
    return _require_plugin(code).load_vocab()


@lru_cache(maxsize=8)
def _engine(code: str):
    return _require_plugin(code).get_grammar_engine()


def _sections(plugin) -> list[str]:
    """Только разделы с реальным контентом, а не заявленные в метаданных."""
    sections: list[str] = []
    # У плагинов есть vocab_*.json; у en словарь лежит в english/data.
    has_vocab = bool(getattr(plugin, "freq_sets", None) or getattr(plugin, "cefr_levels", None))
    if has_vocab:
        sections.extend(["words"])
        if getattr(plugin, "cefr_levels", None):
            sections.append("cefr")
        if getattr(plugin, "freq_sets", None):
            sections.append("frequency")
        sections.append("reading")
    engine = _engine(plugin.code)
    if engine and hasattr(engine, "levels") and engine.levels():
        sections.append("grammar")
    if engine and hasattr(engine, "tables") and engine.tables():
        sections.append("tables")
    if plugin.code == "en":
        # Мёрфи лежит в english/grammar, а не в плагине, но он реально доступен.
        sections.extend(["grammar", "warehouse", "verbs", "books", "thematic"])
    return list(dict.fromkeys(sections))


def _known_slugs(db: Session, code: str, pilot_id: int) -> set[str]:
    if not pilot_id:
        return set()
    rows = (
        db.query(LanguageWordProgress.slug)
        .filter(LanguageWordProgress.pilot_id == pilot_id, LanguageWordProgress.language == code)
        .all()
    )
    return {r[0] for r in rows}


def _word_id(slug: str) -> int:
    """Стабильный числовой id для экранов, которые ждут number (не индекс файла)."""
    return zlib.crc32(slug.encode("utf-8")) & 0x7FFFFFFF


def _fold(value: str) -> str:
    plain = unicodedata.normalize("NFKD", value.strip().lower())
    return "".join(ch for ch in plain if not unicodedata.combining(ch)).replace("ß", "ss")


def _variants(value: str, code: str) -> list[str]:
    """Допустимые написания для вписанного ответа: умлаут можно раскрыть.

    Для вариантов с выбором кнопкой эта запись НЕ применяется — там написание
    сверяется точно (ä ≠ ae, ß ≠ ss), как в десктопном уроке.
    """
    out = {value}
    pairs = {
        "de": (("ä", "ae"), ("ö", "oe"), ("ü", "ue")),
        "es": (("á", "a"), ("é", "e"), ("í", "i"), ("ó", "o"), ("ú", "u"), ("ñ", "n")),
        "fr": (("à", "a"), ("é", "e"), ("è", "e"), ("ê", "e"), ("ç", "c"), ("ù", "u")),
        "it": (("à", "a"), ("è", "e"), ("é", "e"), ("ì", "i"), ("ò", "o"), ("ù", "u")),
    }.get(code, ())
    for chars, latin in pairs:
        for item in list(out):
            out.add(item.replace(chars, latin))
            out.add(item.replace(latin, chars))
    out.add(_fold(value))
    return sorted(out)


def _accepted_answers(code: str, answers: list[str], typ: str) -> list[str]:
    """Эталон для проверки: кнопки — точное написание, ввод — мягче."""
    out = list(dict.fromkeys(item.strip() for item in answers if item.strip()))
    if typ in {"fill", "transform"}:
        for item in list(out):
            for variant in _variants(item, code):
                if variant not in out:
                    out.append(variant)
    elif typ == "reorder":
        # Порядок слов проверяем без знаков препинания.
        for item in list(out):
            bare = item.rstrip(".!?")
            if bare not in out:
                out.append(bare)
    return out


def _serialize(
    entry,
    code: str,
    known: set[str] | None = None,
    worked: set[str] | None = None,
) -> dict[str, Any]:
    ru = list(entry.translations.get("ru") or [])
    en = list(entry.translations.get("en") or [])
    gloss = ru or en
    examples = [
        {
            "en": ex.text,
            "text": ex.text,
            "ru": ex.translation,
            "translation": ex.translation,
            "context": ex.text,
            "context_ru": ex.translation,
        }
        for ex in (entry.examples or [])
    ]
    first = examples[0] if examples else {}
    slug = entry.slug
    return {
        "id": _word_id(slug),
        "slug": slug,
        "word": entry.lemma,
        "translation": "; ".join(gloss),
        "ru": "; ".join(ru),
        "example": first.get("en", ""),
        "example_ru": first.get("ru", ""),
        "ipa": entry.ipa or "",
        "respelling": entry.respelling or "",
        "pos": entry.pos or "",
        "rank": int(entry.frequency_rank or 0),
        "cefr": entry.cefr_level or "",
        "difficulty": entry.cefr_level or "",
        "definition": "",
        "notes": [],
        "guide": "",
        "known": slug in (known or set()),
        "worked": course.word_key(slug) in (worked or set()),
        "wh_state": "",
        "sentences": examples,
        "sets": [entry.frequency_band] if entry.frequency_band else [],
    }


def _find_word(source, needle: str):
    slug = needle.strip()
    word = source.get_word(slug)
    if word:
        return word
    found = source.search(slug)
    if found:
        return found[0] if hasattr(found[0], "lemma") else source.get_word(found[0])
    lower = _fold(slug)
    for candidate in source.get_all_slugs():
        if _fold(candidate) == lower:
            return source.get_word(candidate)
    return None


# --- Профиль языка ---------------------------------------------------------

@router.get("")
def language_profile(code: str) -> dict[str, Any]:
    plugin = _require_plugin(code)
    engine = _engine(code)
    source = _vocab(code)
    has_lessons = engine is not None and hasattr(engine, "lessons")
    levels = engine.levels() if engine and hasattr(engine, "levels") else []
    all_lessons = engine.lessons() if has_lessons else []
    lesson_count = len(all_lessons)
    drill_count = sum(len(lesson.get("drills") or []) for lesson in all_lessons)
    with_gloss = {
        lang: sum(1 for w in source._words.values() if w.translations.get(lang))
        for lang in ("ru", "en")
    }
    return {
        "code": code,
        "name": plugin.name_target,
        "native_name": plugin.name_native,
        "flag": plugin.flag_emoji,
        "sections": _sections(plugin),
        "counts": {
            "vocab": len(source._words),
            "examples": sum(len(w.examples) for w in source._words.values()),
            "levels": len(levels),
            "lessons": lesson_count,
            "drills": drill_count,
            "tables": len(engine.tables()) if engine and hasattr(engine, "tables") else 0,
        },
        "glosses": with_gloss,
    }


# --- Слова и наборы --------------------------------------------------------

@router.get("/sets")
def language_sets(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict[str, Any]]:
    plugin = _require_plugin(code)
    source = _vocab(code)
    known = _known_slugs(db, code, pilot.id if pilot else 0)
    out = []
    for freq in plugin.freq_sets:
        slugs = source.get_slugs_by_freq_band(freq.id)
        if not slugs:
            continue  # заявленный, но не наполненный набор не показываем
        have = len(set(slugs) & known)
        out.append(
            {
                "id": freq.id,
                "title": freq.name_target,
                "name": freq.name_en,
                "total": len(slugs),
                "known": have,
                "pct": round(have * 100 / len(slugs)),
                "unlocked": True,
                "hint": "",
            }
        )
    return out


@router.get("/sets/{set_id}")
def language_set_words(
    code: str,
    set_id: str,
    q: str = "",
    offset: int = 0,
    limit: int = Query(24, ge=1, le=120),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    source = _vocab(code)
    slugs = source.get_slugs_by_freq_band(set_id)
    if not slugs:
        raise HTTPException(404, "unknown set")
    pid = pilot.id if pilot else 0
    known = _known_slugs(db, code, pid)
    worked = course.worked_keys(db, pid, code, "word")
    needle = q.strip().casefold()
    if needle:
        slugs = [s for s in slugs if needle in s.casefold()]
    slugs = course.unworked_first(slugs, course.word_key, worked)
    items = []
    for slug in slugs[max(0, offset) : max(0, offset) + limit]:
        entry = source.get_word(slug)
        if entry:
            items.append(_serialize(entry, code, known, worked))
    return {"set_id": set_id, "total": len(slugs), "offset": offset, "items": items, "unlocked": True}


@router.get("/cefr/levels")
def language_cefr_levels(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    plugin = _require_plugin(code)
    source = _vocab(code)
    known = _known_slugs(db, code, pilot.id if pilot else 0)
    rows = []
    for level in plugin.cefr_levels:
        slugs = source.get_slugs_by_cefr(level)
        if not slugs:
            continue
        have = len(set(slugs) & known)
        rows.append(
            {
                "id": level,
                "title": level,
                "total": len(slugs),
                "known": have,
                "pct": round(have * 100 / len(slugs)),
                "unlocked": True,
            }
        )
    return {"total": len(rows), "levels": rows}


@router.get("/cefr/{level}")
def language_cefr_words(
    code: str,
    level: str,
    q: str = "",
    page: int = 0,
    page_size: int = Query(24, ge=1, le=120),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    source = _vocab(code)
    slugs = source.get_slugs_by_cefr(level.upper())
    if not slugs:
        raise HTTPException(404, "unknown level")
    pid = pilot.id if pilot else 0
    known = _known_slugs(db, code, pid)
    worked = course.worked_keys(db, pid, code, "word")
    needle = q.strip().casefold()
    if needle:
        slugs = [s for s in slugs if needle in s.casefold()]
    slugs = course.unworked_first(slugs, course.word_key, worked)
    start = max(0, page) * page_size
    items = []
    for slug in slugs[start : start + page_size]:
        entry = source.get_word(slug)
        if entry:
            items.append(_serialize(entry, code, known, worked))
    return {
        "level": level.upper(),
        "title": level.upper(),
        "total": len(slugs),
        "known": len(set(slugs) & known),
        "page": page,
        "pages": (len(slugs) + page_size - 1) // page_size,
        "words": items,
        "unlocked": True,
    }


@router.get("/lookup")
def language_lookup(
    code: str,
    q: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    source = _vocab(code)
    entry = _find_word(source, q)
    if not entry:
        raise HTTPException(404, "word not found")
    known = _known_slugs(db, code, pilot.id if pilot else 0)
    return _serialize(entry, code, known)


@router.get("/words/{slug}")
def language_word(
    code: str,
    slug: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    source = _vocab(code)
    entry = source.get_word(slug) or _find_word(source, slug)
    if not entry:
        raise HTTPException(404, "word not found")
    known = _known_slugs(db, code, pilot.id if pilot else 0)
    return _serialize(entry, code, known)


@router.post("/known")
def language_known(
    code: str,
    body: KnownIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    slug = body.slug.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    row = (
        db.query(LanguageWordProgress)
        .filter_by(pilot_id=pilot.id, language=code, slug=slug)
        .first()
    )
    if row is None:
        row = LanguageWordProgress(pilot_id=pilot.id, language=code, slug=slug)
        db.add(row)
    row.known = bool(body.known)
    db.commit()
    return {"ok": True, "known": row.known, "wh_state": "known" if row.known else ""}


# --- Грамматика плагина ----------------------------------------------------

def _lesson_row(code: str, lesson: dict, order: int) -> dict[str, Any]:
    return {
        "id": lesson.get("id", ""),
        "n": int(lesson.get("order") or order),
        "level": lesson.get("level", ""),
        "module": lesson.get("subtitle", "") or ", ".join(lesson.get("topics") or []),
        "title": lesson.get("title", ""),
        "en": "",
        "summary": lesson.get("subtitle", ""),
        "theory_count": len(lesson.get("theory") or []),
        "exercise_count": len(lesson.get("drills") or []),
    }


def _grammar_engine(code: str):
    _require_plugin(code)
    engine = _engine(code)
    if not engine or not hasattr(engine, "levels"):
        raise HTTPException(404, "no plugin grammar for this language")
    return engine


@router.get("/grammar/levels")
def grammar_levels(code: str) -> list[dict[str, Any]]:
    return _grammar_engine(code).levels()


@router.get("/grammar/lessons")
def grammar_lesson_list(
    code: str,
    level: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    engine = _grammar_engine(code)
    summaries = engine.lesson_summaries(level.upper()) if level and hasattr(engine, "lesson_summaries") else []
    if not summaries and engine:
        summaries = [
            _lesson_row(code, lesson, i)
            for i, lesson in enumerate(engine.lessons(level.upper() or None), 1)
        ]
    else:
        summaries = [
            {
                "id": row.get("id", ""),
                "n": int(row.get("order") or i),
                "level": row.get("level", level.upper()),
                "module": row.get("subtitle", "") or ", ".join(row.get("topics") or []),
                "title": row.get("title", ""),
                "en": "",
                "summary": row.get("subtitle", ""),
                "theory_count": 0,
                "exercise_count": int(row.get("drill_count") or 0),
            }
            for i, row in enumerate(summaries, 1)
        ]
    worked = course.worked_keys(db, pilot.id if pilot else 0, code, "lesson")
    summaries = course.unworked_first(
        summaries, lambda row: course.lesson_key(str(row.get("id") or "")), worked
    )
    for row in summaries:
        row["worked"] = course.lesson_key(str(row.get("id") or "")) in worked
    return {"total": len(summaries), "levels": [row["level"] for row in summaries], "lessons": summaries}


@router.get("/grammar/lessons/{lesson_id}")
def grammar_lesson_detail(
    code: str,
    lesson_id: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    engine = _grammar_engine(code)
    lesson = engine.lesson(lesson_id)
    if not lesson:
        raise HTTPException(404, "lesson not found")
    bridge = engine.bridge(lesson_id) if engine else {}
    theory = []
    examples = []
    for block in lesson.get("theory") or []:
        kind = block.get("kind")
        if kind == "text":
            theory.append({"p": block.get("text", "")})
        elif kind == "rule":
            theory.append({"h": block.get("title", ""), "p": block.get("text", "")})
        elif kind == "table":
            table = engine.table(block.get("ref", "")) if engine else None
            if table:
                theory.append(
                    {
                        "h": table.get("title", ""),
                        "table": {"head": table.get("columns", []), "rows": table.get("rows", [])},
                    }
                )
        elif kind == "example":
            examples.append(
                {
                    "en": block.get("de", "") or block.get("text", ""),
                    "ru": block.get("ru", "") or block.get("translation", ""),
                }
            )
    drills = []
    for drill in lesson.get("drills") or []:
        answers = drill.get("answer") or []
        if isinstance(answers, str):
            answers = [answers]
        typ = str(drill.get("type", "fill"))
        drills.append(
            {
                "id": drill.get("id", ""),
                "type": typ,
                "q": drill.get("prompt", ""),
                "options": list(drill.get("options") or []),
                "a": _accepted_answers(code, [str(item) for item in answers], typ),
                "why": drill.get("why", ""),
            }
        )
    trap = bridge.get("trap")
    can_do = bridge.get("can_do")
    pid = pilot.id if pilot else 0
    worked = course.worked_keys(db, pid, code)
    for drill in drills:
        drill["worked"] = course.exercise_key(lesson_id, str(drill.get("id") or "")) in worked
    return {
        **_lesson_row(code, lesson, int(lesson.get("order") or 0)),
        "worked": course.lesson_key(lesson_id) in worked,
        "can_do": [can_do] if isinstance(can_do, str) else list(can_do or []),
        "bridge": bridge.get("bridge", ""),
        "traps": [{"bad": "", "good": "", "why": trap}] if trap else [],
        "theory": theory,
        "examples": examples,
        "exercises": drills,
    }


@router.get("/grammar/tables")
def grammar_tables(code: str, level: str = "") -> list[dict[str, Any]]:
    engine = _grammar_engine(code)
    return engine.tables(level.upper() or None) if hasattr(engine, "tables") else []


@router.post("/grammar/check")
def grammar_check(
    code: str,
    body: GrammarCheckIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Проверка ответа по данным движка языка.

    Кнопки сверяются точно (ä ≠ ae, ß ≠ ss); вписанный ответ допускает
    раскрытый умлаут, а порядок слов — без знаков препинания. Движок плагина
    даёт объяснение «почему» и эталон, но его внутренняя нормализация слишком
    мягкая для кнопок, поэтому итоговое решение принимается здесь.
    """
    engine = _grammar_engine(code)
    lesson = engine.lesson(body.lesson_id)
    if not lesson:
        raise HTTPException(404, "lesson not found")
    drill = next(
        (d for d in lesson.get("drills") or [] if d.get("id") == body.drill_id),
        None,
    )
    if drill is None:
        raise HTTPException(404, "drill not found")
    from stamina.languages.core.base import Exercise

    expected = drill.get("answer") or []
    if isinstance(expected, str):
        expected = [expected]
    exercise = Exercise(
        id=str(drill.get("id", "")),
        topic_id=body.lesson_id,
        type=str(drill.get("type", "fill")),
        prompt=str(drill.get("prompt", "")),
        expected_answer=[str(a) for a in expected],
        options=[str(o) for o in drill.get("options") or []],
        metadata={"why": drill.get("why", ""), "lesson_id": body.lesson_id},
    )
    verdict = engine.validate_answer(exercise, body.answer.strip())
    typ = str(drill.get("type", "fill"))
    expected_strings = [str(a) for a in expected]
    accepted = _accepted_answers(code, expected_strings, typ)
    correct = body.answer.strip() in accepted
    if correct and pilot:
        course.mark_worked(
            db, pilot.id, code, "exercise",
            course.exercise_key(body.lesson_id, str(drill.get("id") or body.drill_id)),
        )
        course.finish_lesson(
            db,
            pilot.id,
            code,
            body.lesson_id,
            [str(d.get("id") or "") for d in lesson.get("drills") or [] if d.get("id")],
        )
    return {
        "correct": correct,
        "score": 1.0 if correct else 0.0,
        "feedback": "" if correct else (str(drill.get("why") or "") or verdict.feedback or ""),
        "correct_answer": expected_strings[0] if expected_strings else verdict.correct_answer,
        "answers": expected_strings,
    }
