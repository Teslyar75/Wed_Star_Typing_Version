"""Только для чтения: уроки Мёрфи из основного проекта.

Данные не копируются в веб-репозиторий: ищем каталог stamina/english/grammar/lessons
среди соседних клонов десктопа. Путь можно задать явно через GRAMMAR_LESSONS_DIR.
"""

from __future__ import annotations

import json
import os
import re
from functools import lru_cache
from pathlib import Path

from app.config import settings

_LESSON_NAME = re.compile(r"^u(\d{3})\.json$")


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
    candidates = _candidates()
    for path in candidates:
        try:
            if (path / "u001.json").is_file():
                return path
        except OSError:
            continue
    return candidates[0]


@lru_cache(maxsize=1)
def index() -> list[dict]:
    """Лёгкий список уроков: без theory/exercises, чтобы телефон не тянул 251 JSON."""
    rows: list[dict] = []
    try:
        files = sorted(lessons_dir().glob("u*.json"))
    except OSError:
        return rows
    for path in files:
        match = _LESSON_NAME.match(path.name)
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
        })
    return rows


def lesson(unit_id: str) -> dict:
    """Полный урок: theory, таблицы, examples, traps, exercises и vocabulary."""
    uid = (unit_id or "").strip().lower()
    if not _LESSON_NAME.match(f"{uid}.json"):
        raise ValueError("unit_id")
    path = lessons_dir() / f"{uid}.json"
    if not path.is_file():
        raise FileNotFoundError(uid)
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("lesson")
    data["id"] = uid
    return data
