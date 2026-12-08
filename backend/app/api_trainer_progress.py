"""Прогресс тренажёров: уроки пройдены, состояние уроков. Личный, по пилоту."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth_deps import get_optional_pilot
from app.content_models import ContentLesson, TrainerProgress
from app.db import get_db
from app.pilots import Pilot

router = APIRouter(prefix="/api/lounge", tags=["lounge"])

TRAINERS = ("vim", "docker", "linux", "powershell")


class LessonDoneIn(BaseModel):
    lesson_id: str = Field(min_length=1, max_length=80)
    state: dict = Field(default_factory=dict)


class TrainerProgressOut(BaseModel):
    trainer: str
    done: list[str]
    state: dict[str, dict]


def _trainer(name: str) -> str:
    if name not in TRAINERS:
        raise HTTPException(404, "unknown trainer")
    return name


def _require_pilot(pilot: Pilot | None) -> Pilot:
    if pilot is None:
        raise HTTPException(401, "login required")
    return pilot


@router.get("/trainers/{trainer}/progress", response_model=TrainerProgressOut)
def get_trainer_progress(
    trainer: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> TrainerProgressOut:
    """Прогресс тренажёра. Гость получает пустой — его прогресс живёт в браузере."""
    name = _trainer(trainer)
    if pilot is None:
        return TrainerProgressOut(trainer=name, done=[], state={})
    rows = db.execute(
        select(TrainerProgress)
        .where(TrainerProgress.pilot_id == pilot.id, TrainerProgress.trainer == name)
        .order_by(TrainerProgress.lesson_id)
    ).scalars().all()
    done: list[str] = []
    state: dict[str, dict] = {}
    for row in rows:
        payload = json.loads(row.state_json or "{}")
        if payload.get("done"):
            done.append(row.lesson_id)
        state[row.lesson_id] = payload
    return TrainerProgressOut(trainer=name, done=done, state=state)


@router.post("/trainers/{trainer}/lessons/{lesson_id}/done", response_model=TrainerProgressOut)
def mark_lesson_done(
    trainer: str,
    lesson_id: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> TrainerProgressOut:
    """Отметить урок пройденным. Идемпотентно: повтор не меняет rev."""
    name = _trainer(trainer)
    me = _require_pilot(pilot)
    exists = db.execute(
        select(ContentLesson.id).where(
            ContentLesson.trainer == name, ContentLesson.lesson_id == lesson_id
        )
    ).first()
    if exists is None:
        raise HTTPException(404, "lesson not found")

    row = db.execute(
        select(TrainerProgress).where(
            TrainerProgress.pilot_id == me.id,
            TrainerProgress.trainer == name,
            TrainerProgress.lesson_id == lesson_id,
        )
    ).scalars().first()
    now = datetime.now(timezone.utc)
    if row is None:
        row = TrainerProgress(
            pilot_id=me.id,
            trainer=name,
            lesson_id=lesson_id,
            state_json=json.dumps({"done": True}, ensure_ascii=False),
            rev=1,
            updated_at=now,
        )
        db.add(row)
    elif not json.loads(row.state_json or "{}").get("done"):
        payload = json.loads(row.state_json or "{}")
        payload["done"] = True
        row.state_json = json.dumps(payload, ensure_ascii=False)
        row.rev += 1
        row.updated_at = now
    db.commit()
    return get_trainer_progress(name, db=db, pilot=me)
