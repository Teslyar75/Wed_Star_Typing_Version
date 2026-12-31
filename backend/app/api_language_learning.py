"""Обучение языкам из плагинов основного приложения (не английский).

Мобильный клиент не хранит словари и правила: сервер читает плагины read-only
и отдаёт те же данные, что десктоп, — слова, частотные наборы, уровни, уроки,
таблицы и проверку ответов движком конкретного языка. Прогресс «знаю» живёт в
общем аккаунте, а не в телефоне.
"""
from __future__ import annotations

import unicodedata
import zlib
from datetime import date
from functools import lru_cache
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth_deps import get_current_pilot, get_optional_pilot
from app.config import settings
from app.stamina_registry import registry
from app.content_source import get_content_source, get_vocab_source

#: Словари из общей базы (см. `db_vocab.py`). Флаг — в настройках.
CONTENT_VOCAB_FROM_DB = bool(getattr(settings, "content_vocab_from_db", True))
from app.db import get_db
from app.language_overview import build_overview, build_sectors, study_slugs
from app.language_progress import (
    DEFAULT_SETTINGS,
    set_mark,
    sort_rows,
    LanguageWordProgress,  # noqa: F401  (регистрация модели на Base)
    known_slugs,
    load_progress,
)
from app.pilots import Pilot
from app import course_progress as course
from app import localize, study_log, word_sort

router = APIRouter(prefix="/api/languages/{code}", tags=["language-learning"])

#: Языки, которые умеет веб-раздел «Иностранные языки». Новый плагин на десктопе
#: появляется здесь добавлением кода: иначе неизвестный код — честный 404.
#: `en` тоже здесь: раздел показывает английский в общем списке и использует
#: те же словарь/повторение/склад, что и остальные плагины.
LEARNABLE_CODES = ("de", "fr", "es", "it", "en")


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
    try:
        return registry().get(code)
    except Exception:
        return None


def _require_plugin(code: str):
    """Плагин языка: 404 — такого языка нет, 503 — движка нет рядом с сервером."""
    if code.lower() not in LEARNABLE_CODES:
        raise HTTPException(404, "unknown learning language")
    # For HTTP content source, stamina might not be available locally
    source = get_content_source()
    if hasattr(source, '_get_registry'):  # LocalStaminaSource
        if not settings.stamina_available():
            raise HTTPException(
                503,
                detail={
                    "code": "engine_unavailable",
                    "message": "Движок языков (stamina) не найден рядом с веб-сервером.",
                },
            )
    plugin = _plugin(code)
    if plugin is None:
        # Try to get from content source
        meta = source.language(code)
        if meta is None:
            raise HTTPException(
                503,
                detail={
                    "code": "language_plugin_unavailable",
                    "message": f"Плагин языка {code} не загрузился.",
                },
            )
        # Create a minimal plugin-like object for metadata
        from types import SimpleNamespace
        plugin = SimpleNamespace(
            code=meta.code,
            name_native=meta.name_native,
            name_target=meta.name_target,
            flag_emoji=meta.flag_emoji,
            cefr_levels=meta.cefr_levels,
            freq_sets=[
                SimpleNamespace(
                    id=f.id,
                    size=f.size,
                    name_en=f.name_en,
                    name_target=f.name_target,
                    short_code=f.short_code,
                )
                for f in meta.freq_sets
            ],
            thematic_sets=meta.thematic_sets,
        )
    return plugin


def _db_vocab_ready(code: str) -> bool:
    """Есть ли словарь языка в общей базе (сид из десктопа выполнен)."""
    try:
        from app.db_vocab import DbVocabSource

        return DbVocabSource(code).count_all() > 0
    except Exception:  # noqa: BLE001 — база может быть недоступна, это не повод падать
        return False


def _vocab(code: str):
    """Словарь языка: из общей базы, иначе прежний путь.

    Целевой режим — база (`seed_vocab.py` кладёт словари из релиза десктопа).
    Откат оставлен на случай пустой таблицы: пока сид не выполнен, работает
    прежний источник, чтобы языковая зона не пропадала.
    """
    if CONTENT_VOCAB_FROM_DB and _db_vocab_ready(code):
        from app.db_vocab import DbVocabSource

        return DbVocabSource(code)
    return get_vocab_source(code)


def _engine(code: str):
    """Get grammar engine - only available with local stamina."""
    source = get_content_source()
    if hasattr(source, '_get_engine'):
        return source._get_engine(code)
    # For HTTP source, grammar engine operations are handled differently
    # This will raise when grammar endpoints are called without local stamina
    raise HTTPException(
        503,
        detail={
            "code": "grammar_engine_unavailable",
            "message": "Грамматический движок недоступен в режиме HTTP контента.",
        },
    )


def _engine_or_none(code: str):
    """Движок для справки о разделах: его отсутствие не должно ронять профиль."""
    try:
        return _engine(code)
    except HTTPException:
        return None
    except Exception:
        return None


#: Разделы, которые есть только у английского: он живёт отдельным пакетом
#: `stamina/english` со своими API (склад, глаголы, книга). Это возможности
#: отсека, а не наполнение склада: пустой склад — всё равно раздел.
EN_ONLY_SECTIONS = ("warehouse", "verbs", "phrasal", "word_formation", "books")


def _english_content_present() -> bool:
    """Есть ли на диске английский контент (словарь и грамматика)."""
    root = settings.repo_root()
    english = root / "stamina" / "english"
    return (english / "data" / "vocab.json").is_file() or (
        english / "grammar" / "lessons" / "index.json"
    ).is_file()


def _english_grammar_present() -> bool:
    """У английского грамматика своя (`stamina.english.grammar`), не движок плагина."""
    root = settings.repo_root()
    return (root / "stamina" / "english" / "grammar" / "lessons" / "index.json").is_file()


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
    engine = _engine_or_none(plugin.code)
    if engine and hasattr(engine, "levels") and engine.levels():
        sections.append("grammar")
    if engine and hasattr(engine, "tables") and engine.tables():
        sections.append("tables")
    # Английский — отдельный пакет с собственными разделами (склад, глаголы, книга).
    if plugin.code == "en" and _english_content_present():
        sections.extend(EN_ONLY_SECTIONS)
        # У него грамматика не через движок плагина (у EnglishGrammarEngine нет levels()).
        if _english_grammar_present() and "grammar" not in sections:
            sections.append("grammar")
    return list(dict.fromkeys(sections))


def _get_vocab_counts(source, code: str) -> tuple[int, int]:
    """Get vocab count and examples count from source."""
    if hasattr(source, '_words'):  # Local source
        return len(source._words), sum(len(w.examples) for w in source._words.values())
    # For HTTP source, we'd need to fetch counts - fallback to 0 for now
    return 0, 0


def _known_slugs(db: Session, code: str, pilot_id: int) -> set[str]:
    return known_slugs(db, pilot_id, code)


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
    gloss = (en or ru) if localize.ui_lang.get() == "en" else (ru or en)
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
    vocab_count, examples_count = _get_vocab_counts(source, code)
    with_gloss = {"ru": 0, "en": 0}
    if hasattr(source, '_words'):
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
            "vocab": vocab_count,
            "examples": examples_count,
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
    mark: str = "",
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
    extra: dict[str, Any] = {}
    if mark in word_sort.VIEWS:
        slugs, extra["marks"] = word_sort.pick(slugs, sort_rows(db, pid, code), mark)
        extra["mark"] = mark
    items = []
    for slug in slugs[max(0, offset) : max(0, offset) + limit]:
        entry = source.get_word(slug)
        if entry:
            items.append(_serialize(entry, code, known, worked))
    return {"set_id": set_id, "total": len(slugs), "offset": offset, "items": items, "unlocked": True, **extra}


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
    mark: str = "",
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
    extra: dict[str, Any] = {}
    if mark in word_sort.VIEWS:
        slugs, extra["marks"] = word_sort.pick(slugs, sort_rows(db, pid, code), mark)
        extra["mark"] = mark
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
        **extra,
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
    mark = word_sort.mark_of(sort_rows(db, pilot.id if pilot else 0, code).get(entry.slug))
    return {**_serialize(entry, code, known), "mark": mark}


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
    mark = word_sort.mark_of(sort_rows(db, pilot.id if pilot else 0, code).get(entry.slug))
    return {**_serialize(entry, code, known), "mark": mark}


class MarkIn(BaseModel):
    slug: str
    mark: str = Field(default="", pattern="^(known|unknown|)$")


@router.post("/mark")
def language_mark(
    code: str,
    body: MarkIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Быстрая сортировка, как /api/english/mark: known | unknown | "" (в конец основного списка)."""
    _require_plugin(code)
    slug = body.slug.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    progress = load_progress(db, pilot.id, code)
    if progress.is_known(slug) != (body.mark == "known"):
        progress.set_known(slug, body.mark == "known")
    if body.mark != "known":
        set_mark(db, pilot.id, code, slug, body.mark)
    return {"ok": True, "slug": slug, "mark": body.mark, "known": body.mark == "known"}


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
    progress = load_progress(db, pilot.id, code)
    progress.set_known(slug, bool(body.known))
    xp = int(progress.data["xp"].get("total", 0) or 0)
    return {
        "ok": True,
        "known": progress.is_known(slug),
        "wh_state": str((progress.data.get("words") or {}).get(slug, {}).get("wh_state") or ""),
        "xp": xp,
    }


class PracticeIn(BaseModel):
    source: str = "set"
    set_id: str | None = None
    length: int = 10
    slugs: list[str] | None = None


class PracticeAnswerIn(BaseModel):
    slug: str
    ok: bool = False
    mode: str = "choice"


def _mission_out(mission) -> dict[str, Any]:
    """Миссия MissionGenerator → карта, которую ждёт фронтенд (choice/fill)."""
    expected = mission.expected
    expected_list = [expected] if isinstance(expected, str) else list(expected or [])
    return {
        "slug": mission.slug,
        "mode": mission.mode,
        "type": "choice" if mission.mode == "choice" else "fill",
        "prompt": mission.prompt,
        "options": list(mission.options or []),
        "answer": expected_list,
        "why": "",
        "word": (mission.word.lemma if mission.word else "") or "",
    }


@router.post("/practice")
def language_practice(
    code: str,
    body: PracticeIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Миссии практики: источник (set | due | mistakes) → сессия через MissionGenerator."""
    plugin = _require_plugin(code)
    progress = load_progress(db, pilot.id, code)
    vocab = _vocab(code)

    source = body.source if body.source in ("set", "due", "mistakes") else "set"
    slugs: list[str] = []
    if source == "set":
        if not body.set_id:
            raise HTTPException(422, "set_id is required for source=set")
        chosen = next((f for f in plugin.freq_sets if f.id == body.set_id), None)
        if chosen is None:
            raise HTTPException(404, "set not found")
        slugs = list(vocab.get_slugs_by_freq_band(body.set_id)[: chosen.size])
    elif source == "due":
        slugs = progress.get_due_cards(list(progress.data.get("cards") or {}), 200)
    elif source == "mistakes":
        slugs = list(progress.mistakes(7))

    missions: list[dict[str, Any]] = []
    if slugs:
        from stamina.languages.core import MissionGenerator

        generator = MissionGenerator(vocab, progress, progress.settings)
        built = generator.generate_session(slugs, new_limit=body.length, review_limit=body.length)
        missions = [ _mission_out(m) for m in built[: body.length] ]
        if not missions:
            built = generator.cards_session(slugs, body.length)
            missions = [ _mission_out(m) for m in built[: body.length] ]

    return {"missions": missions, "source": source, "slugs": slugs, "total": len(missions)}


@router.post("/practice/answer")
def language_practice_answer(
    code: str,
    body: PracticeAnswerIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Отметить попытку практики: true — правильный ответ (XP), false — ошибка (шлейф)."""
    _require_plugin(code)
    progress = load_progress(db, pilot.id, code)
    slug = body.slug.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    progress.record_attempt(slug, bool(body.ok), body.mode)
    return {"ok": True, "slug": slug, "correct": bool(body.ok)}


# --- Слово дня (word-of-day) -----------------------------------------------

@router.get("/word-of-day")
def language_word_of_day(code: str) -> dict[str, Any]:
    """Слово дня для обзора языка: детерминированный выбор по дню, как на десктопе."""
    plugin = _require_plugin(code)
    source = _vocab(code)
    slugs = [s for s in (source.get_all_slugs() or []) if s]
    if not slugs:
        return {"id": 0, "word": "", "translation": "", "example": "", "rank": 0, "pos": ""}
    idx = date.today().toordinal() % len(slugs)
    word = source.get_word(slugs[idx])
    if word is None:
        return {"id": 0, "word": "", "translation": "", "example": "", "rank": 0, "pos": ""}
    ru, en = list(word.translations.get("ru") or []), list(word.translations.get("en") or [])
    gloss = (en or ru) if localize.ui_lang.get() == "en" else (ru or en)
    return {
        "id": _word_id(word.slug),
        "word": word.lemma,
        "translation": "; ".join(gloss),
        "example": (word.examples[0].text if word.examples else "") or "",
        "rank": int(word.frequency_rank or 0),
        "pos": word.pos or "",
    }


# --- Повторение (review) --------------------------------------------------

class ReviewIn(BaseModel):
    slug: str
    quality: int = 0


def _warehouse_rows(
    source,
    code: str,
    progress,
    slugs: list[str],
) -> list[dict[str, Any]]:
    """Слова-строки склада: сериализация движка + интервал SM-2 карточки."""
    known = {slug for slug, v in (progress.data.get("words") or {}).items() if (v or {}).get("known")}
    out: list[dict[str, Any]] = []
    for slug in slugs:
        entry = source.get_word(slug)
        if entry is None:
            continue
        row = _serialize(entry, code, known)
        row["interval"] = progress.get_card(slug).interval
        out.append(row)
    return out


@router.get("/review")
def language_review(
    code: str,
    limit: int = Query(40, ge=1, le=120),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict[str, Any]]:
    """Очередь повторения: due-карточки языка по SM-2 - экран 'Проверка' отсека."""
    _require_plugin(code)
    source = _vocab(code)
    progress = load_progress(db, pilot.id if pilot else 0, code)
    slugs = [s for s in (source.get_all_slugs() or []) if s]
    due = progress.get_due_cards(slugs, limit=limit)
    return _warehouse_rows(source, code, progress, due)


@router.post("/review")
def language_review_grade(
    code: str,
    body: ReviewIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Оценить карточку повторения: SM-2 интервал + попытка в журнал (порт десктопного _grade_review)."""
    _require_plugin(code)
    progress = load_progress(db, pilot.id, code)
    slug = body.slug.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    card = progress.get_card(slug)
    from stamina.languages.core.scheduler import SM2Scheduler

    updated = SM2Scheduler.next_interval(card, int(body.quality))
    progress.update_card(slug, updated)
    progress.record_attempt(slug, int(body.quality) >= 3, "review", quality=int(body.quality))
    return {
        "ease": updated.ease_factor,
        "interval": updated.interval,
        "reps": updated.repetitions,
        "due": updated.due_date.isoformat() if updated.due_date else None,
        "preview_days": updated.interval,
    }


# --- Склад (warehouse) ----------------------------------------------------

@router.get("/warehouse")
def language_warehouse(
    code: str,
    q: str = "",
    limit: int = Query(40, ge=1, le=120),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict[str, Any]]:
    """Склад отсека: due-карточки (или поиск по слагу/лемме) со интервалами."""
    _require_plugin(code)
    source = _vocab(code)
    progress = load_progress(db, pilot.id if pilot else 0, code)
    slugs_all = [s for s in (source.get_all_slugs() or []) if s]
    needle = q.strip().casefold()
    if needle:
        picked: list[str] = []
        for slug in slugs_all:
            entry = source.get_word(slug)
            hay = slug.casefold()
            if entry is not None and entry.lemma:
                hay = f"{slug} {entry.lemma}".casefold()
            if needle in hay:
                picked.append(slug)
            if len(picked) >= limit:
                break
        return _warehouse_rows(source, code, progress, picked)
    return _warehouse_rows(source, code, progress, progress.get_due_cards(slugs_all, limit=limit))



def _cefr_stars(level: str) -> int:
    lv = (level or "").upper()
    if lv.startswith("C"):
        return 3
    if lv.startswith("B"):
        return 2
    return 1


class WarehouseMoveIn(BaseModel):
    slug: str
    state: str


class WarehouseAttemptIn(BaseModel):
    slug: str
    score: int = 0
    goal: int | None = None


@router.get("/warehouse/cards")
def language_warehouse_cards(
    code: str,
    state: str = "shelf",
    diff: int = 0,
    q: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Полка / в работе / отработано / сегодня — тот же склад, что у английского."""
    _require_plugin(code)
    source = _vocab(code)
    progress = load_progress(db, pilot.id, code)
    words = progress.data.get("words") or {}
    want = state if state in ("shelf", "away", "done", "today") else "shelf"
    needle = q.strip().casefold()
    counts = {"shelf": 0, "away": 0, "done": 0, "today": 0}
    cards: list[dict[str, Any]] = []
    known: set[str] = set()
    for slug, item in words.items():
        if not isinstance(item, dict) or not item.get("known"):
            continue
        known.add(str(slug))
        st = str(item.get("wh_state") or "shelf")
        if st not in ("shelf", "away", "done"):
            st = "shelf"
        filled = int(item.get("q_filled") or 0)
        counts[st] += 1
        if st in ("shelf", "away") and filled > 0:
            counts["today"] += 1
        if want == "today":
            if not (st in ("shelf", "away") and filled > 0):
                continue
        elif st != want:
            continue
        entry = source.get_word(str(slug))
        if entry is None:
            continue
        entry_lang = str(getattr(entry, "language", "") or code)
        if entry_lang != code:
            continue
        stars_n = _cefr_stars(entry.cefr_level or "")
        if diff in (1, 2, 3) and stars_n != diff:
            continue
        if needle:
            gloss = " ".join(entry.translations.get("ru") or [])
            hay = f"{slug} {entry.lemma or ''} {gloss}".casefold()
            if needle not in hay:
                continue
        row = _serialize(entry, code, known)
        row["lang"] = code
        row["wh_state"] = st
        row["q_filled"] = filled
        row["q_goal"] = int(item.get("q_goal") or 20)
        row["wh_stars"] = int(item.get("wh_stars") or 0)
        row["diff"] = stars_n
        row["difficulty_n"] = stars_n
        row["n_sents"] = len(row.get("sentences") or [])
        cards.append(row)
    cards.sort(key=lambda row: (int(row.get("rank") or 10**9), str(row.get("word") or "")))
    return {"cards": cards, "counts": counts}


@router.post("/warehouse/move")
def language_warehouse_move(
    code: str,
    body: WarehouseMoveIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    slug = body.slug.strip()
    state = body.state.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    if state not in ("shelf", "away", "set", "done"):
        raise HTTPException(400, "bad state")
    progress = load_progress(db, pilot.id, code)
    placed = progress.move_warehouse(slug, state)
    return {"ok": True, "state": placed, "known": progress.is_known(slug)}


@router.post("/warehouse/attempt")
def language_warehouse_attempt(
    code: str,
    body: WarehouseAttemptIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    _require_plugin(code)
    slug = body.slug.strip()
    if not slug:
        raise HTTPException(400, "empty slug")
    progress = load_progress(db, pilot.id, code)
    study_log.add(db, pilot.id, section="warehouse", lang=code, ref=slug, score=int(body.score),
                  ok=int(body.score) >= 80)
    db.commit()
    return progress.record_quality(slug, int(body.score), body.goal)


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


def _grammar_from_source(code: str, source, endpoint: str, **params) -> dict[str, Any] | list[dict[str, Any]]:
    """Get grammar data from content source (for HTTP mode)."""
    if hasattr(source, 'grammar_levels'):  # ContentSource protocol
        method = getattr(source, endpoint)
        return method(code, **params)
    raise HTTPException(503, "Grammar not available in this content source mode")


@router.get("/grammar/levels")
def grammar_levels(code: str) -> list[dict[str, Any]]:
    engine = _engine_or_none(code)
    if engine and hasattr(engine, "levels"):
        return engine.levels()
    # Fallback to content source
    source = get_content_source()
    return _grammar_from_source(code, source, "grammar_levels")


@router.get("/grammar/lessons")
def grammar_lesson_list(
    code: str,
    level: str = "",
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    engine = _engine_or_none(code)
    if engine:
        summaries = engine.lesson_summaries(level.upper()) if level and hasattr(engine, "lesson_summaries") else []
        if not summaries:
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
    else:
        # HTTP mode
        source = get_content_source()
        summaries = _grammar_from_source(code, source, "grammar_lessons", level=level)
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
    engine = _engine_or_none(code)
    if engine:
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
    # HTTP mode
    source = get_content_source()
    lesson = _grammar_from_source(code, source, "grammar_lesson", lesson_id=lesson_id)
    if not lesson:
        raise HTTPException(404, "lesson not found")
    # For HTTP mode, we return the lesson data as-is from the content API
    # The frontend expects the same structure
    return lesson


@router.get("/grammar/tables")
def grammar_tables(code: str, level: str = "") -> list[dict[str, Any]]:
    engine = _engine_or_none(code)
    if engine and hasattr(engine, "tables"):
        return engine.tables(level.upper() or None)
    source = get_content_source()
    return _grammar_from_source(code, source, "grammar_tables", level=level)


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
    engine = _engine_or_none(code)
    if engine:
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
        if pilot:
            study_log.add(db, pilot.id, section="grammar", lang=code, ref=f"{body.lesson_id}:{body.drill_id}",
                          ok=correct, checked=True)
            db.commit()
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
    # HTTP mode
    source = get_content_source()
    return _grammar_from_source(code, source, "grammar_check", lesson_id=body.lesson_id, drill_id=body.drill_id, answer=body.answer)


# --- Прогресс и настройки ----------------------------------------------------

@router.get("/progress")
def language_progress(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Прогресс языка в форме, которую ждёт фронтенд (xp/cards/words/settings)."""
    _require_plugin(code)
    return load_progress(db, pilot.id if pilot else 0, code).to_json()


@router.get("/overview")
def language_overview(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Обзор «КУРС НА СЕГОДНЯ»: due, new_available, streak, best_streak, session_len, sectors."""
    plugin = _require_plugin(code)
    vocab = _vocab(code)
    progress = load_progress(db, pilot.id if pilot else 0, code)
    result = build_overview(progress, study_slugs(plugin, vocab))
    result["sectors"] = build_sectors(plugin, vocab, progress)
    return result


class SettingsIn(BaseModel):
    settings: dict[str, Any]


def _coerce_setting(key: str, value: Any, default: Any) -> Any:
    """Тип настройки берём с эталона: bool → bool, число → int, строка → str."""
    if isinstance(default, bool):
        return bool(value)
    if isinstance(default, int):
        try:
            return max(0, int(value))
        except (TypeError, ValueError):
            return default
    return str(value)


@router.post("/settings")
def language_settings(
    code: str,
    body: SettingsIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Сохранить настройки языка: только известные ключи, тип — как на десктопе."""
    _require_plugin(code)
    progress = load_progress(db, pilot.id, code)
    for key, value in (body.settings or {}).items():
        if key in DEFAULT_SETTINGS:
            progress.data["settings"][key] = _coerce_setting(
                key, value, DEFAULT_SETTINGS[key]
            )
    progress.save()
    return {"settings": dict(progress.settings)}


# --- Чтение вслух (Reading) --------------------------------------------------

def _reading_progress(db: Session, code: str, pilot_id: int):
    return load_progress(db, pilot_id, code)


def _sentence_done(done_keys: set[str], index: int) -> bool:
    """Пара слотов предложения (b{si}0 и b{si}1) — как в английском складе."""
    return f"b{index}0" in done_keys and f"b{index}1" in done_keys


@router.get("/reading/queue")
def reading_queue(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Очередь карточек для чтения: знакомые слова с фразами + первая порция A1."""
    plugin = _require_plugin(code)
    vocab = _vocab(code)
    progress = _reading_progress(db, code, pilot.id if pilot else 0)

    from stamina.languages.core import reading as reading_core

    slugs = reading_core.card_slugs(progress, vocab, plugin)
    slugs = reading_core.queue(progress, slugs)

    items = []
    for i, slug in enumerate(slugs):
        word = vocab.get_word(slug)
        if not word:
            continue
        sents = reading_core.sentences(word)
        if not sents:
            continue
        counts = reading_core.counts(progress, slug, len(sents))
        mark = "✓" if counts.get("filled", 0) >= counts.get("goal", 0) else "·"
        items.append(
            {
                "index": i,
                "slug": slug,
                "word": word.lemma,
                "pos": word.pos or "",
                "rank": word.frequency_rank or 0,
                "sentences_total": len(sents),
                "quality_filled": counts.get("filled", 0),
                "quality_goal": counts.get("goal", 0),
                "mark": mark,
            }
        )
    return {"items": items, "total": len(items)}


@router.get("/reading/sentences/{slug}")
def reading_sentences(
    code: str,
    slug: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Фразы карточки для чтения: какая уже зачтена и какая следующая незакрытая."""
    _require_plugin(code)
    vocab = _vocab(code)
    word = vocab.get_word(slug)
    if not word:
        raise HTTPException(404, "word not found")

    from stamina.languages.core import reading as reading_core
    from stamina.languages.core.sqlite_vocab import gloss_lang, glosses

    sents = reading_core.sentences(word)
    progress = _reading_progress(db, code, pilot.id if pilot else 0)
    counts = reading_core.counts(progress, slug, len(sents))
    done_keys = set(counts.get("done_keys") or ())

    items = []
    next_unread = 0
    for i, sent in enumerate(sents):
        done = _sentence_done(done_keys, i)
        if not done and next_unread == 0:
            next_unread = i
        items.append(
            {
                "index": i,
                "text": sent.text or "",
                "translation": sent.translation or "",
                "quality_done": done,
            }
        )
    return {
        "slug": slug,
        "word": word.lemma,
        "pos": word.pos or "",
        "rank": word.frequency_rank or 0,
        "translation": ", ".join(glosses(word, gloss_lang(progress.settings))),
        "sentences": items,
        "quality_filled": counts.get("filled", 0),
        "quality_goal": counts.get("goal", 0),
        "next_unread_sentence": next_unread,
    }


class ReadingRecordIn(BaseModel):
    slug: str
    score: int = 0
    sentence_index: int = 0
    total_sentences: int = 0
    self_rated: bool = False
    # Распознанные варианты от браузера. Если пришли — балл считает движок
    # десктопа (stamina.english.textutil.score_sentence), как в настольной версии.
    alternatives: list[str] = []


@router.post("/reading/record")
def reading_record(
    code: str,
    body: ReadingRecordIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Засчитать слот чтения (группа B) — тем же правилом, что на десктопе."""
    _require_plugin(code)
    vocab = _vocab(code)
    word = vocab.get_word(body.slug)
    if not word:
        raise HTTPException(404, "word not found")

    from stamina.languages.core import reading as reading_core

    sents = reading_core.sentences(word)
    if not sents:
        raise HTTPException(404, "no sentences for this word")
    index = max(0, min(int(body.sentence_index), len(sents) - 1))
    score = max(0, min(100, int(body.score or 0)))
    progress = _reading_progress(db, code, pilot.id)
    if body.alternatives:
        score, _marks, _heard = reading_core.score_passage(
            word,
            sents[index],
            body.alternatives,
            strictness=str(progress.settings.get("speech_strictness") or "normal"),
        )

    res, key = reading_core.record(
        progress,
        body.slug,
        score,
        index,
        len(sents),
        self_rated=bool(body.self_rated),
    )
    counts = reading_core.counts(progress, body.slug, len(sents))
    return {
        "result": res,
        "slot_key": key,
        "score": score,
        "quality_filled": counts.get("filled", 0),
        "quality_goal": counts.get("goal", 0),
        "next_unread_sentence": next(
            (i for i in range(len(sents)) if not _sentence_done(set(counts.get("done_keys") or ()), i)),
            0,
        ),
    }


# ---------------------------------------------------------------------------
# Карточки предложений из прочитанных книг (единый движок с английским)
# ---------------------------------------------------------------------------


class LangBookSyncIn(BaseModel):
    text_id: int | None = None
    up_to_sentence_id: int | None = None


class LangBookSpeechIn(BaseModel):
    card_id: int
    score: int = 0
    alternatives: list[str] = Field(default_factory=list)


class LangBookGradeIn(BaseModel):
    card_id: int
    grade: int = Field(ge=1, le=5)


@router.get("/book/hub")
def lang_book_hub(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    return book_cards.hub_summary(db, pilot.id, code.lower())


@router.post("/book/sync")
def lang_book_sync(
    code: str,
    body: LangBookSyncIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    from app import book_cards
    from app.text_access import require_read

    if pilot is None:
        raise HTTPException(401, "login required")
    if body.text_id is not None:
        require_read(db, pilot, body.text_id)
    return book_cards.sync_book_cards(
        db,
        pilot.id,
        code.lower(),
        text_id=body.text_id,
        up_to_sentence_id=body.up_to_sentence_id,
    )


@router.get("/book/queue")
def lang_book_queue(
    code: str,
    text_id: int | None = Query(None),
    due_only: bool = Query(True),
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    return book_cards.build_queue(
        db, pilot.id, code.lower(), text_id=text_id, due_only=due_only, limit=limit
    )


@router.post("/book/speech")
def lang_book_speech(
    code: str,
    body: LangBookSpeechIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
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
def lang_book_grade(
    code: str,
    body: LangBookGradeIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    from app import book_cards

    if pilot is None:
        raise HTTPException(401, "login required")
    res = book_cards.grade_card(db, pilot.id, body.card_id, body.grade)
    if res.get("error") == "not_found":
        raise HTTPException(404, "card not found")
    return res
