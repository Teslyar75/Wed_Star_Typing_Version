"""Свои фотографии пилота для слайдшоу (аналог stamina/idle/mine.py десктопа).

Уменьшенную копию и миниатюру готовит браузер (без EXIF, где бывает место съёмки); сервер
принимает только JPEG в пределах лимитов и отдаёт его только владельцу. Лежат в БД: у
контейнера нет своего тома для файлов, а запись исчезает вместе с пилотом.
"""

from __future__ import annotations

import hashlib
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, ForeignKey, Integer, LargeBinary, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, deferred, mapped_column

from app.auth_deps import get_current_pilot
from app.db import Base, get_db
from app.pilots import Pilot
from app.upload_limits import read_upload_limited

router = APIRouter(prefix="/api/slides", tags=["slides"])

LIMIT = 100                     # фотографий у пилота
IMAGE_BYTES = 2 * 1024 * 1024
THUMB_BYTES = 80_000
NAME_MAX = 80


class PilotSlide(Base):
    __tablename__ = "pilot_slides"
    __table_args__ = (UniqueConstraint("pilot_id", "digest", name="uq_slide_pilot_digest"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(ForeignKey("pilots.id", ondelete="CASCADE"), index=True)
    digest: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(NAME_MAX), default="")
    shown: Mapped[bool] = mapped_column(Boolean, default=True)
    pos: Mapped[int] = mapped_column(Integer, default=0)
    w: Mapped[int] = mapped_column(Integer, default=0)
    h: Mapped[int] = mapped_column(Integer, default=0)
    # deferred: список не тянет мегабайты из базы
    image: Mapped[bytes] = deferred(mapped_column(LargeBinary))
    thumb: Mapped[bytes] = deferred(mapped_column(LargeBinary))


class SlidePatch(BaseModel):
    name: str | None = Field(default=None, max_length=400)
    on: bool | None = None


class SlideOrder(BaseModel):
    ids: list[int] = Field(max_length=LIMIT)


def _name(text: str) -> str:
    return " ".join(text.split())[:NAME_MAX]


def _out(s: PilotSlide) -> dict[str, Any]:
    return {"id": s.id, "name": s.name, "on": s.shown, "w": s.w, "h": s.h, "v": s.digest[:12]}


def _rows(db: Session, pilot: Pilot) -> list[PilotSlide]:
    return db.query(PilotSlide).filter_by(pilot_id=pilot.id).order_by(PilotSlide.pos, PilotSlide.id).all()


def _own(db: Session, pilot: Pilot, slide_id: int) -> PilotSlide:
    s = db.query(PilotSlide).filter_by(id=slide_id, pilot_id=pilot.id).first()
    if s is None:
        raise HTTPException(404, "slide not found")
    return s


def _jpeg(raw: bytes) -> bytes:
    if not (raw.startswith(b"\xff\xd8\xff") and raw.rstrip(b"\x00").endswith(b"\xff\xd9")):
        raise HTTPException(415, "jpeg required")
    return raw


@router.get("")
def slides(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    return {"items": [_out(s) for s in _rows(db, pilot)], "limit": LIMIT}


@router.post("")
async def add_slide(
    file: UploadFile = File(...),
    thumb: UploadFile = File(...),
    name: str = Form(default="", max_length=400),
    w: int = Form(ge=1, le=20000),
    h: int = Form(ge=1, le=20000),
    db: Session = Depends(get_db),
    pilot: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    image = _jpeg(await read_upload_limited(file, max_bytes=IMAGE_BYTES, label="photo"))
    small = _jpeg(await read_upload_limited(thumb, max_bytes=THUMB_BYTES, label="thumb"))
    digest = hashlib.sha1(image).hexdigest()
    if db.query(PilotSlide.id).filter_by(pilot_id=pilot.id, digest=digest).first():
        raise HTTPException(409, "already added")
    count, last = db.query(func.count(PilotSlide.id), func.max(PilotSlide.pos)).filter_by(pilot_id=pilot.id).one()
    if count >= LIMIT:
        raise HTTPException(422, f"no more than {LIMIT} photos")
    s = PilotSlide(pilot_id=pilot.id, digest=digest, name=_name(name), shown=True, pos=(last or 0) + 1,
                   w=w, h=h, image=image, thumb=small)
    db.add(s)
    db.commit()
    return _out(s)


@router.put("/order")
def order_slides(
    body: SlideOrder, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)
) -> dict[str, Any]:
    """Новый порядок. Не названные (добавлены в другом окне) остаются в конце."""
    place = {i: n for n, i in enumerate(body.ids)}
    rows = sorted(_rows(db, pilot), key=lambda s: place.get(s.id, len(place)))
    for n, s in enumerate(rows, 1):
        s.pos = n
    db.commit()
    return {"items": [_out(s) for s in rows], "limit": LIMIT}


@router.patch("/{slide_id}")
def edit_slide(
    slide_id: int, body: SlidePatch, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)
) -> dict[str, Any]:
    s = _own(db, pilot, slide_id)
    if body.name is not None:
        s.name = _name(body.name)
    if body.on is not None:
        s.shown = body.on
    db.commit()
    return _out(s)


@router.delete("/{slide_id}")
def delete_slide(
    slide_id: int, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)
) -> dict[str, bool]:
    db.delete(_own(db, pilot, slide_id))
    db.commit()
    return {"ok": True}


@router.get("/{slide_id}/{kind}")
def slide_file(
    slide_id: int, kind: str, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)
) -> Response:
    if kind not in ("image", "thumb"):
        raise HTTPException(404, "not found")
    s = _own(db, pilot, slide_id)
    return Response(getattr(s, kind), media_type="image/jpeg", headers={
        # адрес несёт отпечаток (?v=): SQLite может повторно выдать номер удалённой записи
        "Cache-Control": "private, max-age=604800", "Vary": "Cookie", "X-Content-Type-Options": "nosniff"})
