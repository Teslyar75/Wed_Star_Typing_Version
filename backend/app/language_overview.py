"""Overview helpers for language learning: study slugs and today's numbers.

These functions are pure Python — no stamina imports, only duck-typed objects
passed in by the API layer. They mirror the desktop panel «КУРС НА СЕГОДНЯ».
"""
from __future__ import annotations

from typing import Any


def study_slugs(plugin: Any, vocab: Any, portion: int = 50) -> list[str]:
    """Return slugs for the first A1 frequency set, filtered by vocab.

    Args:
        plugin: Language plugin with `freq_sets` attribute (list of objects with `id`, `size`).
        vocab: Vocabulary source with `get_slugs_by_freq_band(freq_id)` and `get_word(slug)`.
        portion: Maximum number of slugs to return (default 50).

    Returns:
        List of slugs from the first freq set whose id ends with 'a1' (case-insensitive),
        limited by `min(freq.size, portion)`, and filtered to only those where
        `vocab.get_word(slug)` is not None. Returns [] if no A1 set exists.
    """
    freq_sets = getattr(plugin, "freq_sets", None)
    if not freq_sets:
        return []

    a1_freq = None
    for freq in freq_sets:
        freq_id = getattr(freq, "id", "")
        if freq_id.lower().endswith("a1"):
            a1_freq = freq
            break

    if a1_freq is None:
        return []

    freq_id = getattr(a1_freq, "id", "")
    freq_size = getattr(a1_freq, "size", 0)
    try:
        limit = min(int(freq_size), portion)
    except (TypeError, ValueError):
        limit = portion

    slugs = list(vocab.get_slugs_by_freq_band(freq_id))[:limit]
    return [slug for slug in slugs if vocab.get_word(slug) is not None]


def build_overview(progress: Any, slugs: list[str]) -> dict[str, Any]:
    """Build the overview dict for the «КУРС НА СЕГОДНЯ» panel.

    Args:
        progress: Progress object with:
            - `get_due_cards(slugs, limit)` -> list[str] (slugs argument ignored; uses all cards from progress.data["cards"])
            - `is_known(slug)` -> bool
            - `is_learned(slug)` -> bool
            - `settings` dict with `new_per_day` and `session_len`
            - `current_streak()` -> int
            - `data["xp"].get("best_streak", 0)` -> int
            - `data["cards"]` dict of all progress cards
        slugs: List of study slugs (from study_slugs). Used only for new_available.

    Returns:
        Dict with keys: due, new_available, streak, best_streak, session_len.
    """
    due_cards = progress.get_due_cards(list(progress.data.get("cards", {})), 200)
    due = len(due_cards)

    unknown = [w for w in slugs if not (progress.is_known(w) or progress.is_learned(w))]
    new_per_day = int(progress.settings.get("new_per_day", 20))
    new_available = min(new_per_day, len(unknown))

    streak = progress.current_streak()
    best = int(progress.data.get("xp", {}).get("best_streak", 0) or 0)
    best_streak = max(streak, best)

    session_len = int(progress.settings.get("session_len", 10))

    return {
        "due": due,
        "new_available": new_available,
        "streak": streak,
        "best_streak": best_streak,
        "session_len": session_len,
    }
