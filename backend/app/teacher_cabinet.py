"""Кабинет учителя: выдача группе, «Требуют внимания», таблица группы, страница ученика, письма-сводки.

Учитель видит только работу по своим заданиям. Занятия вне заданий — сколько и в каких разделах,
без содержания — появляются, если ученик сам это включил (`TeacherGroupMember.share_activity`).
Тексты, книги, фотографии, переписка и разговоры с Орионом сюда не попадают ни в каком виде.
"""
from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import Integer, String, func, update
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import localize, mailer, practice_check
from app.api_english import (
    PracticeItemIn, PracticeRep, PracticeTask, PracticeTaskEvent, PracticeTaskIn,
    _practice_items, _practice_task_in, _practice_view, _practice_views, _round, _task_event, round_kind,
)
from app.db import Base, get_db
from app.pilots import Pilot
from app.study_log import StudyDay, StudyEvent
from app.teacher_access import (
    TeacherGroup, TeacherGroupMember, get_owned_group, group_student_ids, require_teacher, teacher_student_ids,
)

log = logging.getLogger("star.teacher")
router = APIRouter(prefix="/api/teacher", tags=["teacher"])

#: Столько неудач подряд на одном пункте — ученик застрял.
STUCK = 4
#: Сколько часов ждём, прежде чем сказать «не начато».
FRESH_HOURS = 24
WEEKS = 8


class TeacherDigest(Base):
    """Письмо-сводка: выключено, каждый день или по понедельникам."""

    __tablename__ = "teacher_digests"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    mode: Mapped[str] = mapped_column(String(8), default="off")
    lang: Mapped[str] = mapped_column(String(2), default="ru")
    last_day: Mapped[str] = mapped_column(String(10), default="")


def _name(p: Pilot | None, pid: int = 0) -> str:
    return (p.display_name or p.callsign) if p else f"#{pid}"


def _people(db: Session, ids) -> dict[int, Pilot]:
    ids = list(ids)
    return {p.id: p for p in db.query(Pilot).filter(Pilot.id.in_(ids))} if ids else {}


def _tasks(db: Session, teacher: Pilot, student_ids) -> list[PracticeTask]:
    ids = list(student_ids)
    if not ids:
        return []
    return (db.query(PracticeTask).filter(PracticeTask.creator_id == teacher.id, PracticeTask.pilot_id.in_(ids))
            .order_by(PracticeTask.id).all())


def _own_student(db: Session, teacher: Pilot, pilot_id: int) -> Pilot:
    pilot = db.get(Pilot, pilot_id) if pilot_id in teacher_student_ids(db, teacher.id) else None
    if pilot is None:
        raise HTTPException(404, "student not found")
    return pilot


# ------------------------------------------------------------- выдача группе
class AssignIn(PracticeTaskIn):
    #: Пусто — вся группа; иначе только эти ученики.
    student_ids: list[int] = Field(default_factory=list, max_length=500)


def _copy(db: Session, pid: int, **fields) -> PracticeTask:
    task = PracticeTask(pilot_id=pid, **fields)
    db.add(task)
    db.commit()
    _task_event(db, task, "assigned", actor_id=task.creator_id, detail=task.title)
    return task


@router.post("/groups/{group_id}/assign")
def assign(group_id: int, body: AssignIn, db: Session = Depends(get_db),
           teacher: Pilot = Depends(require_teacher)) -> dict:
    """Одно задание — каждому в группе. Кто вступит позже, получит его, пока срок не вышел."""
    group = get_owned_group(db, group_id, teacher)
    members = [s for s in group_student_ids(db, group.id) if s != teacher.id]
    chosen = [s for s in members if s in set(body.student_ids)] if body.student_ids else members
    if not chosen:
        raise HTTPException(400, {"code": "no_students"})
    ids, items, _ = _practice_task_in(db, body, teacher)
    if not items:
        raise HTTPException(400, {"code": "no_items"})
    everyone = len(chosen) == len(members)
    common = dict(creator_id=teacher.id, title=body.title.strip(), note=body.note.strip(), set_id=body.set_id.strip(),
                  kind=body.kind, goal=int(body.goal), deadline=body.deadline.strip(), word_ids=json.dumps(ids), lang=body.lang,
                  items=json.dumps(items, ensure_ascii=False), group_id=group.id,
                  # «~» — выдано не всем: новичкам такое задание не достаётся
                  batch=("" if everyone else "~") + uuid.uuid4().hex[:24])
    for pid in chosen:
        _copy(db, pid, **common)
    return {"batch": common["batch"], "tasks": len(chosen), "kind": body.kind}


def give_current(db: Session, group: TeacherGroup, pilot_id: int) -> int:
    """Новичку — действующие задания группы (у кого срок не вышел)."""
    today, given, have = date.today().isoformat(), 0, set()
    rows = db.query(PracticeTask).filter(PracticeTask.group_id == group.id, PracticeTask.batch != "").order_by(
        PracticeTask.id).all()
    have = {t.batch for t in rows if t.pilot_id == pilot_id}
    for t in rows:
        if t.batch in have or t.batch.startswith("~") or (t.deadline and t.deadline < today):
            continue
        have.add(t.batch)
        _copy(db, pilot_id, creator_id=t.creator_id, title=t.title, note=t.note, set_id=t.set_id, goal=t.goal,
              deadline=t.deadline, word_ids=t.word_ids, items=t.items, lang=t.lang, group_id=t.group_id, batch=t.batch, kind=t.kind)
        given += 1
    return given


class BatchIn(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=400)
    deadline: str = Field(default="", max_length=10)


def _day(value: str) -> str:
    value = value.strip()
    if value:
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise HTTPException(400, "bad deadline") from exc
    return value


def _batch(db: Session, teacher: Pilot, batch: str) -> list[PracticeTask]:
    rows = db.query(PracticeTask).filter(PracticeTask.creator_id == teacher.id, PracticeTask.batch == batch).all() \
        if batch else []
    if not rows:
        raise HTTPException(404, "batch not found")
    return rows


@router.patch("/batches/{batch}")
def edit_batch(batch: str, body: BatchIn, db: Session = Depends(get_db),
               teacher: Pilot = Depends(require_teacher)) -> dict:
    """Название, пояснение и срок — сразу у всей группы. Сделанное не меняется."""
    rows, deadline = _batch(db, teacher, batch), _day(body.deadline)
    for t in rows:
        t.title, t.note, t.deadline = body.title.strip(), body.note.strip(), deadline
    db.commit()
    return {"tasks": len(rows)}


@router.delete("/batches/{batch}")
def delete_batch(batch: str, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    rows = _batch(db, teacher, batch)
    ids = [t.id for t in rows]
    db.query(PracticeRep).filter(PracticeRep.task_id.in_(ids)).delete()
    db.query(PracticeTaskEvent).filter(PracticeTaskEvent.task_id.in_(ids)).delete()
    db.query(PracticeTask).filter(PracticeTask.id.in_(ids)).delete()
    db.commit()
    return {"tasks": len(ids)}


# ------------------------------------------------------- принять / вернуть
class ReviewIn(BaseModel):
    action: str = Field(pattern="^(accept|return)$")
    note: str = Field(default="", max_length=400)
    #: При возврате можно назначить новый срок; пусто — прежний.
    deadline: str = Field(default="", max_length=10)


@router.post("/tasks/{task_id}/review")
def review(task_id: int, body: ReviewIn, db: Session = Depends(get_db),
           teacher: Pilot = Depends(require_teacher)) -> dict:
    task = db.get(PracticeTask, task_id)
    if task is None or task.creator_id != teacher.id or task.pilot_id not in teacher_student_ids(db, teacher.id):
        raise HTTPException(404, "task not found")
    note = body.note.strip()
    if body.action == "return":
        if not note:
            raise HTTPException(400, {"code": "note_required"})
        if not _practice_view(db, task, teacher.id)["complete"]:
            raise HTTPException(409, {"code": "not_done"})
    n = _round(db, task)
    task.review = "accepted" if body.action == "accept" else "returned"
    task.review_note = note
    if body.action == "return":
        task.deadline = _day(body.deadline) or task.deadline
        # Делать заново: зачёты снимаются, попытки остаются — по ним видно, где было трудно.
        db.query(PracticeRep).filter_by(task_id=task.id, pilot_id=task.pilot_id).update(
            {"good": 0, "checked": 0, "streak": 0, **({"attempts": 0, "last_score": 0} if task.kind == "check" else {})})
    db.commit()
    _task_event(db, task, round_kind(task.review, n), actor_id=teacher.id, detail=note)
    return _practice_view(db, task, teacher.id)


# --------------------------------------------------- «Требуют внимания»
def _signals(db: Session, tasks: list[PracticeTask], views: list[dict]) -> list[dict]:
    """Один ученик и одно задание — один повод, самый важный; «застрял» — отдельно."""
    today = date.today()
    soon = (today + timedelta(days=1)).isoformat()
    old = datetime.utcnow() - timedelta(hours=FRESH_HOURS)
    people = _people(db, {t.pilot_id for t in tasks})
    out = []
    for t, v in zip(tasks, views):
        base = {"student": {"id": t.pilot_id, "name": _name(people.get(t.pilot_id), t.pilot_id)},
                "task": {k: v[k] for k in ("id", "title", "deadline", "pct", "state", "late", "device", "done_at")},
                "group_id": v["group_id"], "item": "", "attempts": 0}
        started = any(i["attempts"] for i in v["items"])
        kind = ""
        if v["state"] == "done":
            kind = "review"
        elif v["state"] == "accepted":
            continue
        elif v["state"] == "overdue":
            kind = "overdue"
        elif t.deadline and t.deadline <= soon:
            kind = "soon"
        elif not started and v["state"] == "new" and t.created_at and t.created_at < old:
            kind = "idle"
        if kind:
            out.append({**base, "kind": kind, "started": started})
        if v["state"] != "done":
            for i in v["items"]:
                if not i["done"] and i["streak"] >= STUCK:
                    out.append({**base, "kind": "stuck", "started": True, "item": i["label"], "attempts": i["attempts"]})
    order = {"overdue": 0, "soon": 1, "stuck": 2, "idle": 3, "review": 4}
    out.sort(key=lambda s: (order[s["kind"]], s["task"]["deadline"] or "9999", s["student"]["name"].lower()))
    return out


@router.get("/attention")
def attention(group_id: int | None = None, db: Session = Depends(get_db),
              teacher: Pilot = Depends(require_teacher)) -> dict:
    """Первый экран учителя: кому сегодня нужна помощь и что ждёт решения."""
    ids = teacher_student_ids(db, teacher.id)
    if group_id is not None:
        get_owned_group(db, group_id, teacher)
        ids &= set(group_student_ids(db, group_id))
    tasks = [t for t in _tasks(db, teacher, ids - {teacher.id}) if group_id is None or t.group_id in (0, group_id)]
    signals = _signals(db, tasks, _practice_views(db, tasks, teacher.id))
    counts = {k: 0 for k in ("overdue", "soon", "stuck", "idle", "review")}
    for s in signals:
        counts[s["kind"]] += 1
    return {"signals": signals[:200], "counts": counts, "students": len(ids), "tasks": len(tasks)}


# ------------------------------------------------------- таблица группы
def _cell(v: dict) -> dict:
    return {"task_id": v["id"], **{k: v[k] for k in (
        "title", "state", "late", "pct", "deadline", "done_at", "received_at", "device", "done_items", "total_items", "kind", "result")},
        "attempts": sum(i["attempts"] for i in v["items"])}


@router.get("/groups/{group_id}/table")
def group_table(group_id: int, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    """Ученики × задания. Личные задания (не всей группе) — отдельным списком у ученика."""
    group = get_owned_group(db, group_id, teacher)
    ids = [s for s in group_student_ids(db, group.id) if s != teacher.id]
    tasks = [t for t in _tasks(db, teacher, ids) if t.group_id in (0, None, group.id)]
    views = _practice_views(db, tasks, teacher.id)
    columns: dict[str, dict] = {}
    cells: dict[int, dict] = defaultdict(dict)
    personal: dict[int, list] = defaultdict(list)
    for v in views:
        if not v["batch"]:
            personal[v["pilot_id"]].append(_cell(v))
            continue
        columns.setdefault(v["batch"], {"batch": v["batch"], "title": v["title"], "note": v["note"], "lang": v["lang"],
                                        "deadline": v["deadline"], "total_items": v["total_items"], "goal": v["goal"],
                                        "kind": v["kind"],
                                        "created_at": v["created_at"]})
        cells[v["pilot_id"]][v["batch"]] = _cell(v)
    people = _people(db, ids)
    rows = [{"id": i, "name": _name(people.get(i), i), "cells": cells[i], "personal": personal[i]} for i in ids]
    rows.sort(key=lambda r: r["name"].lower())
    return {"id": group.id, "name": group.name, "join_code": group.join_code or "",
            "columns": list(reversed(columns.values())), "students": rows}


@router.get("/batches/{batch}/report")
def batch_report(batch: str, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    """Одна работа группы: кто сколько сделал и как справились с каждым пунктом. Ушедшие из группы не видны."""
    rows = _batch(db, teacher, batch)
    mine = set(group_student_ids(db, rows[0].group_id)) & teacher_student_ids(db, teacher.id)
    tasks = [t for t in rows if t.pilot_id in mine]
    views = _practice_views(db, tasks, teacher.id)
    people = _people(db, mine)
    students, items = [], {}
    for v in views:
        cells = {}
        for i in v["items"]:
            tried, passed = i["attempts"] > 0, i.get("passed", i["done"])
            cells[i["key"]] = {"done": i["done"], "passed": passed, **{k: i[k] for k in (
                "good", "attempts", "misses", "last_score", "checked")}}
            row = items.setdefault(i["key"], {"key": i["key"], "type": i["type"], "label": i["label"],
                                              "detail": i.get("detail") or "", "tried": 0, "passed": 0, "misses": 0})
            row["tried"] += tried
            row["passed"] += passed
            row["misses"] += i["misses"]
        students.append({"id": v["pilot_id"], "name": _name(people.get(v["pilot_id"]), v["pilot_id"]), **_cell(v),
                         "items": cells})
    students.sort(key=lambda r: r["name"].lower())
    # Кто ещё не ответил ни на один пункт среза, среднюю оценку не портит: он не писал.
    wrote = [r["result"] for r in students if r["result"] is not None and r["attempts"]]
    first = rows[0]
    return {"batch": batch, "group_id": first.group_id, "title": first.title, "note": first.note, "lang": first.lang,
            "kind": first.kind or "homework", "goal": 1 if first.kind == "check" else first.goal,
            "deadline": first.deadline, "items": list(items.values()), "students": students,
            "average": round(sum(wrote) / len(wrote)) if wrote else None}


# ------------------------------------------------------- страница ученика
def _hard(tasks: list[PracticeTask], views: list[dict]) -> list[dict]:
    """Трудное: где больше всего неудач в заданиях этого учителя."""
    found: dict[tuple, dict] = {}
    for t, v in zip(tasks, views):
        for i in v["items"]:
            if not i["misses"]:
                continue
            row = found.setdefault((v["lang"], i["key"]), {
                "key": i["key"], "lang": v["lang"], "type": i["type"], "label": i["label"], "detail": i.get("detail") or "",
                "attempts": 0, "misses": 0, "done": False, "task_id": t.id})
            row["attempts"] += i["attempts"]
            row["misses"] += i["misses"]
            row["done"] = i["done"]
    return sorted(found.values(), key=lambda r: (-r["misses"], r["label"].lower()))[:30]


def _topics(db: Session, pid: int, task_ids: list[int]) -> list[dict]:
    """Темы уроков, где ошибок больше трети; считает сервер, по каждому упражнению."""
    if not task_ids:
        return []
    stat: dict[tuple, list[int]] = defaultdict(lambda: [0, 0])
    for lang, ref, ok in db.query(StudyEvent.lang, StudyEvent.ref, StudyEvent.ok).filter(
            StudyEvent.pilot_id == pid, StudyEvent.section == "grammar", StudyEvent.task_id.in_(task_ids)):
        row = stat[(lang, ref.rsplit(":", 1)[0])]
        row[0] += 1
        row[1] += 0 if ok else 1
    out = []
    for (lang, lesson_id), (n, bad) in stat.items():
        if bad * 3 < n:
            continue
        found = practice_check.lesson(lang, lesson_id)
        out.append({"lang": lang, "lesson_id": lesson_id, "title": found[0] if found else lesson_id,
                    "answers": n, "misses": bad})
    return sorted(out, key=lambda r: -r["misses"])[:15]


def _monday(day: str) -> str:
    d = date.fromisoformat(day)
    return (d - timedelta(days=d.weekday())).isoformat()


def _weeks(rows, first: date) -> list[dict]:
    out = {(first + timedelta(weeks=i)).isoformat(): dict(items=0, good=0, seconds=0, checked=0) for i in range(WEEKS)}
    for day, items, good, seconds, checked in rows:
        w = out.get(_monday(day)) if day else None
        if w:
            for k, n in zip(("items", "good", "seconds", "checked"), (items, good, seconds, checked)):
                w[k] += int(n or 0)
    return [{"week": k, **v} for k, v in out.items()]


@router.get("/students/{pilot_id}/report")
def student_report(pilot_id: int, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    student = _own_student(db, teacher, pilot_id)
    tasks = _tasks(db, teacher, [student.id])
    views = _practice_views(db, tasks, teacher.id)
    ids = [t.id for t in tasks]
    this = date.today() - timedelta(days=date.today().weekday())
    first = this - timedelta(weeks=WEEKS - 1)
    rows = []
    if ids:
        from sqlalchemy import case

        n = lambda cond: func.sum(case((cond, 1), else_=0))  # noqa: E731
        rows = (db.query(StudyEvent.day, func.count(), n(StudyEvent.ok.is_(True)), func.sum(StudyEvent.seconds),
                         n(StudyEvent.checked.is_(True)))
                .filter(StudyEvent.pilot_id == student.id, StudyEvent.task_id.in_(ids),
                        StudyEvent.day >= first.isoformat()).group_by(StudyEvent.day).all())
    members = (db.query(TeacherGroupMember, TeacherGroup).join(TeacherGroup, TeacherGroup.id == TeacherGroupMember.group_id)
               .filter(TeacherGroup.teacher_id == teacher.id, TeacherGroupMember.pilot_id == student.id).all())
    shares = any(m.share_activity for m, _g in members)
    outside = []
    if shares:
        total = defaultdict(lambda: [0, 0, 0])
        for d in db.query(StudyDay).filter(StudyDay.pilot_id == student.id, StudyDay.day >= first.isoformat()):
            row = total[(d.section, d.lang)]
            row[0] += d.items
            row[1] += d.good
            row[2] += d.seconds
        if ids:                                    # только то, что вне заданий этого учителя
            for section, lang, items, good, seconds in db.query(
                    StudyEvent.section, StudyEvent.lang, func.count(),
                    func.count().filter(StudyEvent.ok.is_(True)), func.sum(StudyEvent.seconds)).filter(
                    StudyEvent.pilot_id == student.id, StudyEvent.task_id.in_(ids),
                    StudyEvent.day >= first.isoformat()).group_by(StudyEvent.section, StudyEvent.lang):
                row = total[(section, lang)]
                row[0] -= items
                row[1] -= good
                row[2] -= int(seconds or 0)
        outside = [{"section": s, "lang": lang, "items": r[0], "good": r[1], "seconds": max(0, r[2])}
                   for (s, lang), r in sorted(total.items(), key=lambda x: -x[1][2]) if r[0] > 0]
    weeks = _weeks(rows, first)
    return {
        "student": {"id": student.id, "name": _name(student), "groups": [g.name for _m, g in members]},
        "tasks": [{**_cell(v), "review_note": v["review_note"], "group": v["group"], "lang": v["lang"],
                   "created_at": v["created_at"]} for v in reversed(views)],
        "weeks": weeks,
        "hard": _hard(tasks, views),
        "topics": _topics(db, student.id, ids),
        "totals": {k: sum(w[k] for w in weeks) for k in ("items", "good", "seconds", "checked")},
        "shares_activity": shares,
        "outside": outside,
    }


@router.get("/tasks/{task_id}")
def task_detail(task_id: int, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    """Задание ученика по пунктам и история: выдано, начато, сдано, возвращено, принято."""
    task = db.get(PracticeTask, task_id)
    if task is None or task.creator_id != teacher.id or task.pilot_id not in teacher_student_ids(db, teacher.id):
        raise HTTPException(404, "task not found")
    view = _practice_view(db, task, teacher.id)
    view["student"] = {"id": task.pilot_id, "name": _name(db.get(Pilot, task.pilot_id), task.pilot_id)}
    view["events"] = [
        {"kind": e.kind.split("#")[0], "detail": e.detail if e.kind.startswith(("returned", "accepted")) else "",
         "at": (e.done_at or e.created_at).isoformat(timespec="seconds") + "Z",
         "received_at": e.created_at.isoformat(timespec="seconds") + "Z"}
        for e in db.query(PracticeTaskEvent).filter_by(task_id=task.id).order_by(PracticeTaskEvent.id)]
    return view


class ExtraIn(BaseModel):
    keys: list[str] = Field(min_length=1, max_length=30)
    title: str = Field(min_length=1, max_length=120)
    note: str = Field(default="", max_length=400)
    goal: int = Field(default=2, ge=1, le=20)
    deadline: str = Field(default="", max_length=10)


@router.post("/students/{pilot_id}/extra")
def extra_task(pilot_id: int, body: ExtraIn, db: Session = Depends(get_db),
               teacher: Pilot = Depends(require_teacher)) -> dict:
    """Дополнительное задание по ошибкам: выбранные трудные пункты, на каждый язык — своё."""
    student = _own_student(db, teacher, pilot_id)
    tasks = _tasks(db, teacher, [student.id])
    wanted, by_lang = set(body.keys), defaultdict(dict)
    for t in tasks:
        for i in _practice_items(db, t):
            if i["key"] in wanted:
                by_lang[t.lang or "en"][i["key"]] = i
    if not by_lang:
        raise HTTPException(400, {"code": "no_items"})
    made = []
    for lang, items in by_lang.items():
        allowed = set(PracticeItemIn.model_fields)
        spec = PracticeTaskIn(title=body.title, note=body.note, goal=body.goal, deadline=body.deadline, lang=lang,
                              items=[PracticeItemIn(**{k: v for k, v in i.items() if k in allowed and v is not None})
                                     for i in items.values()])
        ids, rows, _ = _practice_task_in(db, spec, teacher)
        made.append(_copy(db, student.id, creator_id=teacher.id, title=spec.title.strip(), note=spec.note.strip(),
                          goal=spec.goal, deadline=spec.deadline, word_ids=json.dumps(ids), lang=lang,
                          items=json.dumps(rows, ensure_ascii=False)).id)
    return {"tasks": made}


# ------------------------------------------------- выбор материала
def _localized(request: Request, data: dict, lang: str) -> dict:
    localize.localize(data, lang, localize.requested_lang(request.headers, request.cookies))
    return data


@router.get("/pick")
def pick_items(request: Request, lang: str = "en", kind: str = "word", q: str = "", level: str = "", offset: int = 0,
               db: Session = Depends(get_db), _t: Pilot = Depends(require_teacher)) -> dict:
    if lang not in practice_check.LANGS or kind not in ("word", "grammar", "verb") or len(q) > 64 or len(level) > 2:
        raise HTTPException(400, "bad query")
    return _localized(request, practice_check.pick(db, lang, kind, q, level.upper(), max(0, offset)), lang)


class WordsIn(BaseModel):
    lang: str = "en"
    words: list[str] = Field(max_length=100)


@router.post("/pick")
def pick_words(request: Request, body: WordsIn, db: Session = Depends(get_db),
               _t: Pilot = Depends(require_teacher)) -> dict:
    """Свой список слов — найти их в словаре."""
    if body.lang not in practice_check.LANGS:
        raise HTTPException(400, "bad language")
    return _localized(request, practice_check.find_words(db, body.lang, [w[:64] for w in body.words]), body.lang)


# ------------------------------------------------------------- письма
MAIL = {
    "ru": dict(daily="Star Typing: группы за день", weekly="Star Typing: группы за неделю", hello="Здравствуйте, {name}!",
               done="Сдано за это время: {n}", review="Ждут вашей проверки", overdue="Просрочено", soon="Срок сегодня или завтра",
               stuck="Застряли", idle="Не начато", more="и ещё {n}", calm="Никому не нужна помощь: всё идёт по плану.",
               end="Подробности — в приложении, раздел «Учитель». Там же эти письма можно выключить."),
    "uk": dict(daily="Star Typing: групи за день", weekly="Star Typing: групи за тиждень", hello="Вітаємо, {name}!",
               done="Здано за цей час: {n}", review="Чекають вашої перевірки", overdue="Прострочено", soon="Термін сьогодні або завтра",
               stuck="Застрягли", idle="Не розпочато", more="і ще {n}", calm="Нікому не потрібна допомога: усе йде за планом.",
               end="Подробиці — у застосунку, розділ «Учитель». Там само ці листи можна вимкнути."),
    "en": dict(daily="Star Typing: your groups today", weekly="Star Typing: your groups this week", hello="Hello {name},",
               done="Handed in since the last report: {n}", review="Waiting for your review", overdue="Overdue", soon="Due today or tomorrow",
               stuck="Stuck", idle="Not started", more="and {n} more", calm="Nobody needs help: everything is on track.",
               end="See the app for details, section “Teacher”. You can turn these e-mails off there."),
    "de": dict(daily="Star Typing: Ihre Gruppen heute", weekly="Star Typing: Ihre Gruppen diese Woche", hello="Hallo {name},",
               done="Seit dem letzten Bericht abgegeben: {n}", review="Warten auf Ihre Prüfung", overdue="Überfällig", soon="Frist heute oder morgen",
               stuck="Kommen nicht weiter", idle="Nicht begonnen", more="und {n} weitere", calm="Niemand braucht Hilfe: Alles läuft nach Plan.",
               end="Einzelheiten in der App, Bereich „Lehrer“. Dort lassen sich diese E-Mails auch abschalten."),
    "es": dict(daily="Star Typing: tus grupos hoy", weekly="Star Typing: tus grupos esta semana", hello="Hola, {name}:",
               done="Entregado desde el último informe: {n}", review="Esperan tu revisión", overdue="Fuera de plazo", soon="Plazo: hoy o mañana",
               stuck="Atascados", idle="Sin empezar", more="y {n} más", calm="Nadie necesita ayuda: todo va según lo previsto.",
               end="Los detalles están en la aplicación, sección «Profesor». Allí también puedes desactivar estos correos."),
    "fr": dict(daily="Star Typing : vos groupes aujourd'hui", weekly="Star Typing : vos groupes cette semaine", hello="Bonjour {name},",
               done="Rendus depuis le dernier rapport : {n}", review="En attente de votre correction", overdue="En retard", soon="À rendre aujourd'hui ou demain",
               stuck="Bloqués", idle="Pas commencé", more="et {n} de plus", calm="Personne n'a besoin d'aide : tout se passe comme prévu.",
               end="Les détails sont dans l'application, rubrique « Professeur ». Vous pouvez aussi y désactiver ces e-mails."),
    "it": dict(daily="Star Typing: i tuoi gruppi oggi", weekly="Star Typing: i tuoi gruppi questa settimana", hello="Ciao {name},",
               done="Consegnati dall'ultimo resoconto: {n}", review="In attesa della tua correzione", overdue="In ritardo", soon="Scadenza oggi o domani",
               stuck="Bloccati", idle="Non iniziati", more="e altri {n}", calm="Nessuno ha bisogno di aiuto: tutto procede come previsto.",
               end="I dettagli sono nell'app, sezione «Insegnante». Lì puoi anche disattivare queste e-mail."),
}
PER_KIND = 10
MORNING = 7


def digest_text(db: Session, teacher: Pilot, mode: str, lang: str) -> tuple[str, str] | None:
    """Тема и текст; None — учеников или заданий нет, писать не о чем."""
    tx = MAIL.get(lang) or MAIL["en"]
    ids = teacher_student_ids(db, teacher.id) - {teacher.id}
    tasks = _tasks(db, teacher, ids)
    if not tasks:
        return None
    signals = _signals(db, tasks, _practice_views(db, tasks, teacher.id))
    since = datetime.utcnow() - timedelta(days=7 if mode == "weekly" else 1)
    done = db.query(PracticeTaskEvent).filter(
        PracticeTaskEvent.task_id.in_([t.id for t in tasks]), PracticeTaskEvent.kind.like("completed%"),
        PracticeTaskEvent.created_at >= since).count()
    lines = [tx["hello"].format(name=_name(teacher)), "", tx["done"].format(n=done)]
    for kind in ("review", "overdue", "soon", "stuck", "idle"):
        rows = [s for s in signals if s["kind"] == kind]
        if not rows:
            continue
        lines += ["", f"{tx[kind]} — {len(rows)}"]
        for s in rows[:PER_KIND]:
            tail = f" ({s['item']})" if s["item"] else f" ({s['task']['deadline']})" if kind in ("overdue", "soon") else ""
            lines.append(f"  • {s['student']['name']}: {s['task']['title']}{tail}")
        if len(rows) > PER_KIND:
            lines.append("  " + tx["more"].format(n=len(rows) - PER_KIND))
    if not signals:
        lines += ["", tx["calm"]]
    return tx["weekly" if mode == "weekly" else "daily"], "\n".join([*lines, "", tx["end"]])


def _mailbox(db: Session, teacher: Pilot):
    from app.accounts import account_of

    acc = account_of(db, teacher)
    return acc if acc is not None and acc.email and acc.email_verified else None


def send_due(now: datetime | None = None) -> int:
    """Отправить письма, которым пора. Письмо одно, даже если серверов несколько."""
    from app import db as _db

    now = now or datetime.now()
    today = now.date().isoformat()
    if now.hour < MORNING or not mailer.enabled():
        return 0
    sent = 0
    with _db.SessionLocal() as db:
        rows = db.query(TeacherDigest).filter(TeacherDigest.mode != "off", TeacherDigest.last_day < today).all()
        for pid, mode, lang in [(r.pilot_id, r.mode, r.lang) for r in rows]:
            if mode == "weekly" and now.weekday() != 0:
                continue
            got = db.execute(update(TeacherDigest).where(
                TeacherDigest.pilot_id == pid, TeacherDigest.last_day < today).values(last_day=today))
            db.commit()
            teacher = db.get(Pilot, pid)
            if not got.rowcount or teacher is None or not (teacher.is_teacher or teacher.is_developer):
                continue
            acc, letter = _mailbox(db, teacher), digest_text(db, teacher, mode, lang)
            if acc and letter and mailer.send(acc.email, *letter):
                sent += 1
    return sent


def start_digests() -> None:
    def run() -> None:
        while True:
            time.sleep(600)
            try:
                send_due()
            except Exception as exc:  # noqa: BLE001 — письма не должны ронять сервер; попробуем в следующий раз
                log.error("digest: %s", type(exc).__name__)

    threading.Thread(target=run, name="teacher-digests", daemon=True).start()


class DigestIn(BaseModel):
    mode: str = Field(pattern="^(off|daily|weekly)$")
    lang: str = Field(default="ru", pattern="^(ru|uk|en|de|es|fr|it)$")


def _digest_view(db: Session, teacher: Pilot) -> dict:
    row = db.get(TeacherDigest, teacher.id)
    return {"mode": row.mode if row else "off", "mail": mailer.enabled(), "email": _mailbox(db, teacher) is not None}


@router.get("/digest")
def get_digest(db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    """`mail` — сервер умеет слать письма, `email` — у учителя есть подтверждённая почта."""
    return _digest_view(db, teacher)


@router.put("/digest")
def set_digest(body: DigestIn, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    row = db.get(TeacherDigest, teacher.id)
    if row is None:
        row = TeacherDigest(pilot_id=teacher.id, last_day="")
        db.add(row)
    if row.mode in (None, "off") and body.mode != "off":
        row.last_day = date.today().isoformat()     # первое письмо — завтра утром, а не сразу
    row.mode, row.lang = body.mode, body.lang
    db.commit()
    return _digest_view(db, teacher)


@router.get("/digest/preview")
def preview_digest(mode: str = "daily", lang: str = "ru", db: Session = Depends(get_db),
                   teacher: Pilot = Depends(require_teacher)) -> dict:
    letter = digest_text(db, teacher, "weekly" if mode == "weekly" else "daily", lang)
    return {"subject": letter[0], "text": letter[1]} if letter else {"subject": "", "text": ""}
