"""Интеграция трёх клиентов: десктоп My_Stamina, веб и «Мобильный модуль».

POST /api/integration/desktop-ticket  вход с десктопа без повторного PIN (одноразовый билет)
POST /api/integration/path            прогресс «Пути» и отметки наборов: слить и вернуть
GET  /api/integration/path            то же, только чтение (для родных экранов «Пути»)
GET  /api/integration/sync            прогресс пилота одним документом для десктопа
POST /api/integration/sync            изменения с десктопа (без удаления данных)

Слияние выполняет десктоп (stamina/mobile_module/sync.py): у него есть снимок
прошлого обмена. Сервер принимает готовые изменения и сам ничего не удаляет:
«знаю» снимается только по явному списку `unmark`.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import threading
import time
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, Integer, Text
from sqlalchemy.orm import Mapped, Session, mapped_column

from app import word_sort
from app.api_pilots import ACCENTS, AuthOut, PilotOut, _set_cookie, validate_callsign
from app.auth_deps import get_current_pilot
from app.db import Base, get_db
from app.pilots import Pilot, make_token

router = APIRouter(prefix="/api/integration", tags=["integration"])

# ---------------------------------------------------------------- вход по билету
TICKET_FILE = "web_ticket.json"
TICKET_TTL = 60.0
_USED: dict[str, float] = {}
_USED_LOCK = threading.Lock()


class TicketIn(BaseModel):
    callsign: str = Field(min_length=1, max_length=64)
    ticket: str = Field(min_length=32, max_length=128)


def _ticket_valid(pilot_dir, ticket: str) -> bool:
    """Билет лежит в папке пилота на этом же компьютере: {"tickets": [{"sha256", "created"}]}.

    Прочитать или создать его может только программа, запущенная самим хозяином
    данных, поэтому билет равносилен уже пройденному на десктопе входу.
    """
    try:
        doc = json.loads((pilot_dir / TICKET_FILE).read_text(encoding="utf-8"))
        rows = doc["tickets"]
    except (OSError, ValueError, KeyError, TypeError):
        return False
    digest = hashlib.sha256(ticket.encode()).hexdigest()
    now = time.time()
    found = False
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not isinstance(row.get("created"), (int, float)):
            continue
        if hmac.compare_digest(str(row.get("sha256") or ""), digest):
            found = -5 <= now - row["created"] <= TICKET_TTL
            break
    if not found:
        return False
    with _USED_LOCK:
        for key in [k for k, t in _USED.items() if now - t > 2 * TICKET_TTL]:
            _USED.pop(key, None)
        if digest in _USED:
            return False
        _USED[digest] = now
    return True


@router.post("/desktop-ticket", response_model=AuthOut)
def desktop_ticket(body: TicketIn, response: Response, db: Session = Depends(get_db)) -> dict:
    """Пилот уже вошёл на десктопе — модуль и обмен входят им же, PIN не спрашивая."""
    from app.desktop_source import DesktopError, _find_dir, _read_json, desktop_root

    callsign = body.callsign.strip()
    root = desktop_root()
    if root is None:
        raise HTTPException(503, {"code": "desktop_data_unavailable"})
    try:
        pilot_dir, _entry = _find_dir(root, callsign)
    except DesktopError as exc:
        raise HTTPException(exc.status, {"code": exc.code}) from exc
    if not _ticket_valid(pilot_dir, body.ticket):
        raise HTTPException(401, {"code": "bad_ticket"})

    target = callsign.casefold()
    pilot = next((p for p in db.query(Pilot).all() if (p.callsign or "").casefold() == target), None)
    if pilot is None:
        err = validate_callsign(callsign)
        if err:
            raise HTTPException(400, err)
        # Профиля на сервере ещё нет. PIN переносим хешем десктопа, чтобы в вебе
        # под этим позывным не мог войти кто угодно с пустым кодом.
        from app.pilots import desktop_pin_hash

        rec = _read_json(pilot_dir / "profile.json").get("pin")
        pin_hash = desktop_pin_hash(rec) if isinstance(rec, dict) and rec.get("hash") and rec.get("salt") else ""
        pilot = Pilot(callsign=callsign, display_name=callsign, pin_hash=pin_hash, skin="spaceship",
                      accent=ACCENTS[db.query(Pilot).count() % len(ACCENTS)])
        db.add(pilot)
        db.commit()
        db.refresh(pilot)
    token = make_token(pilot.id)
    _set_cookie(response, token)
    return {**PilotOut.model_validate(pilot).model_dump(), "token": token}


# ------------------------------------------------------------- прогресс «Пути»
class PathProgress(Base):
    """«Путь» A1–C2: оценки по карточкам и сортировка наборов, одна строка на пилота."""

    __tablename__ = "path_progress"

    pilot_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    progress: Mapped[str] = mapped_column(Text, default="{}")
    marks: Mapped[str] = mapped_column(Text, default="{}")
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


MAX_PATH_ITEMS = 60_000


class PathIn(BaseModel):
    progress: dict[str, dict[str, Any]] = Field(default_factory=dict, max_length=MAX_PATH_ITEMS)
    marks: dict[str, dict[str, Any]] = Field(default_factory=dict, max_length=5_000)
    full: bool = False


def _loads(raw: str | None) -> dict:
    try:
        data = json.loads(raw or "{}")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _num(value: Any) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return value if value == value and abs(value) < 1e15 else 0


def _merge_example(a: dict | None, b: dict) -> dict:
    a = a if isinstance(a, dict) else {}
    out = dict(b if not a or _num(b.get("at")) > _num(a.get("at")) else a)
    for key in ("best", "attempts"):
        out[key] = max(_num(a.get(key)), _num(b.get(key)))
    out["last"], out["at"] = _num(out.get("last")), _num(out.get("at"))
    return out


def merge_item(mine: dict | None, theirs: dict) -> dict:
    """Одна карточка «Пути»: новее — побеждает, лучшие оценки не уменьшаются."""
    mine = mine if isinstance(mine, dict) else {}
    newer = theirs if not mine or _num(theirs.get("at")) > _num(mine.get("at")) else mine
    examples = dict(mine.get("examples") or {}) if isinstance(mine.get("examples"), dict) else {}
    for idx, ex in (theirs.get("examples") or {}).items() if isinstance(theirs.get("examples"), dict) else ():
        if isinstance(ex, dict) and str(idx).isdigit():
            examples[str(idx)] = _merge_example(examples.get(str(idx)), ex)
    out: dict[str, Any] = {"examples": examples}
    for key in ("known", "sortUnknown"):
        if isinstance(newer.get(key), bool):
            out[key] = newer[key]
    best = max(_num(mine.get("wordBest")), _num(theirs.get("wordBest")))
    if best:
        out["wordBest"] = best
    at = max(_num(mine.get("at")), _num(theirs.get("at")))
    if at:
        out["at"] = at
    return out


def merge_marks(mine: dict | None, theirs: dict) -> dict:
    mine = mine if isinstance(mine, dict) else {}
    marks = dict(mine.get("marks") or {}) if isinstance(mine.get("marks"), dict) else {}
    for key, mark in (theirs.get("marks") or {}).items() if isinstance(theirs.get("marks"), dict) else ():
        if mark in ("", "known", "unknown"):
            marks[str(key)] = mark
    returned = theirs.get("returned") if isinstance(theirs.get("returned"), list) else mine.get("returned") or []
    return {"marks": marks, "returned": [str(x) for x in returned if marks.get(str(x), "") == ""]}


SHARED_SET = "*"      # отметки слов, общие для всех наборов и клиентов


def _word_rows(db: Session, pid: int) -> dict[str, Any]:
    """Ключ слова в модуле («w:12», «de:w:345») → строка с его разделом."""
    from app.api_english import CardProgress
    from app.api_language_learning import _word_id
    from app.language_progress import LanguageWordProgress

    rows: dict[str, Any] = {f"w:{c.word_id}": c for c in db.query(CardProgress).filter_by(pilot_id=pid)}
    for r in db.query(LanguageWordProgress).filter_by(pilot_id=pid):
        rows[f"{r.language}:w:{_word_id(r.slug)}"] = r
    return rows


def _take_word_marks(rows: dict[str, Any], incoming: dict[str, dict[str, Any]]) -> None:
    """Отметки, сделанные в модуле без связи: берём, если слово на сервере ещё не разбирали."""
    for state in incoming.values():
        for key, mark in (state.get("marks") or {}).items() if isinstance(state.get("marks"), dict) else ():
            row = rows.get(str(key))
            if row is not None and mark in ("known", "unknown") and not word_sort.mark_of(row) and not row.returned_at:
                word_sort.place(row, mark)


def _path_out(db: Session, pid: int, row: PathProgress | None) -> dict[str, Any]:
    """Раздел слова хранится у самого слова, поэтому он одинаков во всех наборах и программах."""
    marks = _loads(row.marks if row else None)
    rows = _word_rows(db, pid)
    back = [k for k, r in sorted(rows.items(), key=lambda kv: int(kv[1].returned_at or 0))
            if r.returned_at and not word_sort.mark_of(r)]
    for state in marks.values():
        mine = state.get("marks") or {}
        for key in mine:
            if key in rows:
                mine[key] = word_sort.mark_of(rows[key])
        state["marks"] = mine
        state["returned"] = [k for k in state.get("returned") or [] if k not in rows] + [k for k in back if k in mine]
    shared = {k: word_sort.mark_of(r) for k, r in rows.items() if word_sort.mark_of(r) or r.returned_at}
    if shared:
        marks[SHARED_SET] = {"marks": shared, "returned": back}
    return {"progress": _loads(row.progress if row else None), "marks": marks}


@router.get("/path")
def path_get(db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    return _path_out(db, me.id, db.get(PathProgress, me.id))


@router.post("/path")
def path_post(
    body: PathIn, db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    row = db.get(PathProgress, me.id)
    body.marks.pop(SHARED_SET, None)
    if body.progress or body.marks:
        if row is None:
            row = PathProgress(pilot_id=me.id, progress="{}", marks="{}")
            db.add(row)
        if body.progress:
            progress = _loads(row.progress)
            for key, item in body.progress.items():
                progress[key[:200]] = merge_item(progress.get(key[:200]), item)
            if len(progress) > MAX_PATH_ITEMS:
                raise HTTPException(413, {"code": "too_large"})
            row.progress = json.dumps(progress, ensure_ascii=False)
        if body.marks:
            _take_word_marks(_word_rows(db, me.id), body.marks)
            marks = _loads(row.marks)
            for set_id, state in body.marks.items():
                marks[set_id[:200]] = merge_marks(marks.get(set_id[:200]), state)
            row.marks = json.dumps(marks, ensure_ascii=False)
        db.commit()
    return _path_out(db, me.id, row) if body.full else {"ok": True}


# ----------------------------------------------------------- обмен с десктопом
class LangDelta(BaseModel):
    """Изменения одного языка; пустое поле — «без изменений»."""

    known: list[str] = Field(default_factory=list, max_length=60_000)
    unmark: list[str] = Field(default_factory=list, max_length=60_000)
    unsure: list[str] = Field(default_factory=list, max_length=60_000)
    unsure_off: list[str] = Field(default_factory=list, max_length=60_000)
    back: dict[str, int] = Field(default_factory=dict, max_length=60_000)
    tr: dict[str, str] = Field(default_factory=dict, max_length=60_000)
    cards: dict[str, dict[str, Any]] = Field(default_factory=dict, max_length=60_000)
    lists: list[dict[str, Any]] = Field(default_factory=list, max_length=2_000)
    done: dict[str, dict[str, Any]] = Field(default_factory=dict, max_length=60_000)
    scores: dict[str, int] = Field(default_factory=dict, max_length=60_000)
    marks: dict[str, str] = Field(default_factory=dict)
    phrasal: list[str] = Field(default_factory=list, max_length=20_000)
    phrasal_unmark: list[str] = Field(default_factory=list, max_length=20_000)
    phrasal_reps: dict[str, int] = Field(default_factory=dict, max_length=20_000)
    wf: list[str] = Field(default_factory=list, max_length=20_000)
    wf_unmark: list[str] = Field(default_factory=list, max_length=20_000)
    wf_reps: dict[str, int] = Field(default_factory=dict, max_length=20_000)
    grammar: list[str] = Field(default_factory=list, max_length=5_000)
    xp: int = Field(default=0, ge=0, le=100_000_000)


class SyncIn(BaseModel):
    callsign: str = Field(min_length=1, max_length=64)
    xp: int = Field(default=0, ge=0, le=100_000_000)
    langs: dict[str, LangDelta] = Field(default_factory=dict, max_length=8)
    missions: dict[str, int] = Field(default_factory=dict, max_length=5_000)
    keys: dict[str, list[int]] = Field(default_factory=dict, max_length=2_000)
    runs: list[dict[str, Any]] = Field(default_factory=list, max_length=5_000)


SYNC_LANGS = ("en", "de", "es", "fr", "it")


@router.get("/sync")
def sync_get(db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    from app.desktop_sync import collect

    return collect(db, me)


@router.post("/sync")
def sync_post(
    body: SyncIn, db: Session = Depends(get_db), me: Pilot = Depends(get_current_pilot),
) -> dict[str, Any]:
    from app.desktop_sync import apply

    if body.callsign.strip().casefold() != (me.callsign or "").casefold():
        raise HTTPException(409, {"code": "callsign_mismatch"})
    if set(body.langs) - set(SYNC_LANGS):
        raise HTTPException(400, {"code": "unknown_language"})
    try:
        report = apply(db, me, body)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return {"ok": True, "xp": int(me.xp or 0), "report": report}
