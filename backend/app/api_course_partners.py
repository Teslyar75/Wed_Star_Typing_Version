"""Языковые курсы рядом: партнёры Star Typing.

Обычные курсы приложение ищет в Google Картах само, сервер в этом не участвует. Здесь — только
группы, которые занимаются в нашем приложении и разрешили себя показывать; они стоят первыми и
всегда помечены как партнёры. Партнёров пока нет — список пуст, и блока в приложении нет.

Согласие обязательно (`docs/web/PARTNERS.md`): без `consent_at` запись не показывается.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Boolean, DateTime, Integer, String
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import limits
from app.auth_deps import client_ip, get_current_pilot
from app.db import Base, get_db
from app.pilots import Pilot, is_developer

router = APIRouter(prefix="/api/courses", tags=["courses"])

LANGS = ("en", "de", "es", "fr", "it")
#: Какую редакцию условий принял партнёр (docs/web/PARTNERS.md).
TERMS = "2026-12"


class CoursePartner(Base):
    __tablename__ = "course_partners"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120))
    # Написания города через «|» с краёв: «|київ|киев|kyiv|». Ученик пишет город как привык.
    cities: Mapped[str] = mapped_column(String(600), default="")
    langs: Mapped[str] = mapped_column(String(40), default="")          # «|en|de|»
    online: Mapped[bool] = mapped_column(Boolean, default=False)         # учит через интернет: показываем везде
    url: Mapped[str] = mapped_column(String(300), default="")
    phone: Mapped[str] = mapped_column(String(40), default="")
    address: Mapped[str] = mapped_column(String(200), default="")
    about: Mapped[str] = mapped_column(String(300), default="")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    consent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    consent_terms: Mapped[str] = mapped_column(String(16), default="")


def city_key(text: str) -> str:
    """«  г. Київ » → «київ»: без регистра, лишних пробелов и приставки «г.» / «м.»."""
    text = re.sub(r"[|%_]", " ", text).casefold()
    return re.sub(r"\s+", " ", re.sub(r"^\s*(г|м|місто|город)\.?\s+", "", text)).strip()


class PartnerIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    cities: list[str] = Field(default_factory=list, max_length=12)
    langs: list[str] = Field(min_length=1, max_length=len(LANGS))
    online: bool = False
    url: str = Field(default="", max_length=300)
    phone: str = Field(default="", max_length=40)
    address: str = Field(default="", max_length=200)
    about: str = Field(default="", max_length=300)
    # Партнёр сам согласился, что мы его показываем и рекламируем.
    consent: bool = False

    @field_validator("langs")
    @classmethod
    def _known(cls, v: list[str]) -> list[str]:
        if set(v) - set(LANGS):
            raise ValueError("unknown language")
        return v

    @field_validator("url")
    @classmethod
    def _web(cls, v: str) -> str:
        if v and not re.match(r"https?://[^\s/]+\.[^\s]+$", v):
            raise ValueError("url must start with http:// or https://")
        return v


def _out(p: CoursePartner) -> dict[str, Any]:
    return {"id": p.id, "name": p.name, "langs": p.langs.strip("|").split("|"), "online": p.online, "url": p.url,
            "phone": p.phone, "address": p.address, "about": p.about}


@router.get("/partners")
def partners(request: Request, city: str = Query("", max_length=80), lang: str = Query("en", max_length=8),
             db: Session = Depends(get_db)) -> dict[str, Any]:
    """Партнёры города и языка, сначала местные. Город нигде не сохраняется, вход не нужен."""
    limits.hit(f"courses:{client_ip(request)}", 60, 60)
    rows = db.query(CoursePartner).filter(
        CoursePartner.active.is_(True), CoursePartner.consent_at.is_not(None),
        CoursePartner.langs.contains(f"|{lang}|", autoescape=True)).order_by(CoursePartner.name).all()
    key = city_key(city)
    near = [p for p in rows if key and f"|{key}|" in p.cities]
    return {"partners": [_out(p) for p in near + [p for p in rows if p.online and p not in near]]}


def _staff(me: Pilot = Depends(get_current_pilot)) -> Pilot:
    if not is_developer(me):
        raise HTTPException(403, {"code": "developer_only"})
    return me


@router.post("/partners")
def add_partner(body: PartnerIn, db: Session = Depends(get_db), _me: Pilot = Depends(_staff)) -> dict[str, Any]:
    if not body.consent:
        raise HTTPException(400, {"code": "consent_required"})
    keys = list(dict.fromkeys(k for k in map(city_key, body.cities) if k))
    if not keys and not body.online:
        raise HTTPException(400, {"code": "city_required"})
    p = CoursePartner(
        name=body.name.strip(), cities="|" + "|".join(keys) + "|" if keys else "",
        langs="|" + "|".join(dict.fromkeys(body.langs)) + "|", online=body.online, url=body.url, phone=body.phone.strip(),
        address=body.address.strip(), about=body.about.strip(), consent_terms=TERMS,
        consent_at=datetime.now(timezone.utc).replace(tzinfo=None))
    if len(p.cities) > 600:
        raise HTTPException(400, {"code": "too_many_cities"})
    db.add(p)
    db.commit()
    return _out(p)


@router.delete("/partners/{partner_id}")
def remove_partner(partner_id: int, db: Session = Depends(get_db), _me: Pilot = Depends(_staff)) -> dict[str, bool]:
    """Партнёр отозвал согласие: запись стираем, а не прячем."""
    p = db.get(CoursePartner, partner_id)
    if p is None:
        raise HTTPException(404, {"code": "not_found"})
    db.delete(p)
    db.commit()
    return {"ok": True}
