"""Уровень и заполнение плашки языка — как в десктопном отсеке.

Десктоп считает уровень по XP пилота в этом языке (stamina/languages/screen.py
_get_current_level), а полосу плашки заполняет, если в языке уже есть прогресс.
"""
from __future__ import annotations

# Порог XP → уровень CEFR. Совпадает с десктопом один в один.
LEVEL_STEPS: tuple[tuple[int, str], ...] = (
    (5000, "C2"),
    (3000, "C1"),
    (1500, "B2"),
    (800, "B1"),
    (300, "A2"),
)


def level_for_xp(total_xp: int) -> str:
    """Уровень по сумме XP. Ноль XP — A1, как на десктопе."""
    xp = int(total_xp or 0)
    for threshold, level in LEVEL_STEPS:
        if xp >= threshold:
            return level
    return "A1"


def badge_for(total_xp: int, cards_total: int, cards_known: int) -> dict:
    """Плашка: уровень, заметка и число заполненных сегментов из 10.

    10 сегментов — как compact-карточка десктопа: она заполняется вся,
    если в языке есть прогресс, и пуста у нового языка.
    """
    segs, segments = _segments(int(total_xp or 0), int(cards_total or 0), int(cards_known or 0))
    started = segs > 0
    return {
        "level": level_for_xp(total_xp),
        "started": started,
        "segments": segs,
        "segments_total": segments,
    }


def _segments(total_xp: int, cards_total: int, cards_known: int) -> tuple[int, int]:
    segments = 10
    if cards_total and cards_known:
        frac = cards_known / cards_total
        return max(1, round(frac * segments)), segments
    return (segments if total_xp > 0 else 0), segments
