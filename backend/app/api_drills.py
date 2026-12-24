"""«Тренажёры» раздела «Языки»: диктант, повтор за диктором, род, звуки и смысл фразы.

GET  /api/languages/{code}/drills?level=&lesson=              какие есть и сколько пройдено
GET  /api/languages/{code}/drills/{name}?level=&lesson=       задания одного захода
POST /api/languages/{code}/drills/{name}/answer               ответ; проверяет сервер

Задания и проверка — app/drills.py, тот же файл, что в десктопе. Слова берутся из уроков «Пути»,
прогресс лежит в path_progress рядом с ним. Слова, написанные с ошибкой, встают в повторение на сегодня.
"""

from __future__ import annotations

import json
from collections import OrderedDict
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import api_path, drills, study_log
from app.auth_deps import get_current_pilot, get_optional_pilot
from app.db import get_db
from app.pilots import Pilot

router = APIRouter(prefix="/api/languages/{code}/drills", tags=["drills"])

_KEEP = 24
_cards: OrderedDict[tuple, tuple[list, list[dict]]] = OrderedDict()


def _pick(db: Session, code: str, level: str, name: str, lesson: int) -> list[dict]:
    lessons = api_path.lessons_of(db, code, level)
    if lesson > len(lessons):
        raise HTTPException(404, "lesson not found")
    key = (code, level, name, lesson)
    hit = _cards.get(key)
    if hit is None or hit[0] is not lessons:          # уроки пересобраны — задания тоже
        hit = (lessons, drills.pick(code, level, name, drills.words_of(lessons, lesson)))
        _cards[key] = hit
        while len(_cards) > _KEEP:
            _cards.popitem(last=False)
    return hit[1]


def _progress(db: Session, pilot: Pilot | None) -> dict:
    from app.api_integration import PathProgress

    return api_path._load(db.get(PathProgress, pilot.id)) if pilot else {}


def _name(code: str, name: str) -> str:
    if name not in drills.names(code):
        raise HTTPException(404, "unknown drill")
    return name


@router.get("")
def drills_home(code: str, level: str = "", lesson: int = Query(0, ge=0), db: Session = Depends(get_db),
                pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    levels = api_path._levels(code)
    level = level if level in levels else levels[0] if levels else ""
    if not level:
        raise HTTPException(404, "no levels")
    out = {"code": code, "level": level, "levels": levels, "lesson": lesson,
           **api_path._gate(db, pilot, code, level)}
    recs = _progress(db, pilot)
    out["drills"] = [{"name": n, "stats": drills.stats(_pick(db, code, level, n, lesson), recs)}
                     for n in drills.names(code, lesson)] if out["unlocked"] else []
    return out


@router.get("/{name}")
def drills_session(code: str, name: str, level: str, lesson: int = Query(0, ge=0), db: Session = Depends(get_db),
                   pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    _name(code, name)
    api_path._open(db, pilot, code, level)
    recs = _progress(db, pilot)
    cards = drills.session(_pick(db, code, level, name, lesson), recs, name)
    return {"level": level, "lesson": lesson, "cards": [drills.public(code, name, c, recs.get(c["key"])) for c in cards],
            "options": [list(x) for x in drills.OPTIONS.get(code, ())] if name == drills.GENDER else [],
            "letters": drills.LETTERS.get(code, "") if name == drills.DICTATION else ""}


class AnswerIn(BaseModel):
    level: str = Field(max_length=8)
    id: str = Field(max_length=200)
    #: диктант: весь текст (full) или слова по порядку (gaps)
    mode: str = Field(default="full", pattern="^(full|gaps)$")
    text: str = Field(default="", max_length=400)
    words: list[str] = Field(default_factory=list, max_length=8)
    #: род: выбранный артикль; звуки и смысл: номер варианта
    option: str = Field(default="", max_length=4)
    #: повтор за диктором: что распознало устройство, до пяти вариантов
    said: list[str] = Field(default_factory=list, max_length=8)


@router.post("/{name}/answer")
def drills_answer(code: str, name: str, body: AnswerIn, db: Session = Depends(get_db),
                  pilot: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    from app.api_integration import PathProgress

    _name(code, name)
    api_path._open(db, pilot, code, body.level)
    card = next((c for c in _pick(db, code, body.level, name, 0) if c["id"] == body.id), None)
    if card is None:
        raise HTTPException(404, "card not found")
    if name == drills.GENDER:
        got = drills.answer(code, card, body.option)
        score = 100 if got["ok"] else 0
    elif name in drills.CHOICE:
        got = drills.choose(card, body.option)
        score = 100 if got["ok"] else 0
    elif name == drills.SHADOW:
        got = drills.heard(card["text"], [v[:400] for v in body.said])
        score = got["score"]
    else:
        got = (drills.check(card["text"], body.text) if body.mode == "full"
               else drills.check_gaps(card, [w[:80] for w in body.words]))
        score = got["score"]
        words = drills.words_of(api_path.lessons_of(db, code, body.level))
        got["missed"] = drills.missed_slugs(card, got["words"], words)
    row = db.get(PathProgress, pilot.id)
    if row is None:
        row = PathProgress(pilot_id=pilot.id, progress="{}", marks="{}")
        db.add(row)
    progress = api_path._load(row)
    progress[card["key"]] = drills.record(progress.get(card["key"]), name, score)
    row.progress = json.dumps(progress, ensure_ascii=False)
    # речь распознаёт браузер ученика — учитель видит такую оценку с пометкой «с устройства»
    study_log.add(db, pilot.id, section=name, lang=code, ref=card["key"], score=score, ok=got["ok"],
                  checked=name != drills.SHADOW)
    db.commit()
    if got.get("missed"):
        _repeat(db, pilot, code, got["missed"])
    return got


def _repeat(db: Session, pilot: Pilot, code: str, slugs: list[str]) -> None:
    """Слова с ошибками — в «Проверку систем» на сегодня: карточка начинается заново, как после «Снова»."""
    if code == "en":
        from app import api_english as en

        for w in en._attach_ids(db, [{"slug": s, "word": s} for s in slugs]):
            if w["id"]:
                card = en._card(db, pilot.id, w["id"])
                card.ease, card.interval, card.reps = en.sm2(card.ease or 2.5, card.interval or 0, card.reps or 0, 1)
                card.due = date.today()
        db.commit()
        return
    from stamina.languages.core.scheduler import SM2Scheduler

    from app.language_progress import load_progress

    progress = load_progress(db, pilot.id, code)
    for slug in slugs:
        card = SM2Scheduler.next_interval(progress.get_card(slug), 1)
        card.due_date = date.today()
        progress.update_card(slug, card)
    db.commit()
