"""Рекорды кают-компании (Snake / Tetris / Breakout)."""

from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, Session

from app.auth_deps import get_optional_pilot
from app.db import Base, get_db
from app.pilots import Pilot
from app.lounge_sim import engine as term_eng

router = APIRouter(prefix="/api/lounge", tags=["lounge"])


class LoungeScore(Base):
    __tablename__ = "lounge_scores"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    callsign: Mapped[str] = mapped_column(String(64), default="guest")
    game: Mapped[str] = mapped_column(String(32), default="snake")
    score: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ScoreIn(BaseModel):
    game: str = Field(default="snake", max_length=32)
    score: int = Field(ge=0, le=1_000_000)


class ScoreOut(BaseModel):
    id: int
    game: str
    score: int
    callsign: str

    model_config = {"from_attributes": True}


@router.post("/scores", response_model=ScoreOut)
def post_score(
    body: ScoreIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> LoungeScore:
    row = LoungeScore(
        pilot_id=pilot.id if pilot else None,
        callsign=pilot.callsign if pilot else "guest",
        game=body.game[:32],
        score=body.score,
    )
    db.add(row)
    if pilot is not None and body.score >= 30:
        pilot.xp += max(1, body.score // 25)
    db.commit()
    db.refresh(row)
    return row


@router.get("/scores", response_model=list[ScoreOut])
def top_scores(game: str | None = None, limit: int = 20, db: Session = Depends(get_db)) -> list[LoungeScore]:
    q = db.query(LoungeScore)
    if game:
        q = q.filter(LoungeScore.game == game)
    return q.order_by(LoungeScore.score.desc()).limit(max(1, min(limit, 50))).all()


class TermExecIn(BaseModel):
    cmd: str = Field(default="", max_length=1000)
    mission_id: str | None = Field(default=None, max_length=32)


class TermMissionIn(BaseModel):
    mission_id: str = Field(max_length=32)


class TermResetIn(BaseModel):
    clear_progress: bool = False


def _check_kind(kind: str) -> str:
    k = (kind or "").strip().lower()
    if k not in term_eng.VALID_KINDS:
        raise HTTPException(404, f"unknown terminal trainer: {kind}")
    return k


def _terminal_call(operation, *args, **kwargs) -> dict:
    try:
        return operation(*args, **kwargs)
    except term_eng.TrainerContentUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(404, "unknown mission") from exc


@router.get("/terminal/{kind}/state")
def terminal_state(
    kind: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    k = _check_kind(kind)
    return _terminal_call(term_eng.get_state, db, pilot.id if pilot else None, k)


@router.get("/terminal/{kind}/reference")
def terminal_reference(kind: str) -> dict:
    k = _check_kind(kind)
    return _terminal_call(term_eng.get_reference, k)


@router.post("/terminal/{kind}/exec")
def terminal_exec(
    kind: str,
    body: TermExecIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    k = _check_kind(kind)
    res = _terminal_call(
        term_eng.exec_command,
        db,
        pilot.id if pilot else None,
        k,
        body.cmd,
        mission_id=body.mission_id,
    )
    if res["xp_gained"] > 0:
        if pilot is not None:
            pilot.xp += res["xp_gained"]
        db.add(
            LoungeScore(
                pilot_id=pilot.id if pilot else None,
                callsign=pilot.callsign if pilot else "guest",
                game=k,
                score=res["score"],
            )
        )
        db.commit()
    return res


@router.post("/terminal/{kind}/mission")
def terminal_mission(
    kind: str,
    body: TermMissionIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    return _terminal_call(term_eng.start_mission, db, pilot.id if pilot else None, _check_kind(kind), body.mission_id)


@router.post("/terminal/{kind}/hint")
def terminal_hint(
    kind: str,
    body: TermMissionIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    return _terminal_call(term_eng.next_tip, db, pilot.id if pilot else None, _check_kind(kind), body.mission_id)


@router.post("/terminal/{kind}/reset")
def terminal_reset(
    kind: str,
    body: TermResetIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    k = _check_kind(kind)
    return _terminal_call(
        term_eng.reset_session,
        db,
        pilot.id if pilot else None,
        k,
        clear_progress=body.clear_progress,
    )
