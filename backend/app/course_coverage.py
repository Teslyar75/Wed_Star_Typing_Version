"""Отчёт покрытия курса уровня: назначено преподавателем / проработано учеником.

Контент не копируется: слова и уроки читаются из пакетов и плагинов сервера,
назначения — из существующих заданий, отметки — из course_item_progress.
Отдельной базы для преподавателя нет.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app import course_progress as course
from app import english_packs as packs
from app import grammar_data as gdata
from app.api_english import PracticeRep, PracticeTask, PracticeTaskEvent, VocabWord, _practice_items
from app.pilots import Pilot
from app.teacher_access import group_student_ids, teacher_student_ids


def _word_rows(db: Session, language: str, system: str, ref: str) -> list[dict[str, Any]]:
    """Слова уровня: id английского словаря или slug языкового плагина."""
    lang = (language or "en").lower()
    keys: list[tuple[str, str]] = []
    if lang == "en":
        if system == "frequency":
            from app.english_vocab import SET_LIMIT

            limit = int(SET_LIMIT.get(ref, 0) or 0)
            if limit:
                q = db.query(VocabWord.id, VocabWord.word).order_by(VocabWord.rank)
                if ref == "dev-interview":
                    q = q.filter(VocabWord.slug.like("dev:%"))
                else:
                    q = q.filter(VocabWord.rank <= limit)
                keys = [(course.word_key(wid), str(word)) for wid, word in q.limit(5000).all()]
        else:
            slugs = packs.cefr_slugs(ref)
            by_slug = {
                str(row.slug or "").lower(): row.id
                for row in db.query(VocabWord).filter(VocabWord.slug.in_(list(slugs))).all()
            }
            keys = [(course.word_key(by_slug.get(slug.lower(), slug)), slug) for slug in slugs]
    else:
        from app.api_language_learning import _vocab

        source = _vocab(lang)
        slugs = (
            source.get_slugs_by_freq_band(ref)
            if system == "frequency"
            else source.get_slugs_by_cefr(ref.upper())
        )
        keys = [(course.word_key(slug), slug) for slug in slugs]
    return [{"kind": "word", "key": key, "label": label} for key, label in keys]


def _lesson_rows(language: str, system: str, ref: str) -> list[dict[str, Any]]:
    """Уроки грамматики уровня и их упражнения."""
    lang = (language or "en").lower()
    summaries: list[dict[str, Any]] = []
    if lang == "en":
        for row in gdata.all_index():
            level = str(row.get("level") or "")
            if system != "frequency" and ref and level.upper() != ref.upper():
                continue
            lid = str(row["id"])
            summaries.append(
                {
                    "id": lid,
                    "title": str(row.get("title") or lid),
                    # В файлах Мёрфи у упражнений нет id, API выдаёт e1, e2, …
                    "exercise_ids": [f"e{i}" for i in range(1, int(row.get("exercise_count") or 0) + 1)],
                }
            )
    else:
        from app.api_language_learning import _grammar_engine

        engine = _grammar_engine(lang)
        # Частотные наборы не задают уровень грамматике: уроки берём все.
        level = ref.upper() if system == "cefr" and ref else None
        lessons = engine.lessons(level) if hasattr(engine, "lessons") else []
        for lesson in lessons:
            lid = str(lesson.get("id") or "")
            if not lid:
                continue
            summaries.append(
                {
                    "id": lid,
                    "title": str(lesson.get("title") or lid),
                    "exercise_ids": [
                        str(d.get("id")) for d in lesson.get("drills") or [] if d.get("id")
                    ],
                }
            )
    items: list[dict[str, Any]] = []
    for row in summaries:
        lid = row["id"]
        items.append(
            {"kind": "lesson", "key": course.lesson_key(lid), "label": row["title"], "lesson_id": lid}
        )
        for i, drill_id in enumerate(row["exercise_ids"], 1):
            items.append(
                {
                    "kind": "exercise",
                    "key": course.exercise_key(lid, drill_id),
                    "label": f"{row['title']} · {i}",
                    "lesson_id": lid,
                }
            )
    return items


def _verb_rows(language: str, system: str, ref: str) -> list[dict[str, Any]]:
    if (language or "en").lower() != "en" or system != "cefr":
        return []
    return [
        {
            "kind": "verb",
            "key": course.verb_key(str(row.get("lemma") or "")),
            "label": str(row.get("lemma") or ""),
        }
        for row in packs.all_verbs()
        if str(row.get("cefr") or "").upper() == ref.upper()
    ]


def _canonical(item: dict[str, Any]) -> str | None:
    typ = str(item.get("type") or "word")
    src = str(item.get("source_id") or item.get("label") or "")
    if typ in {"word", "sentence", "cefr", "warehouse"}:
        slug = item.get("source_id") if typ == "word" else ""       # другие языки: у слова нет номера
        return course.word_key(item.get("word_id") or slug or item.get("label") or "")
    if typ == "verb":
        return course.verb_key(src)
    if typ == "grammar":
        return course.lesson_key(src)
    return None


def _assigned_and_worked(
    db: Session, teacher: Pilot, student_id: int, language: str
) -> tuple[set[str], set[str], list[dict[str, Any]]]:
    tasks = [t for t in db.query(PracticeTask).filter_by(creator_id=teacher.id, pilot_id=student_id)
             if (t.lang or "en") == language]
    assigned: set[str] = set()
    worked: set[str] = set(course.worked_keys(db, student_id, language))
    for task in tasks:
        for item in _practice_items(db, task):
            key = _canonical(item)
            if key:
                assigned.add(key)
    # Старые отметки из practice_reps, чтобы покрытие не теряло прошлые задания.
    by_task = {t.id: t for t in tasks}
    for rep in db.query(PracticeRep).filter(PracticeRep.pilot_id == student_id).all():
        task = by_task.get(rep.task_id)
        if task is None or int(rep.good or 0) < max(1, int(task.goal or 1)):
            continue
        item = next((i for i in _practice_items(db, task) if i["key"] == rep.item_key), None)
        if item:
            key = _canonical(item)
            if key:
                worked.add(key)
    events: list[dict[str, Any]] = []
    if tasks:
        ids = [t.id for t in tasks]
        events = [
            {
                "task_id": e.task_id,
                "kind": e.kind,
                "detail": e.detail,
                "created_at": e.created_at.isoformat() if e.created_at else "",
            }
            for e in db.query(PracticeTaskEvent)
            .filter(PracticeTaskEvent.task_id.in_(ids))
            .order_by(PracticeTaskEvent.created_at.desc(), PracticeTaskEvent.id.desc())
            .limit(50)
            .all()
        ]
    return assigned, worked, events


def coverage_report(
    db: Session,
    teacher: Pilot,
    *,
    system: str = "cefr",
    ref: str = "",
    language: str = "en",
    group_id: int | None = None,
    student_id: int | None = None,
) -> dict[str, Any]:
    system = "frequency" if system == "frequency" else "cefr"
    allowed = teacher_student_ids(db, teacher.id)
    if group_id is not None:
        from app.teacher_access import get_owned_group

        get_owned_group(db, group_id, teacher)
        allowed &= set(group_student_ids(db, group_id))
    if student_id is None:
        if not allowed:
            return {"error": "нет учеников для отчёта"}
        student_id = min(allowed)
    if int(student_id) not in allowed:
        raise HTTPException(403, "student is not in your groups")
    student = db.get(Pilot, int(student_id))
    if student is None:
        raise HTTPException(404, "student not found")

    lang = (language or "en").lower()
    content = _word_rows(db, lang, system, ref)
    content += _lesson_rows(lang, system, ref)
    content += _verb_rows(lang, system, ref)
    assigned, worked, events = _assigned_and_worked(db, teacher, int(student_id), lang)

    rows = []
    for item in content:
        parent = item.get("lesson_id")
        is_assigned = item["key"] in assigned or (bool(parent) and course.lesson_key(parent) in assigned)
        is_worked = item["key"] in worked or (bool(parent) and course.lesson_key(parent) in worked)
        rows.append({**item, "assigned": is_assigned, "worked": is_worked})

    by_kind: dict[str, dict[str, Any]] = {}
    for kind in ("word", "verb", "lesson", "exercise"):
        part = [r for r in rows if r["kind"] == kind]
        total = len(part)
        a = sum(1 for r in part if r["assigned"])
        w = sum(1 for r in part if r["worked"])
        by_kind[kind] = {
            "total": total,
            "assigned": a,
            "worked": w,
            "assign_pct": int(100 * a / total) if total else 0,
            "work_pct": int(100 * w / total) if total else 0,
        }
    return {
        "system": system,
        "ref": ref,
        "language": lang,
        "student": {"id": student.id, "callsign": student.callsign},
        "by_kind": by_kind,
        "missing_assigned": [r["label"] for r in rows if not r["assigned"]][:100],
        "missing_worked": [r["label"] for r in rows if not r["worked"]][:100],
        "events": events,
    }
