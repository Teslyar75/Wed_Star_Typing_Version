"""Teacher service: groups, students, assigned tasks, progress overview."""

from __future__ import annotations

import secrets

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import limits
from app.accounts import CODE_CHARS, CODE_LEN, clean_code
from app.api_english import PracticeTask, _practice_views
from app.auth_deps import client_ip, get_current_pilot
from app.config import settings
from app.db import get_db
from app.pilots import Pilot
from app.teacher_access import (
    TeacherGroup,
    TeacherGroupMember,
    get_owned_group,
    group_student_ids,
    require_developer,
    require_teacher,
    teacher_group_ids_for_students,
    teacher_student_ids,
)

from app.teacher_cabinet import give_current

router = APIRouter(prefix="/api/teacher", tags=["teacher"])


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class MemberIn(BaseModel):
    pilot_id: int


class TeacherFlagIn(BaseModel):
    is_teacher: bool


def _student_row(p: Pilot) -> dict:
    return {
        "id": p.id,
        "callsign": p.callsign,
        "display_name": p.display_name or p.callsign,
        "xp": int(p.xp or 0),
    }


def _group_task_count(db: Session, teacher_id: int, gid: int) -> int:
    sids = group_student_ids(db, gid)
    if not sids:
        return 0
    return (
        db.query(PracticeTask)
        .filter(
            PracticeTask.creator_id == teacher_id,
            PracticeTask.pilot_id.in_(sids),
        )
        .count()
    )


def _group_card(db: Session, group: TeacherGroup) -> dict:
    student_count = (
        db.query(TeacherGroupMember)
        .filter(TeacherGroupMember.group_id == group.id)
        .count()
    )
    return {
        "id": group.id,
        "name": group.name,
        "join_code": group.join_code or "",
        "student_count": student_count,
        "task_count": _group_task_count(db, group.teacher_id, group.id),
    }


def _students_for_ids(db: Session, ids: list[int]) -> list[dict]:
    if not ids:
        return []
    rows = db.query(Pilot).filter(Pilot.id.in_(ids)).all()
    by_id = {p.id: p for p in rows}
    out = []
    for pid in ids:
        p = by_id.get(pid)
        if p is not None:
            out.append(_student_row(p))
    return out


@router.patch("/pilots/{pilot_id}")
def set_teacher_flag(
    pilot_id: int,
    body: TeacherFlagIn,
    db: Session = Depends(get_db),
    _dev: Pilot = Depends(require_developer),
) -> dict:
    pilot = db.get(Pilot, pilot_id)
    if pilot is None:
        raise HTTPException(404, "pilot not found")
    pilot.is_teacher = bool(body.is_teacher)
    db.commit()
    db.refresh(pilot)
    return {
        "id": pilot.id,
        "callsign": pilot.callsign,
        "is_teacher": bool(pilot.is_teacher) or pilot.is_developer,
    }


@router.get("/groups")
def list_groups(
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    groups = (
        db.query(TeacherGroup)
        .filter(TeacherGroup.teacher_id == teacher.id)
        .order_by(TeacherGroup.created_at.asc(), TeacherGroup.id.asc())
        .all()
    )
    return {"groups": [_group_card(db, g) for g in groups]}


@router.post("/groups")
def create_group(
    body: GroupIn,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "name required")
    group = TeacherGroup(teacher_id=teacher.id, name=name[:128])
    db.add(group)
    db.commit()
    db.refresh(group)
    return _group_card(db, group)


@router.patch("/groups/{group_id}")
def rename_group(
    group_id: int,
    body: GroupIn,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    group = get_owned_group(db, group_id, teacher)
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "name required")
    group.name = name[:128]
    db.commit()
    db.refresh(group)
    return _group_card(db, group)


@router.delete("/groups/{group_id}")
def delete_group(
    group_id: int,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    group = get_owned_group(db, group_id, teacher)
    db.query(TeacherGroupMember).filter(
        TeacherGroupMember.group_id == group.id
    ).delete()
    db.delete(group)
    db.commit()
    return {"ok": True}


@router.get("/students")
def list_students(
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    sids = sorted(teacher_student_ids(db, teacher.id))
    return {"students": _students_for_ids(db, sids)}


@router.get("/groups/{group_id}/students")
def list_group_students(
    group_id: int,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    get_owned_group(db, group_id, teacher)
    sids = group_student_ids(db, group_id)
    return {"students": _students_for_ids(db, sids)}


@router.post("/groups/{group_id}/members")
def add_group_member(
    group_id: int,
    body: MemberIn,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    group = get_owned_group(db, group_id, teacher)
    if settings.is_public():
        # В интернете ученик вступает сам, по коду: без его согласия добавить нельзя.
        raise HTTPException(403, {"code": "use_join_code"})
    student = db.get(Pilot, body.pilot_id)
    if student is None:
        raise HTTPException(404, "pilot not found")
    exists = (
        db.query(TeacherGroupMember)
        .filter(
            TeacherGroupMember.group_id == group.id,
            TeacherGroupMember.pilot_id == student.id,
        )
        .first()
    )
    if exists is None:
        db.add(TeacherGroupMember(group_id=group.id, pilot_id=student.id))
        db.commit()
        give_current(db, group, student.id)
    sids = group_student_ids(db, group.id)
    return {"ok": True, "students": _students_for_ids(db, sids)}


@router.delete("/groups/{group_id}/members/{pilot_id}")
def remove_group_member(
    group_id: int,
    pilot_id: int,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    group = get_owned_group(db, group_id, teacher)
    db.query(TeacherGroupMember).filter(
        TeacherGroupMember.group_id == group.id,
        TeacherGroupMember.pilot_id == pilot_id,
    ).delete()
    db.commit()
    return {"ok": True}


# ------------------------------------------------- вступление по коду, выход
def _join_view(db: Session, group: TeacherGroup) -> dict:
    teacher = db.get(Pilot, group.teacher_id)
    return {"id": group.id, "name": group.name,
            "teacher": (teacher.display_name or teacher.callsign) if teacher else ""}


@router.post("/groups/{group_id}/code")
def new_join_code(group_id: int, db: Session = Depends(get_db), teacher: Pilot = Depends(require_teacher)) -> dict:
    """Новый код группы; прежний перестаёт действовать."""
    group = get_owned_group(db, group_id, teacher)
    code = ""
    while not code or db.query(TeacherGroup).filter(TeacherGroup.join_code == code).first():
        code = "".join(secrets.choice(CODE_CHARS) for _ in range(CODE_LEN))
    group.join_code = code
    db.commit()
    return {"join_code": code}


@router.get("/mine")
def my_groups(db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Группы, где пилот — ученик."""
    rows = (db.query(TeacherGroup, TeacherGroupMember)
            .join(TeacherGroupMember, TeacherGroupMember.group_id == TeacherGroup.id)
            .filter(TeacherGroupMember.pilot_id == pilot.id).order_by(TeacherGroup.id).all())
    return {"groups": [{**_join_view(db, g), "share_activity": bool(m.share_activity)} for g, m in rows]}


class ShareIn(BaseModel):
    on: bool


@router.post("/groups/{group_id}/share")
def share_activity(group_id: int, body: ShareIn, db: Session = Depends(get_db),
                   pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Ученик открывает или закрывает учителю свои занятия вне заданий."""
    row = db.query(TeacherGroupMember).filter_by(group_id=group_id, pilot_id=pilot.id).first()
    if row is None:
        raise HTTPException(404, "group not found")
    row.share_activity = body.on
    db.commit()
    return {"share_activity": body.on}


class JoinIn(BaseModel):
    code: str = Field(min_length=4, max_length=32)
    agree: bool = False


@router.post("/join")
def join_group(body: JoinIn, request: Request, db: Session = Depends(get_db),
               pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Без `agree` — только показать, чья это группа; с ним — вступить."""
    limits.hit(f"join:{pilot.id}", 20, 900)
    limits.hit(f"join-ip:{client_ip(request)}", 60, 900)
    code = clean_code(body.code)
    group = db.query(TeacherGroup).filter(TeacherGroup.join_code == code).first() if code else None
    if group is None:
        raise HTTPException(404, {"code": "bad_code"})
    if group.teacher_id == pilot.id:
        raise HTTPException(400, {"code": "own_group"})
    if pilot.is_guest:
        raise HTTPException(403, {"code": "guest"})
    joined = db.query(TeacherGroupMember).filter_by(group_id=group.id, pilot_id=pilot.id).first() is not None
    if body.agree and not joined:
        db.add(TeacherGroupMember(group_id=group.id, pilot_id=pilot.id))
        db.commit()
        give_current(db, group, pilot.id)
        joined = True
    return {**_join_view(db, group), "joined": joined}


@router.post("/groups/{group_id}/leave")
def leave_group(group_id: int, db: Session = Depends(get_db), pilot: Pilot = Depends(get_current_pilot)) -> dict:
    """Выйти. Задания остаются у ученика, учитель их больше не видит."""
    db.query(TeacherGroupMember).filter_by(group_id=group_id, pilot_id=pilot.id).delete()
    db.commit()
    return {"ok": True}


def _teacher_tasks(db: Session, teacher: Pilot, group_id: int | None) -> list[dict]:
    sids = teacher_student_ids(db, teacher.id)
    if group_id is not None:
        group = get_owned_group(db, group_id, teacher)
        group_sids = set(group_student_ids(db, group.id))
        sids = sids & group_sids
    if not sids:
        return []
    sid_list = sorted(sids)
    rows = (
        db.query(PracticeTask)
        .filter(
            PracticeTask.creator_id == teacher.id,
            PracticeTask.pilot_id.in_(sid_list),
        )
        .order_by(PracticeTask.created_at.desc(), PracticeTask.id.desc())
        .all()
    )
    if not rows:
        return []
    student_ids = sorted({t.pilot_id for t in rows})
    students = {
        p.id: _student_row(p)
        for p in db.query(Pilot).filter(Pilot.id.in_(student_ids)).all()
    }
    group_map = teacher_group_ids_for_students(db, teacher.id, student_ids)
    out = []
    for task, view in zip(rows, _practice_views(db, rows, teacher.id)):
        view["student"] = students.get(task.pilot_id, {
            "id": task.pilot_id,
            "callsign": f"#{task.pilot_id}",
            "display_name": f"#{task.pilot_id}",
            "xp": 0,
        })
        view["group_ids"] = group_map.get(task.pilot_id, [])
        out.append(view)
    return out


@router.get("/tasks")
def teacher_tasks(
    group_id: int | None = None,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    return {"tasks": _teacher_tasks(db, teacher, group_id)}


@router.get("/coverage")
def teacher_coverage(
    system: str = "cefr",
    ref: str = "",
    language: str = "en",
    group_id: int | None = None,
    student_id: int | None = None,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    """Покрытие курса уровня: назначено учителем и проработано учеником."""
    from app.course_coverage import coverage_report

    return coverage_report(
        db,
        teacher,
        system=system,
        ref=ref,
        language=language,
        group_id=group_id,
        student_id=student_id,
    )


@router.get("/overview")
def teacher_overview(
    group_id: int | None = None,
    db: Session = Depends(get_db),
    teacher: Pilot = Depends(require_teacher),
) -> dict:
    tasks = _teacher_tasks(db, teacher, group_id)
    if group_id is not None:
        get_owned_group(db, group_id, teacher)  # ensure ownership (already checked)
        sids = group_student_ids(db, group_id)
    else:
        sids = sorted(teacher_student_ids(db, teacher.id))
    students = _students_for_ids(db, sids)

    by_student: dict[int, dict] = {}
    for s in students:
        by_student[s["id"]] = {
            "id": s["id"],
            "callsign": s["callsign"],
            "display_name": s["display_name"],
            "tasks": 0,
            "complete": 0,
            "pct": 0,
            "attempts": 0,
            "good_total": 0,
            "need_total": 0,
            "_done_items": 0,
            "_total_items": 0,
        }

    total_attempts = 0
    total_good = 0
    total_need = 0
    total_complete = 0
    total_done_items = 0
    total_items = 0
    for t in tasks:
        sid = int(t.get("pilot_id") or 0)
        row = by_student.get(sid)
        if row is None:
            st = t.get("student") or {}
            row = {
                "id": sid,
                "callsign": st.get("callsign", f"#{sid}"),
                "display_name": st.get("display_name", f"#{sid}"),
                "tasks": 0,
                "complete": 0,
                "pct": 0,
                "attempts": 0,
                "good_total": 0,
                "need_total": 0,
                "_done_items": 0,
                "_total_items": 0,
            }
            by_student[sid] = row
        attempts = sum(int(i.get("attempts") or 0) for i in t.get("items", []))
        good_total = int(t.get("good_total") or 0)
        need_total = int(t.get("need_total") or 0)
        done_items = int(t.get("done_items") or 0)
        task_items = int(t.get("total_items") or 0)
        row["tasks"] += 1
        row["complete"] += 1 if t.get("complete") else 0
        row["attempts"] += attempts
        row["good_total"] += good_total
        row["need_total"] += need_total
        row["_done_items"] += done_items
        row["_total_items"] += task_items
        total_attempts += attempts
        total_good += good_total
        total_need += need_total
        total_complete += 1 if t.get("complete") else 0
        total_done_items += done_items
        total_items += task_items

    for row in by_student.values():
        di = int(row.pop("_done_items", 0))
        ti = int(row.pop("_total_items", 0))
        row["pct"] = int(100 * di / ti) if ti else 0

    avg_pct = int(100 * total_done_items / total_items) if total_items else 0
    out_students = list(by_student.values())
    out_students.sort(key=lambda r: (r["display_name"].lower(), r["id"]))
    return {
        "students": len(out_students),
        "tasks": len(tasks),
        "complete": total_complete,
        "avg_pct": avg_pct,
        "attempts": total_attempts,
        "good_total": total_good,
        "need_total": total_need,
        "by_student": out_students,
    }
