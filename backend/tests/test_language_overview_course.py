"""Tests for language_overview module — study_slugs, build_overview, and build_sectors."""

from __future__ import annotations

import os
from types import SimpleNamespace

os.environ["DATABASE_URL"] = "sqlite:///./test_language_overview_course.db"

import pytest  # noqa: E402

from app.language_overview import build_overview, build_sectors, study_slugs  # noqa: E402


class FakeVocab:
    """Minimal vocab source with get_slugs_by_freq_band and get_word."""

    def __init__(self, slugs_by_band: dict[str, list[str]], word_exists: set[str] | None = None):
        self._slugs_by_band = slugs_by_band
        self._word_exists = word_exists or set()

    def get_slugs_by_freq_band(self, freq_id: str) -> list[str]:
        return list(self._slugs_by_band.get(freq_id, []))

    def get_word(self, slug: str):
        if slug in self._word_exists:
            return SimpleNamespace(slug=slug, lemma=slug)
        return None


class FakeProgress:
    """Minimal progress with get_due_cards, is_known, is_learned, settings, current_streak, data."""

    def __init__(
        self,
        due_cards: list[str] | None = None,
        known: set[str] | None = None,
        learned: set[str] | None = None,
        settings: dict | None = None,
        streak: int = 0,
        best_streak: int = 0,
        cards: dict | None = None,
    ):
        self._due_cards = due_cards or []
        self._known = known or set()
        self._learned = learned or set()
        self.settings = settings or {}
        self._streak = streak
        self.data = {"xp": {"best_streak": best_streak}, "cards": cards or {}}

    def get_due_cards(self, slugs: list[str], limit: int) -> list[str]:
        return self._due_cards[:limit]

    def is_known(self, slug: str) -> bool:
        return slug in self._known

    def is_learned(self, slug: str) -> bool:
        return slug in self._learned

    def current_streak(self) -> int:
        return self._streak


def test_study_slugs_finds_a1_set() -> None:
    plugin = SimpleNamespace(
        freq_sets=[
            SimpleNamespace(id="de_freq_a2", size=1000),
            SimpleNamespace(id="de_freq_a1", size=500),
            SimpleNamespace(id="de_freq_b1", size=1000),
        ]
    )
    vocab = FakeVocab(
        slugs_by_band={"de_freq_a1": [f"w{i}" for i in range(600)]},
        word_exists={f"w{i}" for i in range(500)},
    )
    slugs = study_slugs(plugin, vocab, portion=50)
    assert len(slugs) == 50
    assert slugs == [f"w{i}" for i in range(50)]


def test_study_slugs_respects_size_and_portion() -> None:
    plugin = SimpleNamespace(freq_sets=[SimpleNamespace(id="de_freq_a1", size=30)])
    vocab = FakeVocab(
        slugs_by_band={"de_freq_a1": [f"w{i}" for i in range(100)]},
        word_exists={f"w{i}" for i in range(100)},
    )
    slugs = study_slugs(plugin, vocab, portion=50)
    assert len(slugs) == 30


def test_study_slugs_filters_missing_words() -> None:
    plugin = SimpleNamespace(freq_sets=[SimpleNamespace(id="de_freq_a1", size=100)])
    vocab = FakeVocab(
        slugs_by_band={"de_freq_a1": [f"w{i}" for i in range(100)]},
        word_exists={f"w{i}" for i in range(0, 100, 2)},
    )
    slugs = study_slugs(plugin, vocab, portion=50)
    assert len(slugs) == 25
    assert all(int(s[1:]) % 2 == 0 for s in slugs)


def test_study_slugs_no_a1_returns_empty() -> None:
    plugin = SimpleNamespace(freq_sets=[SimpleNamespace(id="de_freq_a2", size=500)])
    vocab = FakeVocab(slugs_by_band={"de_freq_a2": [f"w{i}" for i in range(500)]})
    slugs = study_slugs(plugin, vocab)
    assert slugs == []


def test_study_slugs_case_insensitive_a1() -> None:
    plugin = SimpleNamespace(freq_sets=[SimpleNamespace(id="DE_FREQ_A1", size=100)])
    vocab = FakeVocab(slugs_by_band={"DE_FREQ_A1": [f"w{i}" for i in range(100)]}, word_exists={f"w{i}" for i in range(100)})
    slugs = study_slugs(plugin, vocab, portion=10)
    assert len(slugs) == 10


def test_build_overview_due_and_new() -> None:
    progress = FakeProgress(
        due_cards=["w1", "w2", "w3", "w4", "w5"],
        known={"w1", "w2"},
        learned={"w3"},
        settings={"new_per_day": 20, "session_len": 10},
        streak=5,
        best_streak=7,
        cards={"w1": {}, "w2": {}, "w3": {}, "w4": {}, "w5": {}, "w6": {}, "w7": {}, "w8": {}, "w9": {}, "w10": {}},
    )
    slugs = [f"w{i}" for i in range(1, 11)]
    overview = build_overview(progress, slugs)
    assert overview["due"] == 5
    # unknown = w4..w10 = 7 items, new_per_day=20 -> min(20, 7) = 7
    assert overview["new_available"] == 7
    assert overview["streak"] == 5
    assert overview["best_streak"] == 7
    assert overview["session_len"] == 10


def test_build_overview_new_per_day_limit() -> None:
    progress = FakeProgress(
        due_cards=[],
        known=set(),
        learned=set(),
        settings={"new_per_day": 3, "session_len": 10},
        streak=0,
        best_streak=0,
        cards={f"w{i}": {} for i in range(10)},
    )
    slugs = [f"w{i}" for i in range(10)]
    overview = build_overview(progress, slugs)
    assert overview["new_available"] == 3


def test_build_overview_streak_vs_best() -> None:
    progress = FakeProgress(
        due_cards=[],
        known=set(),
        learned=set(),
        settings={"new_per_day": 20, "session_len": 10},
        streak=10,
        best_streak=5,
        cards={f"w{i}": {} for i in range(10)},
    )
    slugs = [f"w{i}" for i in range(10)]
    overview = build_overview(progress, slugs)
    assert overview["best_streak"] == 10

    progress2 = FakeProgress(
        due_cards=[],
        known=set(),
        learned=set(),
        settings={"new_per_day": 20, "session_len": 10},
        streak=3,
        best_streak=10,
        cards={f"w{i}": {} for i in range(10)},
    )
    overview2 = build_overview(progress2, slugs)
    assert overview2["best_streak"] == 10


def test_build_overview_session_len_default() -> None:
    progress = FakeProgress(
        due_cards=[],
        known=set(),
        learned=set(),
        settings={},
        streak=0,
        best_streak=0,
        cards={f"w{i}": {} for i in range(10)},
    )
    slugs = [f"w{i}" for i in range(10)]
    overview = build_overview(progress, slugs)
    assert overview["session_len"] == 10


def test_build_overview_due_counts_cards_outside_study_slugs() -> None:
    """due-card whose slug is NOT in study slugs is still counted in due."""
    progress = FakeProgress(
        due_cards=["w1", "w99"],
        known=set(),
        learned=set(),
        settings={"new_per_day": 20, "session_len": 10},
        streak=0,
        best_streak=0,
        cards={"w1": {}, "w99": {}},
    )
    slugs = ["w1"]  # w99 not in study slugs
    overview = build_overview(progress, slugs)
    assert overview["due"] == 2


def test_build_overview_empty_slugs_but_due_cards() -> None:
    """Empty slugs, but due cards exist -> due > 0."""
    progress = FakeProgress(
        due_cards=["w1", "w2", "w3"],
        known=set(),
        learned=set(),
        settings={"new_per_day": 20, "session_len": 10},
        streak=0,
        best_streak=0,
        cards={"w1": {}, "w2": {}, "w3": {}},
    )
    slugs = []
    overview = build_overview(progress, slugs)
    assert overview["due"] == 3
    assert overview["new_available"] == 0
