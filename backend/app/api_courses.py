"""Курсы отсека «Отдых»: SQL, MongoDB, Python, Go, Data Science, ML, PyTorch, нейросети.

Содержание и проверка — копия десктопного ``stamina/lounge/courses`` (tools/sync_lounge.py).
SQL, mongosh и Go исполняют учебные стенды на сервере: SQLite в памяти и собственные
интерпретаторы с лимитами. **Python сервер не исполняет никогда** — его запускает Pyodide
в браузере ученика, а сервер отдаёт задание и записывает результат. Так же с HTML, CSS и JavaScript:
их выполняет изолированная рамка на странице курса.
"""
from __future__ import annotations

import io
import json
import threading
import zipfile
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import limits
from app.api_lounge import LoungeScore
from app.auth_deps import client_ip, get_optional_pilot
from app.db import Base, get_db
from app.lounge_courses import checker, loader, progress, project
from app.pilots import Pilot

router = APIRouter(prefix="/api/lounge/courses", tags=["lounge-courses"])

#: Одновременно считающихся программ: стенды занимают процессор, остальным страницам он тоже нужен.
_SLOTS = threading.BoundedSemaphore(3)
MAX_DRAFT = 20_000
#: Код на этих языках исполняет браузер ученика.
CLIENT = ("python", *loader.WEB)


class LoungeCourseProgress(Base):
    __tablename__ = "lounge_course_progress"
    __table_args__ = (UniqueConstraint("pilot_id", "course", name="uq_lounge_course_pilot"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pilot_id: Mapped[int] = mapped_column(Integer, index=True)
    course: Mapped[str] = mapped_column(String(24))
    state_json: Mapped[str] = mapped_column(Text, default="{}")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ItemIn(BaseModel):
    item: str = Field(max_length=64)


class AnswerIn(ItemIn):
    value: int | str


class CodeIn(BaseModel):
    code: str = Field(max_length=MAX_DRAFT)
    item: str = Field(default="", max_length=64)     # пусто — просто выполнить


class ResultIn(ItemIn):
    ok: bool


class StepIn(ItemIn):
    code: str = Field(default="", max_length=200_000)     # текст файла, который ученик написал сам


class HintIn(ItemIn):
    level: int = Field(ge=1, le=20)


class DraftIn(ItemIn):
    code: str = Field(max_length=MAX_DRAFT)


class PlaceIn(BaseModel):
    lesson: str = Field(max_length=64)


def _course(course: str) -> str:
    if course not in loader.LANG:
        raise HTTPException(404, "unknown course")
    return course


def _item(course: str, item_id: str) -> dict:
    try:
        return loader.find_item(_course(course), item_id)[1]
    except KeyError as exc:
        raise HTTPException(404, "unknown task") from exc


class _State:
    """Прогресс пилота. У гостя без профиля его хранить негде: общий на всех был бы чужим."""

    def __init__(self, db: Session, pilot: Pilot | None, course: str) -> None:
        self.db, self.pilot, self.course = db, pilot, course
        self.row = None
        self.data = progress.empty()
        if pilot is not None:
            self.row = db.query(LoungeCourseProgress).filter_by(pilot_id=pilot.id, course=course).first()
            if self.row is not None:
                self.data = {**progress.empty(), **json.loads(self.row.state_json or "{}")}

    def save(self, gained: int = 0) -> None:
        if self.pilot is None:
            return
        if self.row is None:
            self.row = LoungeCourseProgress(pilot_id=self.pilot.id, course=self.course)
            self.db.add(self.row)
        self.row.state_json = json.dumps(self.data, ensure_ascii=False)
        if gained:
            self.pilot.xp += gained
            self.db.add(LoungeScore(pilot_id=self.pilot.id, callsign=self.pilot.callsign,
                                    game=f"course_{self.course}", score=progress.score(self.data)))
        self.db.commit()

    def brief(self) -> dict[str, Any]:
        return {"done": sorted(progress.done_ids(self.data)), "due": progress.due(self.data),
                "score": progress.score(self.data), "saved": self.pilot is not None}


def _public(it: dict) -> dict:
    """Задание без ответов: верный вариант, решение и подсказки остаются на сервере."""
    out = {k: it[k] for k in ("id", "kind", "prompt", "xp")}
    if it["kind"] == "quiz":
        out["options"] = it["options"]
    if it["kind"] == "code":
        out |= {"title": it["title"], "start": it["start"], "need": it["need"].split(),
                "page": it["page"], "hints": len(it["hint"])}
    if it["kind"] in loader.STEPS:
        out |= {"title": it["title"], "paths": it["paths"], "run": it["run"], "own": bool(it["own"])}
    return out


def _files(course: str, it: dict) -> list[tuple[str, Any]]:
    if it["kind"] not in ("file", "take"):
        raise HTTPException(422, "no files in this step")
    return [row for ref in it["paths"] for row in project.sources(course, ref)]


@router.get("")
def courses(db: Session = Depends(get_db), pilot: Pilot | None = Depends(get_optional_pilot)) -> list[dict]:
    return [{"id": cid, "lang": lang, "lessons": len(loader.lessons(cid)), "items": loader.item_count(cid),
             **{k: v for k, v in _State(db, pilot, cid).brief().items() if k == "score"}}
            for cid, lang in loader.COURSES]


@router.get("/harness.py")
def harness() -> dict:
    """Обвязка запуска Python для Pyodide — та же, что на десктопе."""
    return {"source": (loader.DIR.parent / "py_harness.py").read_text(encoding="utf-8")}


@router.get("/harness.js")
def web_harness() -> dict:
    """Обвязка запуска HTML, CSS и JavaScript — та же, что на десктопе."""
    return {"source": (loader.DIR.parent / "web_harness.js").read_text(encoding="utf-8")}


@router.get("/{course}")
def course_detail(course: str, db: Session = Depends(get_db),
                  pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    st = _State(db, pilot, _course(course))
    lessons = [{**{k: les[k] for k in ("id", "title", "module", "theory")},
                "items": [_public(it) for it in les["items"]]} for les in loader.lessons(course)]
    return {"id": course, "lang": loader.LANG[course], "lessons": lessons, "lesson": st.data.get("lesson", ""),
            "drafts": st.data.get("drafts", {}), **st.brief()}


@router.get("/{course}/files/{item_id}")
def step_files(course: str, item_id: str) -> list[dict]:
    """Образцы файлов шага «Мастерской»; у картинок текста нет."""
    return [{"path": path, "text": "" if src.suffix in project.BINARY else src.read_text(encoding="utf-8"),
             "image": src.suffix in project.BINARY} for path, src in _files(course, _item(course, item_id))]


@router.get("/{course}/files/{item_id}/zip")
def step_zip(course: str, item_id: str) -> Response:
    """Готовые файлы шага архивом: распаковать в папку проекта."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for path, src in _files(course, _item(course, item_id)):
            z.write(src, path)
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{course}-{item_id}.zip"'})


@router.post("/{course}/step")
def step(course: str, body: StepIn, db: Session = Depends(get_db),
         pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    """Шаг проекта. Папка ученика серверу не видна: написанный файл сверяем с образцом по вставленному
    тексту, а «взять готовое» и «сделать руками» ученик подтверждает сам."""
    it = _item(course, body.item)
    if it["kind"] not in loader.STEPS:
        raise HTTPException(422, "not a project step")
    ok, why = True, ""
    if it["kind"] == "file" and not it["own"]:
        if not body.code.strip():
            raise HTTPException(422, "empty file")
        ok, why = project.compare(body.code, _files(course, it)[0][1].read_text(encoding="utf-8"))
    return {"ok": ok, "message": why, "after": it["after"] if ok else "", **_record(_State(db, pilot, course), it, ok)}


def _record(st: _State, it: dict, ok: bool) -> dict:
    gained = progress.record(st.data, it["id"], ok, it["xp"])
    if ok and it["kind"] in loader.STEPS:            # файл уже написан: повторять нечего
        progress.entry(st.data, it["id"])["due"] += 3650 * progress.DAY
    st.save(gained)
    return {"xp_gained": gained, **st.brief()}


@router.post("/{course}/answer")
def answer(course: str, body: AnswerIn, db: Session = Depends(get_db),
           pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    it = _item(course, body.item)
    if it["kind"] not in ("quiz", "answer"):
        raise HTTPException(422, "code task")
    ok = checker.check_answer(it, body.value)
    return {"ok": ok, "explain": it["explain"] if ok else "", **_record(_State(db, pilot, course), it, ok)}


@router.post("/{course}/run")
def run(course: str, body: CodeIn, request: Request, db: Session = Depends(get_db),
        pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    """SQL, mongosh и Go. Для Python и веб-страниц — /job и /result."""
    if loader.LANG[_course(course)] in CLIENT:
        raise HTTPException(422, "this code runs in the browser")
    limits.hit(f"course:{pilot.id if pilot else client_ip(request)}", 40, 60)
    it = _item(course, body.item) if body.item else None
    if it is not None and it["kind"] != "code":
        raise HTTPException(422, "not a code task")
    db.rollback()                                    # не держать соединение с базой, пока считает стенд
    if not _SLOTS.acquire(timeout=8):
        raise HTTPException(503, "busy")
    try:
        res = checker.run_code(course, body.code, it)
    finally:
        _SLOTS.release()
    if it is not None:
        res["after"] = it["after"] if res["ok"] else ""
        res |= _record(_State(db, pilot, course), it, res["ok"])
    return res


@router.post("/{course}/job")
def job(course: str, body: CodeIn) -> dict:
    """Задание для браузера. ``rule`` — замечание о способе решения, если результат верный."""
    lang = loader.LANG[_course(course)]
    if lang not in CLIENT:
        raise HTTPException(422, "this code runs on the server")
    it = _item(course, body.item) if body.item else None
    if it is not None and it["kind"] != "code":
        raise HTTPException(422, "not a code task")
    return {"job": checker.python_job(it, body.code) if lang == "python" else checker.web_job(lang, it, body.code),
            "rule": checker.rules(it, body.code, lang) if it else "", "after": it["after"] if it else ""}


@router.post("/{course}/result")
def result(course: str, body: ResultIn, db: Session = Depends(get_db),
           pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    """Итог проверки из браузера: курс учебный, поэтому клиенту здесь верят на слово."""
    it = _item(course, body.item)
    if loader.LANG[course] not in CLIENT or it["kind"] != "code":
        raise HTTPException(422, "not a browser task")
    return _record(_State(db, pilot, course), it, body.ok)


@router.post("/{course}/hint")
def hint(course: str, body: HintIn, db: Session = Depends(get_db),
         pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    it = _item(course, body.item)
    if it["kind"] != "code":
        raise HTTPException(422, "not a code task")
    st = _State(db, pilot, course)
    solution = body.level > len(it["hint"])
    progress.note_hint(st.data, it["id"], progress.SOLUTION if solution else body.level)
    st.save()
    return {"hints": it["hint"][:body.level], "total": len(it["hint"]), "solution": it["solution"] if solution else ""}


@router.put("/{course}/draft")
def draft(course: str, body: DraftIn, db: Session = Depends(get_db),
          pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    it = _item(course, body.item)
    st = _State(db, pilot, course)
    if body.code.strip() and body.code.strip() != it.get("start", "").strip():
        st.data["drafts"][it["id"]] = body.code
    else:
        st.data["drafts"].pop(it["id"], None)
    st.save()
    return {"ok": True}


@router.put("/{course}/place")
def place(course: str, body: PlaceIn, db: Session = Depends(get_db),
          pilot: Pilot | None = Depends(get_optional_pilot)) -> dict:
    st = _State(db, pilot, _course(course))
    if any(les["id"] == body.lesson for les in loader.lessons(course)):
        st.data["lesson"] = body.lesson
        st.save()
    return {"ok": True}
