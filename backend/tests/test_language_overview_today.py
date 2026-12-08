"""Тесты для ключа today в Progress.to_json()."""

from __future__ import annotations

import os
from datetime import date

os.environ["DATABASE_URL"] = "sqlite:///./test_language_overview_today.db"

import pytest  # noqa: E402

from app.language_progress import Progress  # noqa: E402


def _today_iso() -> str:
    return date.today().isoformat()


def test_today_no_by_day() -> None:
    """Нет by_day за сегодня -> xp=0, goal=30."""
    p = Progress(None, 0, "de", data={})
    today = p.to_json()["today"]
    assert today["date"] == _today_iso()
    assert today["xp"] == 0
    assert today["goal"] == 30


def test_today_with_xp() -> None:
    """by_day[today] = 12 -> xp=12."""
    today_str = _today_iso()
    p = Progress(None, 0, "de", data={"xp": {"by_day": {today_str: 12}}})
    today = p.to_json()["today"]
    assert today["date"] == _today_iso()
    assert today["xp"] == 12
    assert today["goal"] == 30


def test_today_daily_goal_zero() -> None:
    """settings.daily_goal = 0 -> goal=30."""
    p = Progress(None, 0, "de", data={"settings": {"daily_goal": 0}})
    today = p.to_json()["today"]
    assert today["goal"] == 30


def test_today_daily_goal_custom() -> None:
    """settings.daily_goal = 50 -> goal=50."""
    p = Progress(None, 0, "de", data={"settings": {"daily_goal": 50}})
    today = p.to_json()["today"]
    assert today["goal"] == 50


def test_today_date_matches_today() -> None:
    """date всегда равен date.today().isoformat()."""
    p = Progress(None, 0, "de", data={})
    today = p.to_json()["today"]
    assert today["date"] == _today_iso()
