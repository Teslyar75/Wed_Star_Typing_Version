"""Прогресс языкового отсека в общем аккаунте веба.

На десктопе прогресс языка лежит в файле `lang_<code>.json` рядом с профилем
пилота. В вебе тот же словарь (`words`, `cards`, `quality`, `xp`, `settings`)
хранится одной строкой на пару «пилот + язык», а отметки «знаю» остаются в
таблице `language_word_progress` — она уже используется поиском и CEFR и должна
остаться единственным источником правды для словарных галочек.

Правила слотов качества не копируются: модуль отдаёт только контейнер
`data/settings/save`, а `stamina.languages.core` работает с ним как с десктопным
`LanguageProgress`.
"""
from __future__ import annotations

import datetime as dt
import json
import time
from datetime import date, timedelta
from typing import Any

from sqlalchemy import BigInteger, Boolean, DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import study_log, word_sort
from app.db import Base

#: Настройки по умолчанию — зеркало stamina/languages/core/progress.py.
DEFAULT_SETTINGS: dict[str, Any] = {
    "rate": 0,
    "autoplay": True,
    "asr": True,
    "self_assess": True,
    "current_set": "top-1000",
    "speech_strictness": "normal",
    "daily_goal": 30,
    "new_per_day": 20,
    "reviews_per_day": 200,
    "session_len": 10,
    "reverse": False,
    "show_tr": False,
    "xp_to_rank": True,
    "warehouse_passes": 2,
    "quality_goal": 20,
    "cefr_unlock_pct": 80,
    "gloss_lang": "ui",
}

_BASE_DATA: dict[str, Any] = {
    "version": 2,
    "settings": {},
    "words": {},
    "lists": [],
    "cards": {},
    "quality": {},
    "xp": {"total": 0, "by_day": {}, "best_streak": 0, "awarded": {}},
    "achievements": {},
    "attempts": [],
    "review_done_days": [],
    "speech_best": {},
    "warehouse": {"flips": 0, "ok": 0, "by_day": {}, "best": {}},
    "verb_scores": {},
    "book_sentences": {"books": {}, "cards": {}, "stats": {"flips": 0, "ok": 0, "by_day": {}}},
    "grammar": {},
}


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
    # Быстрая сортировка «Знаю / Не знаю» и время возврата в основной список (app/word_sort.py).
    mark: Mapped[str] = mapped_column(String(16), default="")
    returned_at: Mapped[int] = mapped_column(BigInteger, default=0)
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class LanguageProgressRow(Base):
    """Весь прогресс языка одним JSON — как `lang_<code>.json` на десктопе."""

    __tablename__ = "language_progress"
    __table_args__ = (
        UniqueConstraint("pilot_id", "language", name="uq_language_progress"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    language: Mapped[str] = mapped_column(String(8), nullable=False)
    data: Mapped[str] = mapped_column(Text, default="{}")
    updated_at: Mapped[dt.datetime] = mapped_column(
        DateTime, default=func.now(), onupdate=func.now()
    )


def _today() -> str:
    return date.today().isoformat()


def known_slugs(db: Session, pilot_id: int | None, language: str) -> set[str]:
    if not pilot_id:
        return set()
    rows = (
        db.query(LanguageWordProgress.slug)
        .filter(
            LanguageWordProgress.pilot_id == int(pilot_id),
            LanguageWordProgress.language == language,
            LanguageWordProgress.known.is_(True),
        )
        .all()
    )
    return {row[0] for row in rows}


def sort_rows(db: Session, pilot_id: int | None, language: str) -> dict[str, LanguageWordProgress]:
    if not pilot_id:
        return {}
    return {r.slug: r for r in db.query(LanguageWordProgress).filter_by(
        pilot_id=int(pilot_id), language=language).all()}


def set_known(db: Session, pilot_id: int, language: str, slug: str, known: bool) -> bool:
    return set_mark(db, pilot_id, language, slug, "known" if known else "")


def set_mark(db: Session, pilot_id: int, language: str, slug: str, mark: str) -> bool:
    row = (
        db.query(LanguageWordProgress)
        .filter_by(pilot_id=int(pilot_id), language=language, slug=slug)
        .first()
    )
    if row is None:
        row = LanguageWordProgress(pilot_id=int(pilot_id), language=language, slug=slug, known=False, mark="",
                                   returned_at=0)
        db.add(row)
    if word_sort.mark_of(row) != mark:
        word_sort.place(row, mark)
    db.commit()
    return bool(row.known)


def _normalize(data: dict[str, Any] | None) -> dict[str, Any]:
    """Достроить словарь до десктопной формы (как LanguageProgress._load)."""
    out: dict[str, Any] = dict(data or {})
    for key, value in _BASE_DATA.items():
        if key == "settings":
            continue
        out.setdefault(key, json.loads(json.dumps(value)))
    settings = out.setdefault("settings", {})
    if not isinstance(settings, dict):
        settings = {}
        out["settings"] = settings
    for key, value in DEFAULT_SETTINGS.items():
        settings.setdefault(key, value)
    lists = out.get("lists")
    if not isinstance(lists, list):
        lists = []
        out["lists"] = lists
    if not any(isinstance(item, dict) and item.get("id") == "favorites" for item in lists):
        lists.insert(0, {"id": "favorites", "name": "Избранное", "slugs": [], "created": _today()})
    out["version"] = 2
    out["lang_code"] = out.get("lang_code") or ""
    return out


class Progress:
    """Адаптер БД → интерфейс десктопного `LanguageProgress`.

    Пилот 0 — гость: читаем/считаем, но ничего не сохраняем.
    """

    def __init__(
        self,
        db: Session,
        pilot_id: int | None,
        language: str,
        data: dict[str, Any] | None = None,
    ) -> None:
        self.db = db
        self.pilot_id = int(pilot_id or 0)
        self.lang_code = language
        self.data = _normalize(data)
        self.data["lang_code"] = language
        self.on_change: list = []

    # -- хранение -------------------------------------------------------------
    @property
    def settings(self) -> dict[str, Any]:
        return self.data["settings"]

    def save(self) -> None:
        if not self.pilot_id:
            return
        meta = _word_meta(self.data)
        known = known_slugs(self.db, self.pilot_id, self.lang_code)
        # «Знаю» — из таблицы. Полка и качество живут рядом и не затираются.
        self.data["words"] = {
            slug: {"known": True, **meta.get(slug, {})}
            for slug in known
        }
        payload = dict(self.data)
        row = (
            self.db.query(LanguageProgressRow)
            .filter_by(pilot_id=self.pilot_id, language=self.lang_code)
            .first()
        )
        if row is None:
            row = LanguageProgressRow(
                pilot_id=self.pilot_id, language=self.lang_code, data="{}"
            )
            self.db.add(row)
        row.data = json.dumps(payload, ensure_ascii=False)
        self.db.commit()

    # -- слова ----------------------------------------------------------------
    def is_known(self, slug: str) -> bool:
        return bool(self.data["words"].get(slug, {}).get("known"))

    def set_known(self, slug: str, value: bool) -> None:
        item = self.data["words"].setdefault(slug, {})
        item["known"] = bool(value)
        if value:
            item.setdefault("known_at", _today())
            state = str(item.get("wh_state") or "")
            if state not in ("away", "done"):
                item["wh_state"] = "shelf"
                item.setdefault("q_goal", 20)
                item.setdefault("q_filled", 0)
        if self.pilot_id:
            set_known(self.db, self.pilot_id, self.lang_code, slug, value)
        if value:
            self.award_once(f"known:{slug}", 2)
        self.save()

    def move_warehouse(self, slug: str, state: str) -> str:
        """Полка / в работе / отработано / обратно в набор — как склад английского."""
        item = self.data["words"].setdefault(slug, {})
        prev = str(item.get("wh_state") or "")
        if state == "set":
            item["wh_state"] = ""
            self.set_known(slug, False)
            return "set"
        if state == "away":
            item["wh_state"] = "away"
            item.setdefault("q_goal", 20)
            item.setdefault("q_filled", 0)
        elif state == "done":
            item["wh_state"] = "done"
            item.setdefault("q_goal", 20)
        else:
            item["wh_state"] = "shelf"
            item.setdefault("q_goal", 20)
            if prev == "done":
                item["q_filled"] = 0
                item["wh_stars"] = 0
            else:
                item.setdefault("q_filled", 0)
        if not item.get("known"):
            self.set_known(slug, True)
        else:
            self.save()
        return str((self.data["words"].get(slug) or {}).get("wh_state") or state)

    def record_quality(self, slug: str, score: int, goal: int | None = None) -> dict[str, Any]:
        """Слот качества: балл ≥ 80 зажигает повтор, цель 5/10/15/20 закрывает карточку."""
        item = self.data["words"].setdefault(slug, {})
        if goal in (5, 10, 15, 20):
            item["q_goal"] = int(goal)
        goal_n = int(item.get("q_goal") or 20)
        filled = int(item.get("q_filled") or 0)
        score_n = max(0, min(100, int(score)))
        gained = False
        if score_n >= 80 and filled < goal_n:
            filled += 1
            item["q_filled"] = filled
            gained = True
        if filled > goal_n:
            filled = goal_n
            item["q_filled"] = filled
        stars = 3 if score_n >= 95 else 2 if score_n >= 80 else 1 if score_n >= 60 else int(item.get("wh_stars") or 0)
        complete = goal_n > 0 and filled >= goal_n
        if complete and str(item.get("wh_state") or "") != "away":
            item["wh_state"] = "done"
            item["wh_stars"] = stars if score_n else int(item.get("wh_stars") or stars)
        if not item.get("known"):
            self.set_known(slug, True)
        else:
            self.save()
        stored = self.data["words"].get(slug) or item
        return {
            "ok": True,
            "filled": int(stored.get("q_filled") or 0),
            "goal": int(stored.get("q_goal") or 20),
            "gained": gained,
            "complete": complete,
            "stars": int(stored.get("wh_stars") or 0),
            "state": str(stored.get("wh_state") or ""),
            "score": score_n,
        }

    def is_learned(self, slug: str) -> bool:
        card = self.data["cards"].get(slug) or {}
        return int(card.get("interval", 0) or 0) >= 21

    def known_or_learned(self, slugs: list[str]) -> int:
        return sum(1 for slug in slugs if self.is_known(slug) or self.is_learned(slug))

    # -- карточки и очереди (для MissionGenerator — как на десктопе) -------------
    def get_card(self, slug: str):
        from stamina.languages.core.scheduler import SM2Card, SM2Scheduler

        card = self.data.get("cards") or {}
        raw = card.get(slug) or {}
        if not raw:
            return SM2Scheduler.initial_card()
        return SM2Card(
            interval=int(raw.get("interval") or 0),
            ease_factor=float(raw.get("ease_factor") or 2.5),
            repetitions=int(raw.get("repetitions") or 0),
            due_date=date.fromisoformat(raw["due_date"]) if raw.get("due_date") else None,
            last_review=date.fromisoformat(raw["last_review"]) if raw.get("last_review") else None,
        )

    def get_due_cards(self, slugs: list[str], limit: int = 200) -> list[str]:
        from stamina.languages.core.scheduler import SM2Scheduler

        due = [s for s in slugs if SM2Scheduler.is_due(self.get_card(s))]
        due.sort(key=lambda s: self.get_card(s).due_date or date.max)
        return due[:limit]

    def get_new_cards(self, slugs: list[str], limit: int = 20) -> list[str]:
        cards = self.data.get("cards") or {}
        return [s for s in slugs if s not in cards][:limit]

    def update_card(self, slug: str, card) -> None:
        """SM-2: записать карточку обратно в контейнер прогресса (как десктопный update_card)."""
        cards = self.data.setdefault("cards", {})
        if not isinstance(cards, dict):
            cards = {}
            self.data["cards"] = cards
        cards[slug] = {
            "interval": int(getattr(card, "interval", 0) or 0),
            "ease_factor": float(getattr(card, "ease_factor", 2.5) or 2.5),
            "repetitions": int(getattr(card, "repetitions", 0) or 0),
            "due_date": getattr(card, "due_date", None).isoformat() if getattr(card, "due_date", None) else None,
            "last_review": getattr(card, "last_review", None).isoformat() if getattr(card, "last_review", None) else None,
        }
        self.save()

    def mistakes(self, days: int = 7) -> list[str]:
        cutoff = time.time() - days * 86400
        bad: list[tuple[float, str]] = []
        for attempt in self.data.get("attempts") or []:
            if attempt.get("ts", 0) >= cutoff and not attempt.get("correct"):
                bad.append((float(attempt.get("ts") or 0), str(attempt.get("slug") or "")))
        out: list[str] = []
        for _ts, slug in sorted(bad, reverse=True):
            if slug and slug not in out:
                out.append(slug)
        return out

    def recent_attempts(self, limit: int = 60) -> list[dict]:
        """Последние попытки (для журнала языка): [{ts, slug, correct, mode, latency_ms, quality}]."""
        items = [a for a in (self.data.get("attempts") or []) if isinstance(a, dict)]
        items = sorted(items, key=lambda a: float(a.get("ts") or 0), reverse=True)
        out: list[dict] = []
        for a in items[: max(1, int(limit))]:
            out.append(
                {
                    "ts": float(a.get("ts") or 0),
                    "slug": str(a.get("slug") or ""),
                    "correct": bool(a.get("correct")),
                    "mode": str(a.get("mode") or ""),
                    "latency_ms": int(a.get("latency_ms") or 0),
                    "quality": a.get("quality"),
                }
            )
        return out

    # -- опыт и попытки -------------------------------------------------------
    def add_xp(self, amount: int, reason: str = "") -> None:
        xp = self.data["xp"]
        xp["total"] = int(xp.get("total", 0) or 0) + int(amount)
        by_day = xp.setdefault("by_day", {})
        by_day[_today()] = int(by_day.get(_today(), 0) or 0) + int(amount)
        streak = self.current_streak()
        if streak > int(xp.get("best_streak", 0) or 0):
            xp["best_streak"] = streak
        for callback in self.on_change:
            try:
                callback("xp_gained", {"amount": amount, "reason": reason})
            except Exception:
                pass
        self.save()

    def award_once(self, key: str, xp: int) -> bool:
        awarded = self.data["xp"].setdefault("awarded", {})
        if key in awarded:
            return False
        awarded[key] = True
        self.add_xp(xp, key)
        return True

    def current_streak(self) -> int:
        by_day = self.data["xp"].get("by_day", {})
        streak = 0
        day = date.today()
        while int(by_day.get(day.isoformat(), 0) or 0) > 0:
            streak += 1
            day -= timedelta(days=1)
        return streak

    def daily_goal_met_today(self) -> bool:
        today = _today()
        goal = int(self.settings.get("daily_goal", 30) or 0)
        return int(self.data["xp"].get("by_day", {}).get(today, 0) or 0) >= goal

    def record_attempt(
        self,
        slug: str,
        correct: bool,
        mode: str,
        latency_ms: int = 0,
        quality: int | None = None,
    ) -> None:
        import time as _time

        self.data["attempts"].append(
            {
                "ts": _time.time(),
                "slug": slug,
                "correct": bool(correct),
                "mode": mode,
                "latency_ms": latency_ms,
                "quality": quality,
            }
        )
        study_log.add(self.db, self.pilot_id, section=mode or "practice", lang=self.lang_code, ref=slug,
                      ok=bool(correct))
        if correct:
            self.add_xp(1, f"attempt:{mode}")
        self.save()

    # -- сериализация для веба ------------------------------------------------
    def to_json(self) -> dict[str, Any]:
        """Форма, которую ждёт фронтенд (xp/cards/words/settings)."""
        cards = {}
        for slug, card in self.data.get("cards", {}).items():
            due = card.get("due_date")
            try:
                due_ms = (
                    int(date.fromisoformat(due).toordinal() * 86_400_000) if due else 0
                )
            except ValueError:
                due_ms = 0
            cards[slug] = {
                "interval": int(card.get("interval", 0) or 0),
                "ease": float(card.get("ease_factor", 2.5) or 2.5),
                "due": due_ms,
                "known": self.is_known(slug),
            }
        today_str = _today()
        by_day = self.data["xp"].get("by_day", {})
        xt = int(by_day.get(today_str, 0) or 0)
        goal = int(self.settings.get("daily_goal", 30) or 0)
        if goal == 0:
            goal = 30
        return {
            "xp": {
                "total": int(self.data["xp"].get("total", 0) or 0),
                "by_day": dict(by_day),
            },
            "cards": cards,
            "words": {slug: self.is_known(slug) for slug in self.data.get("words", {})},
            "settings": dict(self.settings),
            "attempts": self.recent_attempts(60),
            "data": {
                "xp": {
                    "total": int(self.data["xp"].get("total", 0) or 0),
                    "by_day": dict(by_day),
                    "best_streak": int(self.data["xp"].get("best_streak", 0) or 0),
                }
            },
            "today": {"date": today_str, "xp": xt, "goal": goal},
        }


def _word_meta(data: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Поля склада (полка, качество) рядом с отметкой «знаю»."""
    words = (data or {}).get("words") if isinstance(data, dict) else None
    out: dict[str, dict[str, Any]] = {}
    if not isinstance(words, dict):
        return out
    for slug, item in words.items():
        if not isinstance(item, dict):
            continue
        extra = {k: v for k, v in item.items() if k != "known"}
        if extra:
            out[str(slug)] = extra
    return out


def load_progress(db: Session, pilot_id: int | None, language: str) -> Progress:
    """Прочитать прогресс пилота (или гостя) и подмешать слова «знаю» из таблицы."""
    data: dict[str, Any] | None = None
    if pilot_id:
        row = (
            db.query(LanguageProgressRow)
            .filter_by(pilot_id=int(pilot_id), language=language)
            .first()
        )
        if row and row.data:
            try:
                parsed = json.loads(row.data)
                data = parsed if isinstance(parsed, dict) else None
            except (TypeError, ValueError):
                data = None
    meta = _word_meta(data)
    progress = Progress(db, pilot_id, language, data)
    if pilot_id:
        progress.data["words"] = {
            slug: {"known": True, **meta.get(slug, {})}
            for slug in known_slugs(db, pilot_id, language)
        }
    return progress
