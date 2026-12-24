"""Журнал занятий: что сделано, когда, в каком приложении и с каким результатом.

Из него берутся отчёты учителю, достижения и итоги дня. Одно занятие — одна строка
`study_events`; повторная отправка с тем же номером ничего не меняет, поэтому приложение,
потерявшее связь, может спокойно прислать всё заново. `study_days` — готовые итоги дня.

Номер занятия (`event_id`) одинаков, откуда бы оно ни пришло:

    a:<язык>:<мс>     ответ (слово, речь, повторение) с известным временем
    run:<хеш>         заход набора — по тем же полям, что и обмен с десктопом
    sr:<мс>           скорочтение
    остальное         случайный номер, который приложение придумало при записи

Набор, речь, повторение и скорочтение попадают сюда сами — при записи своей таблицы
(`_watch`). Остальные места вызывают `add`.
"""
from __future__ import annotations

import hashlib
import json
import uuid
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import (
    Boolean, DateTime, Index, Integer, String, UniqueConstraint, event, func, insert, select, update,
)
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import Mapped, Session, mapped_column, object_session

from app.db import Base

CLIENTS = ("web", "desktop", "mobile")
#: Пауза длиннее — человек отошёл: время между ответами дальше не считаем.
PAUSE = 120
#: Оценку речи сначала пишет распознавание, потом раздел, где говорили. Это одно занятие.
SAME_SPEECH = timedelta(seconds=10)


class StudyEvent(Base):
    __tablename__ = "study_events"
    __table_args__ = (
        UniqueConstraint("pilot_id", "event_id", name="uq_study_event"),
        Index("ix_study_events_when", "pilot_id", "done_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer)
    event_id: Mapped[str] = mapped_column(String(80))
    client: Mapped[str] = mapped_column(String(12), default="web")
    lang: Mapped[str] = mapped_column(String(8), default="")
    section: Mapped[str] = mapped_column(String(24), default="")
    ref: Mapped[str] = mapped_column(String(160), default="")      # слово, урок, миссия
    ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seconds: Mapped[int] = mapped_column(Integer, default=0)
    task_id: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    #: Ответ проверил сам сервер. Иначе это «оценка с устройства».
    checked: Mapped[bool] = mapped_column(Boolean, default=False)
    day: Mapped[str] = mapped_column(String(10), default="")       # день ученика, YYYY-MM-DD
    done_at: Mapped[datetime] = mapped_column(DateTime)            # когда сделано, UTC
    received_at: Mapped[datetime] = mapped_column(DateTime)        # когда дошло до сервера, UTC


class StudyDay(Base):
    __tablename__ = "study_days"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    day: Mapped[str] = mapped_column(String(10), primary_key=True)
    lang: Mapped[str] = mapped_column(String(8), primary_key=True, default="")
    section: Mapped[str] = mapped_column(String(24), primary_key=True, default="")
    items: Mapped[int] = mapped_column(Integer, default=0)
    good: Mapped[int] = mapped_column(Integer, default=0)
    seconds: Mapped[int] = mapped_column(Integer, default=0)


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _utc(at: datetime) -> datetime:
    return at.astimezone(timezone.utc).replace(tzinfo=None) if at.tzinfo else at


def _ms(at: datetime) -> int:
    return round(_utc(at).replace(tzinfo=timezone.utc).timestamp() * 1000)


def run_id(run: dict) -> str:
    from app.desktop_sync import _run_key

    return "run:" + hashlib.sha1(json.dumps(_run_key(run)).encode()).hexdigest()


def _upsert(con, table):
    return (postgresql if con.dialect.name == "postgresql" else sqlite).insert(table)


def _to_day(con, pid: int, day: str, lang: str, section: str, items: int, good: int, seconds: int) -> None:
    t = StudyDay.__table__
    con.execute(_upsert(con, t).values(
        pilot_id=pid, day=day, lang=lang, section=section, items=items, good=good, seconds=seconds,
    ).on_conflict_do_update(index_elements=["pilot_id", "day", "lang", "section"], set_={
        "items": t.c["items"] + items, "good": t.c.good + good, "seconds": t.c.seconds + seconds}))


def write(con, pid: int, *, section: str, lang: str = "", ref: str = "", ok: bool | None = None,
          score: int | None = None, seconds: float | None = None, client: str = "web", event_id: str = "",
          task_id: int | None = None, checked: bool = False, at: datetime | None = None, day: str = "") -> bool:
    """Записать занятие. False — оно уже есть (или это гость)."""
    if not pid:
        return False
    t, now = StudyEvent.__table__, utcnow()
    done = min(_utc(at), now) if at else now
    ref = str(ref or "")[:160]
    if score is not None:
        score = max(0, min(100, int(score)))
        twin = con.execute(select(t).where(
            t.c.pilot_id == pid, t.c.section == "speaking", t.c.score == score, t.c.client == client,
            t.c.done_at.between(done - SAME_SPEECH, done + SAME_SPEECH),
        ).order_by(t.c.id.desc()).limit(1)).first() if section != "speaking" and client != "desktop" else None
        if twin is not None:
            # Та же речь, уже записанная распознаванием: уточняем, где говорили, второй раз не считаем.
            if event_id and con.execute(select(t.c.id).where(
                    t.c.pilot_id == pid, t.c.event_id == event_id[:80])).first():
                return False
            con.execute(update(t).where(t.c.id == twin.id).values(
                section=section, lang=lang, ref=ref or twin.ref, task_id=task_id or twin.task_id,
                event_id=event_id[:80] or twin.event_id, ok=twin.ok if ok is None else ok))
            good = 1 if twin.ok else 0
            _to_day(con, pid, twin.day, twin.lang, twin.section, -1, -good, -twin.seconds)
            _to_day(con, pid, twin.day, lang, section, 1, 1 if (twin.ok if ok is None else ok) else 0, twin.seconds)
            return False
    if seconds is None:
        prev = con.execute(select(func.max(t.c.done_at)).where(
            t.c.pilot_id == pid, t.c.done_at < done, t.c.done_at >= done - timedelta(seconds=PAUSE))).scalar()
        seconds = (done - prev).total_seconds() if prev else 0
    seconds = max(0, min(6 * 3600, round(seconds)))
    day = day or (date.today().isoformat() if at is None else
                  done.replace(tzinfo=timezone.utc).astimezone().date().isoformat())
    added = con.execute(_upsert(con, t).values(
        pilot_id=pid, event_id=(event_id or uuid.uuid4().hex)[:80], client=client, lang=lang[:8], section=section[:24],
        ref=ref, ok=ok, score=score, seconds=seconds, task_id=task_id, checked=checked, day=day, done_at=done,
        received_at=now).on_conflict_do_nothing(index_elements=["pilot_id", "event_id"]).returning(t.c.id)).first()
    if added is None:
        return False
    _to_day(con, pid, day, lang[:8], section[:24], 1, 1 if ok else 0, seconds)
    return True


def add(db: Session, pilot_id: int | None, **row) -> bool:
    """Записать занятие в той же транзакции; `commit` — за вызвавшим."""
    row.setdefault("client", db.info.get("client", "web"))
    return write(db.connection(), int(pilot_id or 0), **row)


def exists(db: Session, pilot_id: int, event_id: str) -> bool:
    return db.query(StudyEvent.id).filter_by(pilot_id=pilot_id, event_id=event_id[:80]).first() is not None


def client_of(headers) -> str:
    """Откуда запрос: сайт, «Мобильный модуль» / телефон или десктоп."""
    if str(headers.get("user-agent") or "").startswith("StarTyping-"):
        return "desktop"
    if "/mobile-module/" in str(headers.get("referer") or ""):
        return "mobile"
    has_cookie = "st_token=" in str(headers.get("cookie") or "")
    return "mobile" if headers.get("authorization") and not has_cookie else "web"


# ------------------------------------------------------- таблицы, которые уже есть
def _watch(model, describe) -> None:
    @event.listens_for(model, "before_insert")
    def _inserting(_mapper, _con, row) -> None:
        row.study_at = row.created_at       # время задано — перенос с десктопа; у живых его поставит база

    @event.listens_for(model, "after_insert")
    def _inserted(_mapper, con, row) -> None:
        db, at = object_session(row), row.study_at
        known = describe(row, at)
        known["event_id"] = getattr(row, "study_event", "") or known.get("event_id", "")
        write(con, int(row.pilot_id or 0), at=at, task_id=getattr(row, "study_task", None),
              checked=bool(getattr(row, "study_checked", False)), client=getattr(row, "study_client", "") or (
                  "desktop" if at else (db.info.get("client", "web") if db else "web")), **known)


def install() -> None:
    """Подключить один раз, когда все таблицы уже объявлены (app/db.py)."""
    from app.api_english import ReviewLog, SpeechAttempt
    from app.api_speedread import SpeedResult
    from app.sessions import TypingSession

    if getattr(install, "done", False):
        return
    install.done = True

    def answer(at) -> str:
        return f"a:en:{_ms(at)}" if at else ""

    _watch(TypingSession, lambda r, at: dict(
        section="typing", lang=r.lang or "", ref=r.mode or "", score=round(r.acc or 0), ok=(r.acc or 0) >= 95,
        seconds=r.elapsed or 0,
        event_id=run_id({k: getattr(r, k) for k in ("mode", "chars", "typed", "errors", "cpm", "elapsed")})))
    _watch(SpeechAttempt, lambda r, at: dict(
        section=r.mode or "speaking", lang="en", ref=f"w:{r.word_id}" if r.word_id else "", score=r.score or 0,
        ok=bool(r.ok), event_id=answer(at)))
    _watch(ReviewLog, lambda r, at: dict(
        section="review", lang="en", ref=f"w:{r.word_id}", ok=(r.grade or 0) >= 3, event_id=answer(at)))
    _watch(SpeedResult, lambda r, at: dict(
        section="speedread", ref=r.mode or "", seconds=r.elapsed or 0, event_id=f"sr:{_ms(at)}" if at else ""))
