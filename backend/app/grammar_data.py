"""Только для чтения: уроки грамматики десктопа (Мёрфи и Advanced).

Данные не ведутся внутри веба как источник истины: сервер ищет каталоги
десктопа рядом с репозиторием. Исключение — компактный снимок Advanced в
``backend/app/data/english/grammar/advanced``: он позволяет вебу работать в
Docker без соседнего клона. Явный путь можно задать через
``GRAMMAR_ADVANCED_LESSONS_DIR`` / ``GRAMMAR_LESSONS_DIR``.
"""

from __future__ import annotations

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import settings

SOURCES = ("murphy", "advanced")
_MURPHY_NAME = re.compile(r"^u(\d{3})\.json$")
_MURPHY_ID = re.compile(r"^u\d{3}$")
_ADV_ID = re.compile(r"^adv\d{3}$")

_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'", "`": "'"})
_SPACES = re.compile(r"\s+")


def _candidates() -> list[Path]:
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    out: list[Path] = []
    env = os.environ.get("GRAMMAR_LESSONS_DIR")
    if env:
        out.append(Path(env))
    root = settings.repo_root() if settings is not None else None
    if root is not None:
        root = Path(root)
        out.append(root / "stamina" / "english" / "grammar" / "lessons")
        out.append(root / "grammar" / "lessons")
    for name in ("st-terra", "My_New_Stamina", "My_Stamina"):
        out.append(web_root.parent / name / "stamina" / "english" / "grammar" / "lessons")
    return out


def lessons_dir() -> Path:
    """Каталог Мёрфи (``uNNN.json``); поведение прежнее."""
    candidates = _candidates()
    for path in candidates:
        try:
            if (path / "u001.json").is_file():
                return path
        except OSError:
            continue
    return candidates[0]


def _advanced_candidates() -> list[Path]:
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    out: list[Path] = []
    env = os.environ.get("GRAMMAR_ADVANCED_LESSONS_DIR")
    if env:
        out.append(Path(env))
    english_data = os.environ.get("ENGLISH_DATA_DIR")
    if english_data:
        out.append(Path(english_data) / "grammar" / "advanced")
    # Снимок в репозитории: Docker поднимает backend/app/data/english как /english-data.
    out.append(here.parent / "data" / "english" / "grammar" / "advanced")
    root = settings.repo_root() if settings is not None else None
    if root is not None:
        root = Path(root)
        out.append(root / "stamina" / "english" / "grammar" / "advanced")
        out.append(root / "grammar" / "advanced")
    for name in ("st-terra", "st-terra-advanced-c2", "My_New_Stamina", "My_Stamina"):
        out.append(web_root.parent / name / "stamina" / "english" / "grammar" / "advanced")
    return out


def advanced_lessons_dir() -> Path:
    """Каталог Advanced (``advNNN.json`` + ``index.json``)."""
    candidates = _advanced_candidates()
    for path in candidates:
        try:
            if (path / "index.json").is_file():
                return path
        except OSError:
            continue
    return candidates[0]


def dir_for(source: str | None = None) -> Path:
    return advanced_lessons_dir() if source == "advanced" else lessons_dir()


def source_of(unit_id: str) -> str:
    """Источник по идентификатору: ``adv001`` → Advanced, ``u001`` → Мёрфи."""
    uid = str(unit_id or "").strip().lower()
    if _ADV_ID.fullmatch(uid):
        return "advanced"
    return "murphy"


def _check_source(source: str | None) -> str:
    value = (source or "murphy").strip().lower()
    if value not in SOURCES:
        raise ValueError("source")
    return value


@lru_cache(maxsize=4)
def index(source: str | None = None) -> list[dict]:
    """Лёгкий список уроков: без theory/exercises, чтобы телефон не тянул JSON."""
    src = _check_source(source)
    if src == "advanced":
        return _advanced_index()
    rows: list[dict] = []
    try:
        files = sorted(lessons_dir().glob("u*.json"))
    except OSError:
        return rows
    for path in files:
        match = _MURPHY_NAME.match(path.name)
        if not match:
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(data, dict):
            continue
        rows.append({
            "id": path.stem,
            "n": int(data.get("n") or match.group(1)),
            "level": str(data.get("level") or ""),
            "module": str(data.get("module") or ""),
            "title": str(data.get("title") or data.get("en") or path.stem),
            "en": str(data.get("en") or ""),
            "summary": str(data.get("summary") or ""),
            "theory_count": len(data.get("theory") or []),
            "exercise_count": len(data.get("exercises") or []),
            "source": "murphy",
        })
    return rows


def _advanced_index() -> list[dict]:
    """Индекс одной книги C1/C2; читается один раз, уроки догружаются по одному."""
    rows: list[dict] = []
    base = advanced_lessons_dir()
    try:
        data = json.loads((base / "index.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return rows
    if not isinstance(data, dict):
        return rows
    # Номер на экране — счёт внутри уровня (1..50), а key `advNNN` остаётся
    # стабильным для прогресса. Иначе в C1 после 10-го урока показывался бы 21-й.
    per_level: dict[str, int] = {}
    for unit in data.get("units") or []:
        if not isinstance(unit, dict):
            continue
        uid = str(unit.get("id") or unit.get("n") or "").strip().lower()
        if not _ADV_ID.fullmatch(uid):
            continue
        level = str(unit.get("level") or "").upper()
        per_level[level] = per_level.get(level, 0) + 1
        theory_count = 0
        exercise_count = 0
        try:
            body = json.loads((base / f"{uid}.json").read_text(encoding="utf-8"))
            if isinstance(body, dict):
                theory_count = len(body.get("theory") or [])
                exercise_count = len(body.get("exercises") or [])
        except (OSError, json.JSONDecodeError):
            pass
        rows.append({
            "id": uid,
            "n": uid,
            "number": per_level[level],
            "level": str(unit.get("level") or ""),
            "module": str(unit.get("module") or ""),
            "title": str(unit.get("title") or uid),
            "en": str(unit.get("en") or ""),
            "summary": str(unit.get("summary") or ""),
            "theory_count": theory_count,
            "exercise_count": exercise_count,
            "source": "advanced",
        })
    return rows


def all_index() -> list[dict]:
    """Оба каталога: Мёрфи первым, затем Advanced."""
    return index("murphy") + index("advanced")


@lru_cache(maxsize=4)
def modules(source: str | None = None) -> list[dict]:
    """Описания модулей из index.json без тяжёлых уроков."""
    src = _check_source(source)
    base = advanced_lessons_dir() if src == "advanced" else lessons_dir()
    try:
        data = json.loads((base / "index.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    out: list[dict] = []
    raw_modules = (data.get("modules") or []) if isinstance(data, dict) else []
    for row in raw_modules:
        if not isinstance(row, dict):
            continue
        out.append({
            "id": str(row.get("id") or ""),
            "title": str(row.get("title") or row.get("id") or ""),
            "en": str(row.get("en") or ""),
            "about": str(row.get("about") or ""),
            "level": str(row.get("level") or ""),
            "source": src,
        })
    return out


def lesson(unit_id: str, source: str | None = None) -> dict:
    """Полный урок: theory, таблицы, examples, traps, exercises и vocabulary."""
    uid = str(unit_id or "").strip().lower()
    src = _check_source(source) if source else source_of(uid)
    if src == "advanced":
        if not _ADV_ID.fullmatch(uid):
            raise ValueError("unit_id")
        path = advanced_lessons_dir() / f"{uid}.json"
        if not path.is_file():
            raise FileNotFoundError(uid)
    else:
        if not _MURPHY_ID.fullmatch(uid):
            raise ValueError("unit_id")
        path = lessons_dir() / f"{uid}.json"
        if not path.is_file():
            raise FileNotFoundError(uid)
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("lesson")
    data["id"] = uid
    data["source"] = src
    return data


# -- Проверка ответов: дословно повторяет десктопный stamina.english.grammar.lessons --
def normalize(text: Any) -> str:
    """Регистр, лишние пробелы, апострофы и конечная точка — но не umlaut/ß."""
    s = str(text or "").translate(_APOSTROPHES).strip().lower()
    s = _SPACES.sub(" ", s)
    s = re.sub(r"\s+([,.!?;:])", r"\1", s)
    return s.rstrip(" .!?")


def answer_ok(given: Any, variants: Any) -> bool:
    """Ответ верен, если совпал с любым эталоном после normalize."""
    if isinstance(variants, str):
        variants = [variants]
    g = normalize(given)
    return bool(g) and any(g == normalize(v) for v in (variants or []))


def lesson_answers(ex: dict) -> list[str]:
    """Правильные варианты: у choice — текст верного пункта, не его номер."""
    if ex.get("type") == "choice":
        try:
            return [str(ex["options"][int(ex.get("a", 0))])]
        except (KeyError, IndexError, TypeError, ValueError):
            return []
    a = ex.get("a")
    if isinstance(a, str):
        return [a]
    return [str(x) for x in (a or [])]


def answer_verdict(ex: dict, given: Any, *, allow_index: bool = False) -> tuple[bool, list[str]]:
    """Вердикт + эталонные тексты для показа. `allow_index` — толькоlegacy Мёрфи API."""
    answers = lesson_answers(ex)
    check = list(answers)
    if allow_index and ex.get("type") == "choice":
        raw = ex.get("a")
        if isinstance(raw, int):
            check.append(str(raw))
        elif str(raw or "").isdigit():
            check.append(str(int(raw)))
    return answer_ok(given, check), answers
