"""«Убрать лишнее»: предисловия, оглавление, примечания — всё, что в книге не от автора.

Находит бортовой ИИ пилота, без него — признаки (`book_trim.py`, копия десктопа). ИИ отвечает только
номерами абзацев. Очищенная книга — новая запись на полке, полная не меняется.
"""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import book_trim
from app.api_library import PilotText
from app.api_orion import ByoCfg, ProviderError, one_shot
from app.auth_deps import get_current_pilot
from app.config import settings
from app.db import get_db
from app.models import Sentence
from app.pilots import Pilot
from app.text_access import link_pilot_text, require_read, require_write
from app.texts_service import import_text, rebuild_original_body
from app.upload_limits import assert_text_len

router = APIRouter(prefix="/api/texts", tags=["texts"])

_MAX = settings.upload_max_text_chars
WAIT_S = 100              # после этого новых вопросов ИИ не задаём


class PlanIn(BaseModel):
    text: str = Field(default="", max_length=_MAX)
    text_id: int | None = None
    title: str = Field(default="", max_length=300)
    ai: bool = True
    byo: ByoCfg | None = None


class CutIn(BaseModel):
    ranges: list[tuple[int, int]] = Field(min_length=1, max_length=5000)
    text: str = Field(default="", max_length=_MAX)
    text_id: int | None = None
    title: str = Field(default="", max_length=300)


@router.post("/trim-plan")
def trim_plan(body: PlanIn, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot),
              x_orion_key: str | None = Header(default=None),
              x_orion_spare_keys: str | None = Header(default=None)) -> dict:
    """Что предложить убрать. ИИ молчит или не настроен — находим по признакам, `reason` — почему."""
    text, title = body.text, body.title
    if body.text_id is not None:
        doc = require_read(db, pilot, body.text_id)
        text, title = rebuild_original_body(db, doc.id), title or doc.title
    assert_text_len(text)
    who, reason = "", ""
    until = time.monotonic() + WAIT_S

    def ask(prompt: str) -> str:
        nonlocal who, reason
        if reason or time.monotonic() > until:
            return ""
        try:
            reply, who = one_shot(db, pilot, prompt, x_orion_key or "", x_orion_spare_keys, body.byo)
            return reply
        except ProviderError as exc:
            reason = str(exc)
            return ""

    plan = book_trim.plan(text, ask if body.ai else None, title)
    return {**plan, "agent": who if plan["by"] == "ai" else "", "reason": reason}


@router.post("/trim")
def trim(body: CutIn, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Убрать отмеченное: у книги с полки — новой записью, у «Своего текста» — вернуть текст."""
    if body.text_id is None:
        return {"text": book_trim.cut(body.text, body.ranges)}
    doc = require_write(db, pilot, body.text_id)
    if (doc.source or "").startswith("bilingu") or "-" in (doc.lang or ""):
        raise HTTPException(400, "bilingual texts are not editable")
    text = book_trim.cut(rebuild_original_body(db, doc.id), body.ranges)
    if not text.strip():
        raise HTTPException(400, "nothing left")
    row = db.query(PilotText).filter_by(pilot_id=pilot.id, text_id=doc.id).first()
    place = db.query(Sentence).filter_by(text_id=doc.id, idx=row.sentence_id).first() if row and row.sentence_id else None
    new = import_text(db, title=body.title or doc.title, lang=doc.lang or "und", content=text, source=f"trimmed:{doc.id}")
    link_pilot_text(db, pilot, new.id)
    if place is not None:
        same = db.query(Sentence).filter_by(text_id=new.id, body=place.body).order_by(Sentence.idx).first()
        if same is not None:
            db.query(PilotText).filter_by(pilot_id=pilot.id, text_id=new.id).update({"sentence_id": same.idx})
            db.commit()
    return {"text_id": new.id, "title": new.title}
