"""Уровень и сегменты плашки языка — как в десктопном отсеке."""

from __future__ import annotations

from app.language_badge import badge_for, level_for_xp


def test_level_follows_desktop_xp_thresholds():
    assert level_for_xp(0) == "A1"
    assert level_for_xp(1) == "A1"
    assert level_for_xp(299) == "A1"
    assert level_for_xp(300) == "A2"
    assert level_for_xp(799) == "A2"
    assert level_for_xp(800) == "B1"
    assert level_for_xp(1500) == "B2"
    assert level_for_xp(2999) == "B2"
    assert level_for_xp(3000) == "C1"
    assert level_for_xp(5000) == "C2"


def test_badge_is_empty_for_new_language():
    badge = badge_for(0, 0, 0)
    assert badge["segments"] == 0
    assert badge["started"] is False
    assert badge["level"] == "A1"
    assert badge["segments_total"] == 10


def test_badge_fills_when_progress_exists():
    badge = badge_for(1500, 0, 0)
    assert badge["segments"] == 10
    assert badge["started"] is True
    assert badge["level"] == "B2", "у английского в примере B2"


def test_badge_uses_card_ratio_when_cards_known():
    badge = badge_for(100, 100, 40)
    assert badge["segments"] == 4
    assert badge["started"] is True
