"""Быстрая сортировка слов «Знаю / Не знаю» — одна на модуль, веб и десктоп.

Слово лежит в одном из трёх разделов: основной список (""), «Знаю» (known),
«Не знаю» (unknown). Возвращённое из раздела слово встаёт в КОНЕЦ основного
списка: `returned_at` — время возврата в миллисекундах, 0 — слово не возвращали.

Подходит и английской карточке (CardProgress), и слову языка плагина
(LanguageWordProgress): у обеих есть known, mark, returned_at.
"""

from __future__ import annotations

import time
from typing import Any

VIEWS = ("main", "known", "unknown")
MARKS = ("", "known", "unknown")


def now_ms() -> int:
    return int(time.time() * 1000)


def mark_of(row: Any) -> str:
    """Раздел слова. Старая галочка «знаю» без метки — тоже «знаю»."""
    if row is None:
        return ""
    if row.mark in ("known", "unknown"):
        return row.mark
    return "known" if row.known else ""


def place(row: Any, mark: str) -> None:
    """Положить слово в раздел. Возврат в основной список запоминает время."""
    if mark not in MARKS:
        raise ValueError(mark)
    before = mark_of(row)
    row.mark = mark
    row.known = type(row.known)(mark == "known") if row.known is not None else int(mark == "known")
    if mark:
        row.returned_at = 0
    elif before:
        row.returned_at = now_ms()


def pick(slugs: list[str], rows: dict[str, Any], view: str) -> tuple[list[str], dict[str, int]]:
    """Слова раздела в порядке показа и счётчики всех трёх разделов."""
    groups: dict[str, list[str]] = {name: [] for name in VIEWS}
    for slug in slugs:
        groups[mark_of(rows.get(slug)) or "main"].append(slug)
    counts = {name: len(items) for name, items in groups.items()}
    chosen = groups[view]
    if view == "main":
        chosen.sort(key=lambda s: int(getattr(rows.get(s), "returned_at", 0) or 0))   # сортировка устойчивая
    return chosen, counts
