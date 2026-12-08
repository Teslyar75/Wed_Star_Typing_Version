"""Отсеки (именные списки слов) для языков плагинов: DE/FR/ES/IT.

Повторяют контракт английского (`api_english.py`: `/lists`, `/lists/{id}/words`),
но данные лежат в прогрессе языка (`LanguageProgress.data["lists"]`), а слова —
в словаре плагина. Дублировать списки между английским и остальными не нужно:
у английского своя таблица, у плагинов — свой прогресс.
"""
from __future__ import annotations

from datetime import date
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth_deps import get_optional_pilot
from app.db import get_db
from app.language_progress import load_progress
from app.pilots import Pilot

router = APIRouter(prefix="/api/languages", tags=["languages"])

FAVORITES = "favorites"


class ListCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class ListWordIn(BaseModel):
    slug: str = Field(min_length=1, max_length=128)


def _require_pilot(pilot: Pilot | None) -> Pilot:
    if pilot is None:
        raise HTTPException(401, "login required")
    return pilot


def _lists(progress) -> list[dict]:
    data = progress.data.get("lists")
    if not isinstance(data, list):
        data = []
        progress.data["lists"] = data
    return data


def _find(lists: list[dict], list_id: str) -> dict | None:
    return next((item for item in lists if item.get("id") == list_id), None)


def _row(item: dict) -> dict:
    slugs = [slug for slug in (item.get("slugs") or []) if slug]
    return {
        "id": item.get("id") or "",
        "name": item.get("name") or "",
        "kind": "favorite" if item.get("id") == FAVORITES else "custom",
        "count": len(slugs),
    }


@router.get("/{code}/lists")
def language_lists(
    code: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> list[dict]:
    """Списки языка. Гость получает пустой — его отсеки живут только на клиенте."""
    if pilot is None:
        return []
    progress = load_progress(db, pilot.id, code)
    return [_row(item) for item in _lists(progress)]


@router.post("/{code}/lists")
def language_list_create(
    code: str,
    body: ListCreateIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    me = _require_pilot(pilot)
    progress = load_progress(db, me.id, code)
    lists = _lists(progress)
    item = {
        "id": f"l-{uuid.uuid4().hex[:8]}",
        "name": body.name.strip()[:128],
        "slugs": [],
        "created": date.today().isoformat(),
    }
    lists.append(item)
    progress.save()
    return _row(item)


@router.delete("/{code}/lists/{list_id}")
def language_list_delete(
    code: str,
    list_id: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    me = _require_pilot(pilot)
    if list_id == FAVORITES:
        raise HTTPException(400, "cannot delete favorite")
    progress = load_progress(db, me.id, code)
    lists = _lists(progress)
    target = _find(lists, list_id)
    if target is None:
        raise HTTPException(404, "list not found")
    lists.remove(target)
    progress.save()
    return {"ok": True}


@router.get("/{code}/lists/{list_id}/words")
def language_list_words(
    code: str,
    list_id: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    """Слова отсека в том же виде, что отдаёт словарь языка."""
    if pilot is None:
        return {"list": list_id, "items": []}
    from app.api_language_learning import _serialize, _vocab, _known_slugs

    progress = load_progress(db, pilot.id, code)
    target = _find(_lists(progress), list_id)
    if target is None:
        raise HTTPException(404, "list not found")
    source = _vocab(code)
    known = _known_slugs(db, code, pilot.id)
    items = []
    for slug in target.get("slugs") or []:
        entry = source.get_word(slug)
        if entry is not None:
            items.append(_serialize(entry, code, known))
    return {"list": list_id, "items": items}


@router.post("/{code}/lists/{list_id}/words")
def language_list_add(
    code: str,
    list_id: str,
    body: ListWordIn,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    me = _require_pilot(pilot)
    from app.api_language_learning import _vocab

    progress = load_progress(db, me.id, code)
    lists = _lists(progress)
    target = _find(lists, list_id)
    if target is None:
        raise HTTPException(404, "list not found")
    if _vocab(code).get_word(body.slug) is None:
        raise HTTPException(404, "word not found")
    slugs = target.setdefault("slugs", [])
    if body.slug not in slugs:
        slugs.append(body.slug)
        progress.save()
    return {"ok": True, "count": len(slugs)}


@router.delete("/{code}/lists/{list_id}/words/{slug}")
def language_list_remove(
    code: str,
    list_id: str,
    slug: str,
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict:
    me = _require_pilot(pilot)
    progress = load_progress(db, me.id, code)
    target = _find(_lists(progress), list_id)
    if target is None:
        raise HTTPException(404, "list not found")
    slugs = target.setdefault("slugs", [])
    if slug in slugs:
        slugs.remove(slug)
        progress.save()
    return {"ok": True, "count": len(slugs)}
