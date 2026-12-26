"""Результаты скорочтения (RSVP / Шульте)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Float, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, Session

from app import drill_core as core
from app.auth_deps import get_current_pilot, get_optional_pilot
from app.db import Base, get_db
from app.pilots import Pilot

router = APIRouter(prefix="/api/speedread", tags=["speedread"])


class SpeedResult(Base):
    __tablename__ = "speed_results"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    mode: Mapped[str] = mapped_column(String(32), default="rsvp")
    wpm: Mapped[float] = mapped_column(Float, default=0.0)
    words: Mapped[int] = mapped_column(Integer, default=0)
    elapsed: Mapped[float] = mapped_column(Float, default=0.0)
    score: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ResultIn(BaseModel):
    mode: str = "rsvp"
    wpm: float = 0.0
    words: int = 0
    elapsed: float = 0.0
    score: float = Field(0.0, description="для Шульте — время или очки")


class ResultOut(BaseModel):
    id: int
    mode: str
    wpm: float
    words: int
    elapsed: float
    score: float

    model_config = {"from_attributes": True}


@router.post("/results", response_model=ResultOut)
def save_result(
    body: ResultIn,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> SpeedResult:
    row = SpeedResult(
        pilot_id=pilot.id,
        mode=body.mode,
        wpm=body.wpm,
        words=body.words,
        elapsed=body.elapsed,
        score=body.score,
    )
    db.add(row)
    pilot.xp += 3 if body.mode == "rsvp" else 2
    db.commit()
    db.refresh(row)
    return row


@router.get("/results", response_model=list[ResultOut])
def list_results(
    limit: int = 30,
    mode: str | None = None,
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> list[SpeedResult]:
    q = db.query(SpeedResult).filter(SpeedResult.pilot_id == pilot.id)
    if mode:
        q = q.filter(SpeedResult.mode == mode)
    return q.order_by(SpeedResult.id.desc()).limit(max(1, min(limit, 100))).all()


# ------------------------------------------------------------------ тренажёры
# Задания и подсчёт — app/drill_core.py, тот же файл, что stamina/speedread/drill_core.py десктопа.
# Результат хранится строкой speed_results: mode — код тренажёра, score — результат.
GRID = {"schulte": "E-SHL", "gorbov": "E-GRB"}


def _history(db: Session, pid: int) -> tuple[dict[str, float], dict[str, float]]:
    """(лучший результат, когда занимались последний раз) по каждому тренажёру."""
    best: dict[str, float] = {}
    last: dict[str, float] = {}
    modes = [*core.KIND, *GRID]
    for mode, low, high, at in (
        db.query(SpeedResult.mode, func.min(SpeedResult.score), func.max(SpeedResult.score),
                 func.max(SpeedResult.created_at))
        .filter(SpeedResult.pilot_id == pid, SpeedResult.mode.in_(modes)).group_by(SpeedResult.mode)
    ):
        code = GRID.get(mode, mode)
        best[code] = low if mode in GRID or code == "E-FND" else high
        last[code] = at.timestamp() if at else 0
    return best, last


@router.get("/drills")
def drills(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    """Каталог: группы, тренажёры, лучшие результаты и тренировка дня. Подписи — ключи i18n."""
    best, last = _history(db, pilot.id) if pilot else ({}, {})
    keys = ("code", "group", "kind", "minutes", "title", "short", "why", "how")
    return {"groups": [{"id": g, "title": t, "about": a} for g, t, a in core.GROUPS],
            "drills": [{**dict(zip(keys, d)), "best": best.get(d[0])} for d in core.DRILLS],
            "today": core.today(last)}


def _book(db: Session, pilot: Pilot | None, text_id: int | None) -> tuple[str, str, int]:
    """(текст книги, язык, место чтения в словах); нет книги или доступа к ней — пусто."""
    from app.api_library import PilotText
    from app.models import Segment, TextDoc
    from app.text_access import can_read_text
    from app.texts_service import rebuild_original_body

    doc = db.get(TextDoc, text_id) if text_id and pilot else None
    if doc is None or not can_read_text(db, pilot, doc):
        return "", "", 0
    body = rebuild_original_body(db, doc.id)
    row = db.query(PilotText).filter_by(pilot_id=pilot.id, text_id=doc.id).first()
    total = db.query(func.count(Segment.id)).filter(Segment.text_id == doc.id).scalar() or 0
    share = min(1.0, row.sentence_id / total) if row and total else 0.0
    return body, (doc.lang or "").split("-")[0], int(share * len(body.split()))


@router.get("/drills/{code}")
def drill(code: str, text_id: int | None = None, wpm: float = Query(0, ge=0, le=2000),
          lang: str = Query("ru", max_length=8), db: Session = Depends(get_db),
          pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    if core.KIND.get(code, "grid") == "grid":
        raise HTTPException(404, "drill not found")
    text, book_lang, place = _book(db, pilot, text_id)
    return core.make(code, text, book_lang or lang, wpm=wpm, place=place)


class FinishIn(BaseModel):
    words: int = Field(0, ge=0, le=2000)
    secs: list[float] | float = 0
    right: int = Field(0, ge=0, le=200)
    total: int = Field(0, ge=0, le=200)
    pace: float = Field(0, ge=0, le=2000)
    level: int = Field(-1, ge=-1, le=20)
    found: int = Field(0, ge=0, le=100)
    errors: int = Field(0, ge=0, le=1000)


@router.post("/drills/{code}/finish")
def drill_finish(code: str, body: FinishIn, db: Session = Depends(get_db),
                 pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    """Подсчёт результата; у вошедшего пилота он сохраняется."""
    kind = core.KIND.get(code, "grid")
    if kind == "grid":
        raise HTTPException(404, "drill not found")
    if (kind == "read") != isinstance(body.secs, list) or body.right > max(body.total, 0):
        raise HTTPException(422, "bad stats")
    if code in ("E-TAC", "E-PYR") and body.level >= len(core.FLASH if code == "E-TAC" else core.WIDTHS):
        raise HTTPException(422, "bad level")
    res = core.finish(code, body.model_dump())
    res["best"], res["record"], res["saved"] = None, False, False
    if pilot is not None:
        best = _history(db, pilot.id)[0].get(code)
        res["best"] = best
        res["record"] = best is not None and (res["result"] < best if res["lower"] else res["result"] > best)
        secs = body.secs if isinstance(body.secs, list) else [body.secs]
        db.add(SpeedResult(pilot_id=pilot.id, mode=code, wpm=res.get("wpm", 0), words=body.words,
                           elapsed=sum(secs), score=res["result"]))
        pilot.xp += 2
        db.commit()
        res["saved"] = True
    return res
