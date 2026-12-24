"""Журнал занятий: приём записей из приложений и итоги по дням.

POST /api/journal        записи, накопленные приложением (можно присылать повторно)
GET  /api/journal/days   итоги по дням: минуты, задания, верные ответы — все приложения вместе
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import study_log
from app.auth_deps import get_current_pilot
from app.db import get_db
from app.pilots import Pilot
from app.study_log import StudyDay, StudyEvent

router = APIRouter(prefix="/api/journal", tags=["journal"])

MAX_BATCH = 500


class RunIn(BaseModel):
    """Заход набора: по этим полям сервер узнаёт заход, уже пришедший другим путём."""

    mode: str = Field(default="", max_length=32)
    chars: int = 0
    typed: int = 0
    errors: int = 0
    cpm: float = 0
    elapsed: float = 0


class EventIn(BaseModel):
    id: str = Field(min_length=3, max_length=80)
    at: float = Field(gt=946_684_800, lt=32_503_680_000)     # секунды эпохи, UTC
    day: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    section: str = Field(min_length=1, max_length=24)
    lang: str = Field(default="", max_length=8)
    ref: str = Field(default="", max_length=400)
    ok: bool | None = None
    score: int | None = Field(default=None, ge=0, le=100)
    seconds: float | None = Field(default=None, ge=0)
    run: RunIn | None = None


class JournalIn(BaseModel):
    events: list[Any] = Field(max_length=MAX_BATCH)


@router.post("")
def take(body: JournalIn, db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, int]:
    events = []
    for raw in body.events:
        try:
            events.append(EventIn.model_validate(raw))
        except ValidationError:
            continue                        # одна испорченная запись не должна держать всю очередь
    added = 0
    for e in sorted(events, key=lambda e: e.at):
        at = datetime.fromtimestamp(e.at, timezone.utc)
        near = at.date()                    # день ученика может отличаться от UTC только на сутки
        day = e.day if e.day and abs((_day(e.day) or date.min) - near) <= timedelta(days=1) else ""
        added += study_log.add(
            db, me.id, event_id=study_log.run_id(e.run.model_dump()) if e.run else e.id, at=at, day=day,
            section=e.section, lang=e.lang, ref=e.ref, ok=e.ok, score=e.score, seconds=e.seconds)
    db.commit()
    return {"taken": len(events), "added": added, "skipped": len(body.events) - len(events)}


def _day(text: str) -> date | None:
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


@router.get("/days")
def days(
    days: int = Query(14, ge=1, le=366), lang: str = Query("", max_length=8),
    db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    """Итоги за последние дни. `lang` — только один язык."""
    since = (date.today() - timedelta(days=days - 1)).isoformat()
    q = select(StudyDay).where(StudyDay.pilot_id == me.id, StudyDay.day >= since, StudyDay.items > 0)
    c = select(StudyEvent.client, func.count()).where(StudyEvent.pilot_id == me.id, StudyEvent.day >= since)
    if lang:
        q, c = q.where(StudyDay.lang == lang), c.where(StudyEvent.lang == lang)
    by_day: dict[str, dict[str, int]] = {}
    sections: dict[str, dict[str, int]] = {}
    for r in db.scalars(q.order_by(StudyDay.day)):
        for box, key in ((by_day, r.day), (sections, r.section)):
            sums = box.setdefault(key, {"items": 0, "good": 0, "seconds": 0})
            sums["items"] += r.items
            sums["good"] += r.good
            sums["seconds"] += r.seconds
    return {
        "since": since, "today": date.today().isoformat(),
        "days": [{"day": k, **v} for k, v in by_day.items()],
        "sections": [{"section": k, **v} for k, v in sorted(sections.items(), key=lambda x: -x[1]["items"])],
        "clients": {k: int(n) for k, n in db.execute(c.group_by(StudyEvent.client))},
    }
