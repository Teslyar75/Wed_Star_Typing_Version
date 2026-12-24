"""Терраформер: уровни пилота, выбранный робот и чертёж тренажёра.

Один GET на вход — всё сразу, чтобы слабый компьютер не ждал волны запросов.
Чертёж хранится в формате десктопа (stamina/terraformer_trainer.py, версия 7).
"""

from __future__ import annotations

import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import english_packs as packs
from app.auth_deps import get_optional_pilot
from app.db import Base, get_db
from app.pilots import Pilot, is_developer

router = APIRouter(prefix="/api/terraformer", tags=["terraformer"])

MAX_BLUEPRINT = 2_000_000
ARCHIVE_KEEP = 3
FREQ_SETS = {"s1000": "top-1000", "s3000": "top-3000", "s10k": "top-10000", "s20k": "top-20000"}
CEFR_ROBOTS = ("a1", "a2", "b1_1", "b1_2", "b2_1", "b2_2", "c1", "c2")


class TerraformerState(Base):
    __tablename__ = "terraformer_state"

    pilot_id: Mapped[int] = mapped_column(ForeignKey("pilots.id"), primary_key=True)
    blueprint: Mapped[str] = mapped_column(Text, default="")
    rev: Mapped[int] = mapped_column(Integer, default=0)
    cefr: Mapped[str] = mapped_column(String(16), default="")
    freq: Mapped[str] = mapped_column(String(16), default="")


class TerraformerArchive(Base):
    """Прежние площадки: «ЗАНОВО» ничего не теряет."""

    __tablename__ = "terraformer_archive"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(ForeignKey("pilots.id"), index=True)
    at: Mapped[str] = mapped_column(String(32), default="")
    blueprint: Mapped[str] = mapped_column(Text, default="")


class BlueprintIn(BaseModel):
    blueprint: dict
    rev: int = 0
    archive: bool = False


class ChoiceIn(BaseModel):
    robot: str = Field(min_length=1, max_length=16)


def _row(db: Session, pid: int) -> TerraformerState:
    row = db.get(TerraformerState, pid)
    if row is None:
        row = TerraformerState(pilot_id=pid, blueprint="", rev=0, cefr="", freq="")
        db.add(row)
    return row


def _need(pilot: Pilot | None) -> Pilot:
    if pilot is None:
        raise HTTPException(401, "login required")
    return pilot


def _levels(db: Session, pilot: Pilot | None) -> dict:
    from app.api_english import _cefr_level_info, _frequency_set_progress

    dev = is_developer(pilot)
    pid = pilot.id if pilot else None
    cefr = {r["id"]: r["pct"] for r in _cefr_level_info(db, pid, developer=dev)}
    freq = _frequency_set_progress(db, pid or 0, dev)
    return {
        "developer": dev,
        "unlock_pct": packs.UNLOCK_PCT,
        "cefr": cefr,
        "freq": {rid: int((freq.get(sid) or {}).get("pct") or 0) for rid, sid in FREQ_SETS.items()},
    }


@router.get("")
def state(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    out = _levels(db, pilot) | {"rev": 0, "blueprint": None, "choice": {"cefr": "", "freq": ""},
                                "pilot": pilot.id if pilot else None}
    row = db.get(TerraformerState, pilot.id) if pilot else None
    if row is not None:
        out["rev"] = row.rev
        out["choice"] = {"cefr": row.cefr, "freq": row.freq}
        try:
            out["blueprint"] = json.loads(row.blueprint) if row.blueprint else None
        except json.JSONDecodeError:
            pass
    return out


@router.put("/blueprint")
def save_blueprint(body: BlueprintIn, db: Session = Depends(get_db),
                   pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    """Сохранить площадку. Другая вкладка сохранила позже — 409, чужое не затираем."""
    me = _need(pilot)
    if body.blueprint.get("kind") != "terraformer_trainer":
        raise HTTPException(422, "not a terraformer blueprint")
    raw = json.dumps(body.blueprint, ensure_ascii=False, separators=(",", ":"))
    if len(raw) > MAX_BLUEPRINT:
        raise HTTPException(413, "blueprint is too large")
    row = _row(db, me.id)
    if body.rev != row.rev:
        raise HTTPException(409, "blueprint changed in another tab")
    if body.archive and row.blueprint:
        db.add(TerraformerArchive(pilot_id=me.id, at=datetime.now().strftime("%Y%m%d-%H%M%S"),
                                  blueprint=row.blueprint))
        db.flush()
        old = (db.query(TerraformerArchive).filter_by(pilot_id=me.id)
               .order_by(TerraformerArchive.id.desc()).offset(ARCHIVE_KEEP).all())
        for extra in old:
            db.delete(extra)
    row.blueprint = raw
    row.rev += 1
    db.commit()
    return {"rev": row.rev}


@router.put("/choice")
def choose(body: ChoiceIn, db: Session = Depends(get_db),
           pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    me = _need(pilot)
    row = _row(db, me.id)
    if body.robot in CEFR_ROBOTS:
        row.cefr = body.robot
    elif body.robot in FREQ_SETS:
        row.freq = body.robot
    else:
        raise HTTPException(404, "unknown robot")
    db.commit()
    return {"cefr": row.cefr, "freq": row.freq}
