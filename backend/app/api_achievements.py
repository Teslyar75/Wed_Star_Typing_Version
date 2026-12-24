"""Достижения: сервер решает по общим данным, приложения показывают один и тот же список.

GET  /api/achievements          список, участие в рейтинге
POST /api/achievements/check    только новое — сайт спрашивает во время занятий
POST /api/achievements          обмен: приложение присылает полученное у себя, забирает общее
PUT  /api/achievements/rating   показывать меня в общем рейтинге (по умолчанию нет)
GET  /api/achievements/data     мои данные файлом

Правила — `app/achievements.py`, побайтно те же, что на десктопе. Здесь факты из таблиц сервера.
Присланное приложением принимаем с пометкой «device»: сервер этого не видел. Когда увидит — отметит сам.
"""
from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, Field
from sqlalchemy import Boolean, Integer, String, Text, and_, func, or_, select
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import achievements as rules
from app.accounts_models import PilotAchievement
from app.auth_deps import get_current_pilot
from app.db import Base, get_db
from app.pilots import Pilot
from app.study_log import StudyEvent, _upsert

router = APIRouter(prefix="/api/achievements", tags=["achievements"])

#: Дата неизвестна: получено раньше, чем сервер начал считать.
BEFORE = "-before"


class AchievementState(Base):
    """Счётчики по журналу и то, докуда он уже прочитан."""

    __tablename__ = "achievement_state"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    last_event: Mapped[int] = mapped_column(Integer, default=0)
    #: последнее показанное пилоту достижение (pilot_achievements.id)
    told: Mapped[int] = mapped_column(Integer, default=0)
    #: отпечаток данных: не изменился — считать нечего
    stamp: Mapped[str] = mapped_column(String(160), default="")
    tally: Mapped[str] = mapped_column(Text, default="{}")
    ready: Mapped[bool] = mapped_column(Boolean, default=False)


# ------------------------------------------------------------------- факты
def _day(at: datetime | None) -> str:
    if at is None:
        return ""
    at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
    return at.astimezone().date().isoformat()


def _stamp(db: Session, pilot: Pilot) -> str:
    from app.api_english import CardProgress
    from app.api_missions import DrillProgress
    from app.api_speedread import SpeedResult
    from app.language_progress import LanguageProgressRow, LanguageWordProgress
    from app.sessions import TypingSession

    pid = pilot.id
    parts = [pilot.xp or 0,
             db.scalar(select(func.max(StudyEvent.id)).where(StudyEvent.pilot_id == pid)) or 0,
             db.scalar(select(func.max(TypingSession.id)).where(TypingSession.pilot_id == pid)) or 0,
             db.scalar(select(func.max(SpeedResult.id)).where(SpeedResult.pilot_id == pid)) or 0,
             db.scalar(select(func.sum(DrillProgress.best_stars)).where(DrillProgress.pilot_id == pid)) or 0,
             db.scalar(select(func.count()).select_from(CardProgress).where(_learned(CardProgress, pid))) or 0,
             db.scalar(select(func.count()).select_from(LanguageWordProgress).where(
                 LanguageWordProgress.pilot_id == pid, LanguageWordProgress.known.is_(True))) or 0,
             db.scalar(select(func.max(LanguageProgressRow.updated_at)).where(
                 LanguageProgressRow.pilot_id == pid)) or ""]
    return "|".join(map(str, parts))[:160]


def _learned(card, pid: int):
    return and_(card.pilot_id == pid, or_(card.known == 1, card.bin == "learned", card.interval >= 21))


def facts(db: Session, pilot: Pilot) -> dict[str, Any]:
    from app.api_english import CardProgress, VocabWord
    from app.api_missions import DrillProgress
    from app.api_speedread import SpeedResult
    from app.language_progress import LanguageProgressRow, LanguageWordProgress
    from app.sessions import TypingSession

    pid = pilot.id
    runs = [(_day(at), cpm or 0, acc or 0) for at, cpm, acc in db.execute(
        select(TypingSession.created_at, TypingSession.cpm, TypingSession.acc)
        .where(TypingSession.pilot_id == pid, TypingSession.chars >= rules.MIN_CHARS))]
    stars = list(db.scalars(select(DrillProgress.best_stars).where(DrillProgress.pilot_id == pid)))
    speed = db.execute(select(SpeedResult.created_at, SpeedResult.mode, SpeedResult.wpm, SpeedResult.words,
                              SpeedResult.score).where(SpeedResult.pilot_id == pid)).all()
    out: dict[str, Any] = {
        "cpm": [(d, cpm) for d, cpm, _acc in runs],
        "clean": [(d, cpm) for d, cpm, acc in runs if acc >= 97],
        "acc": [(d, acc) for d, _cpm, acc in runs],
        "missions": sum((s or 0) > 0 for s in stars), "missions_3star": sum((s or 0) >= 3 for s in stars),
        "xp": int(pilot.xp or 0),
        # Чтение «с пониманием» — только там, где была проверка: у остальных заходов оценка равна скорости.
        "read": [(_day(at), score) for at, _m, wpm, _w, score in speed if wpm and 0 < (score or 0) < wpm],
        "schulte": [(_day(at), score) for at, mode, _wpm, words, score in speed if mode == "schulte" and words == 25],
    }
    known = db.scalar(select(func.count()).select_from(CardProgress).where(_learned(CardProgress, pid))) or 0
    if known:
        out["en:known"] = known
        if known >= 1000:
            top = db.scalar(select(func.count()).select_from(CardProgress).join(
                VocabWord, VocabWord.id == CardProgress.word_id).where(
                _learned(CardProgress, pid), VocabWord.rank.between(1, 1000)))
            out["en:set_1000"] = 1 if (top or 0) >= 1000 else 0
    words: dict[str, set[str]] = {}
    for lang, slug in db.execute(select(LanguageWordProgress.language, LanguageWordProgress.slug).where(
            LanguageWordProgress.pilot_id == pid, LanguageWordProgress.known.is_(True))):
        words.setdefault(lang, set()).add(slug)
    for lang, raw in db.execute(select(LanguageProgressRow.language, LanguageProgressRow.data).where(
            LanguageProgressRow.pilot_id == pid)).all():
        if lang not in rules.LANGS:
            continue
        data = _json(raw)
        mine = words.setdefault(lang, set())
        when = {s: (w or {}).get("known_at") for s, w in (data.get("words") or {}).items() if isinstance(w, dict)}
        mine |= {s for s, c in (data.get("cards") or {}).items() if isinstance(c, dict) and (c.get("interval") or 0) >= 21}
        out[f"{lang}:known"] = rules.counted(when.get(s) for s in mine)
    for lang, mine in words.items():
        out.setdefault(f"{lang}:known", len(mine))
        if len(mine) >= 1000:
            out[f"{lang}:set_1000"] = 1 if _whole_set(lang, mine) else 0
    return out


def _whole_set(lang: str, mine: set[str]) -> bool:
    from app.api_language_learning import _vocab

    try:
        slugs = set(_vocab(lang).get_slugs_by_freq_band("top-1000"))
    except Exception:  # noqa: BLE001 — каталог языка сейчас недоступен: посчитаем в другой раз
        return False
    return len(slugs) >= 1000 and slugs <= mine


def _json(raw: str | None) -> dict:
    try:
        d = json.loads(raw or "{}")
    except ValueError:
        return {}
    return d if isinstance(d, dict) else {}


# ------------------------------------------------------------------- хранение
def _rows(db: Session, pid: int) -> dict[str, PilotAchievement]:
    return {r.achievement_id: r for r in db.scalars(select(PilotAchievement).where(PilotAchievement.pilot_id == pid))}


def _noon(day: str) -> datetime:
    return datetime.fromisoformat(f"{day}T12:00:00+00:00")


def _save(db: Session, pid: int, key: str, day: str, value: float, source: str) -> None:
    at = _noon(day) if day else datetime.now(timezone.utc)
    db.execute(_upsert(db.connection(), PilotAchievement.__table__).values(
        pilot_id=pid, achievement_id=key, earned_at=at, value=round(value), source=source if day else source + BEFORE,
    ).on_conflict_do_nothing(index_elements=["pilot_id", "achievement_id"]))


def _got(rows: dict[str, PilotAchievement]) -> dict[str, dict]:
    return {k: {"day": "" if r.source.endswith(BEFORE) else r.earned_at.date().isoformat(), "value": r.value,
                "source": r.source.removesuffix(BEFORE)} for k, r in rows.items() if rules.rule_of(k)}


def evaluate(db: Session, pilot: Pilot, *, force: bool = False) -> dict[str, Any] | None:
    """Дочитать журнал, записать новое. Возвращает факты; None — с прошлого раза ничего не изменилось."""
    pid = pilot.id
    st = db.get(AchievementState, pid)
    stamp = _stamp(db, pilot)
    if st is not None and st.ready and st.stamp == stamp and not force:
        return None
    first = st is None or not st.ready
    if st is None:
        # Два запроса сразу после входа: второй не должен упасть на той же строке.
        db.execute(_upsert(db.connection(), AchievementState.__table__).values(
            pilot_id=pid, last_event=0, told=0, stamp="", tally="{}", ready=False,
        ).on_conflict_do_nothing(index_elements=["pilot_id"]))
        st = db.get(AchievementState, pid)
    rows = _rows(db, pid)
    sure = {k for k, r in rows.items() if r.source.startswith("server")}
    tally, new = rules.Tally(_json(st.tally)), {}
    q = select(StudyEvent).where(StudyEvent.pilot_id == pid, StudyEvent.id > st.last_event)
    for e in db.scalars(q.order_by(StudyEvent.done_at) if first else q.order_by(StudyEvent.id)):
        new.update(tally.feed({"day": e.day, "section": e.section, "lang": e.lang, "ref": e.ref, "ok": e.ok,
                               "score": e.score}, sure | set(new)))
        st.last_event = max(st.last_event, e.id)
    found = facts(db, pilot)
    today = date.today().isoformat()
    for key, x in rules.check(found, sure | set(new), rules.LANGS).items():
        new[key] = {**x, "day": x["day"] or ("" if first else today)}
    for key, x in new.items():
        if key in rows:
            rows[key].source = "server" + (BEFORE if rows[key].source.endswith(BEFORE) else "")
        else:
            _save(db, pid, key, x["day"], x["value"], "server")
    st.tally = json.dumps(tally.data, ensure_ascii=False, separators=(",", ":"))
    st.stamp, st.ready = stamp, True
    if first:                                   # прежнее не объявляем: его может быть три десятка сразу
        st.told = db.scalar(select(func.max(PilotAchievement.id)).where(PilotAchievement.pilot_id == pid)) or 0
    db.commit()
    return {**tally.data["best"], **found}


def grant(db: Session, pilot: Pilot | None, key: str) -> None:
    """Получено то, что видно только самому разделу (пройден уровень «Пути»)."""
    if pilot is None or rules.rule_of(key) is None:
        return
    row = db.scalar(select(PilotAchievement).where(
        PilotAchievement.pilot_id == pilot.id, PilotAchievement.achievement_id == key))
    if row is None:
        _save(db, pilot.id, key, date.today().isoformat(), rules.rule_of(key)["need"], "server")
    elif not row.source.startswith("server"):
        row.source = row.source.replace("device", "server")
    else:
        return
    db.commit()


def earned(db: Session, pilot: Pilot) -> dict[str, dict]:
    evaluate(db, pilot)
    return _got(_rows(db, pilot.id))


def counts(db: Session, pid: int) -> tuple[int, int]:
    """(получено, всего): всего — общие и по языкам, которыми пилот занимался."""
    got = _got(_rows(db, pid))
    st = db.get(AchievementState, pid)
    langs = rules.Tally(_json(st.tally if st else "")).langs
    return len(got), len(rules.view(got, {}, langs))


# ------------------------------------------------------------------- запросы
class ItemIn(BaseModel):
    key: str = Field(max_length=64)
    day: str = Field(default="", max_length=10)
    value: float = Field(default=0, ge=0, le=1e9)


class ExchangeIn(BaseModel):
    items: list[ItemIn] = Field(max_length=1000)


class RatingIn(BaseModel):
    on: bool


def _list(db: Session, pilot: Pilot, lang: str = "") -> dict[str, Any]:
    values = evaluate(db, pilot, force=True) or {}
    st = db.get(AchievementState, pilot.id)
    langs = rules.Tally(_json(st.tally)).langs | {k.split(":")[0] for k, v in values.items()
                                                  if k.endswith(":known") and v}
    langs |= {lang} & set(rules.LANGS)          # «Журнал» языка показывает его цели и новичку
    items = rules.view(_got(_rows(db, pilot.id)), values, langs)
    return {"items": items, "done": sum(x["earned"] for x in items), "total": len(items),
            "in_rating": bool(pilot.in_rating)}


@router.get("")
def achievements(lang: str = "", db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    return _list(db, me, lang)


@router.post("/check")
def check_new(db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    evaluate(db, me)
    st = db.get(AchievementState, me.id)
    rows = [r for r in db.scalars(select(PilotAchievement).where(
        PilotAchievement.pilot_id == me.id, PilotAchievement.id > st.told).order_by(PilotAchievement.id))]
    if not rows:
        return {"new": []}
    st.told = rows[-1].id
    db.commit()
    keys = {r.achievement_id: r for r in rows if r.source == "server"}      # о своём приложение сказало само
    return {"new": [x for x in rules.view(_got(keys), {}, ()) if x["earned"]]}


@router.post("")
def exchange(body: ExchangeIn, db: Session = Depends(get_db),
             me: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    evaluate(db, me)
    rows, limit = _rows(db, me.id), (date.today() + timedelta(days=1)).isoformat()
    for x in body.items:
        rule = rules.rule_of(x.key)
        if rule is None or not rules.meets(rule, x.value):
            continue
        day = x.day if rules._number(x.day) and "2000" < x.day <= limit else ""
        row = rows.get(x.key)
        if row is None:
            _save(db, me.id, x.key, day, x.value, "device")
        elif day and (row.source.endswith(BEFORE) or day < row.earned_at.date().isoformat()):
            row.earned_at, row.source = _noon(day), row.source.removesuffix(BEFORE)
    db.commit()
    return {"items": [{"key": k, **v} for k, v in _got(_rows(db, me.id)).items()]}


@router.put("/rating")
def rating(body: RatingIn, db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, bool]:
    me.in_rating = body.on
    db.commit()
    return {"in_rating": body.on}


@router.get("/data")
def my_data(db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> Response:
    """Всё, что сервер хранит о пилоте, одним файлом."""
    from app import personal_data

    text = json.dumps(personal_data.export(db, me), ensure_ascii=False, indent=1, default=str)
    return Response(text, media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="star-typing-data.json"'})
