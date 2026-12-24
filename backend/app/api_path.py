"""«Уроки»: путь A1–C2 внутри раздела «Языки».

GET  /api/languages/{code}/path?level=A1              уроки уровня с прогрессом (код en — английский)
GET  /api/languages/{code}/path/{level}/{n}           наборы и карточки урока
GET  /api/languages/{code}/path/{level}/{n}/card?key=  карточка: примеры, времена глагола, теория
POST /api/languages/{code}/path/{level}/{n}/result    оценка речи или отметка

Состав уроков и статусы считает app/lesson_path.py — тот же файл, что в десктопе. Прогресс лежит
в path_progress, как у «Мобильного модуля», поэтому он общий.
"""

from __future__ import annotations

import json
import zlib
from collections import OrderedDict
from threading import Lock
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import api_achievements, study_log
from app import course_progress as course
from app import english_packs as packs
from app import grammar_data as gdata
from app import lesson_path as lp
from app.auth_deps import get_current_pilot, get_optional_pilot
from app.db import get_db
from app.pilots import Pilot, is_developer

router = APIRouter(prefix="/api/languages/{code}/path", tags=["path"])

_KEEP = 6                       # столько собранных уровней держим в памяти
_built: OrderedDict[tuple, list[dict]] = OrderedDict()
_lock = Lock()


# ------------------------------------------------------------------- материал
def _levels(code: str) -> list[str]:
    if code == "en":
        return [lv for lv in lp.LEVELS if packs.cefr_path(lv).exists()]
    from app.api_language_learning import _require_plugin

    return list(_require_plugin(code).cefr_levels)


def _language_words(db: Session, code: str, level: str) -> list[dict]:
    """Слова уровня другого языка: по частоте, только с примерами (как PluginCefr десктопа)."""
    from app.api_language_learning import _db_vocab_ready, _vocab
    from app.content_models import ContentExample, ContentWord

    rows: list[tuple[str, str, str, int, dict, list[dict]]] = []
    if _db_vocab_ready(code):
        found = db.query(ContentWord).filter(ContentWord.lang == code, ContentWord.cefr == level).all()
        want, sents = {w.slug for w in found}, {}
        for text, tr, slugs in db.query(
            ContentExample.text, ContentExample.translation, ContentExample.word_slugs_json
        ).filter(ContentExample.lang == code).order_by(ContentExample.id):
            try:
                names = json.loads(slugs or "[]")
            except ValueError:
                continue
            for slug in names:
                if slug in want:
                    sents.setdefault(slug, []).append({"en": text, "ru": tr})
        for w in found:
            try:
                tr = json.loads(w.translations_json or "{}")
            except ValueError:
                tr = {}
            rows.append((w.slug, w.lemma, w.pos, int(w.rank or 0), tr, sents.get(w.slug, [])))
    else:
        source = _vocab(code)
        for slug in source.get_slugs_by_cefr(level):
            e = source.get_word(slug)
            if e is not None:
                rows.append((e.slug, e.lemma, e.pos, int(e.frequency_rank or 0), e.translations or {},
                             [{"en": x.text, "ru": x.translation} for x in e.examples or []]))
    rows.sort(key=lambda r: (r[3] or 10**9, (r[1] or "").casefold()))
    out = []
    for slug, lemma, pos, rank, tr, examples in rows:
        seen: set[str] = set()
        uniq = []
        for x in examples:
            text = str(x["en"] or "").strip()
            if text and text.lower() not in seen and len(uniq) < 5:
                seen.add(text.lower())
                uniq.append(x)
        if lemma and uniq:
            gloss = [str(t) for t in (tr.get("ru") or tr.get("en") or []) if t][:3]
            out.append({"slug": slug, "word": lemma, "pos": pos, "freq_rank": rank,
                        "ru": "; ".join(gloss), "sentences": uniq})
    return out


def _build(db: Session, code: str, level: str) -> list[dict]:
    if code == "en":
        ranks = {str(w.get("slug") or str(w.get("word") or "").lower()): int(w.get("rank") or 0)
                 for w in packs.load_cefr(level).get("words") or []}
        words = [lp.word_item("en", {**w, "freq_rank": ranks.get(w["slug"], 0)}) for w in packs.cefr_words(level)]
        return lp.build_level(
            "en", level, words, gdata.index("murphy") + gdata.index("advanced"), packs.all_verbs(),
            packs.load_phrasal_verbs(), packs.word_formation_entries())
    from app.api_language_learning import grammar_lesson_list

    # Номер слова — тот же crc, что у остальных экранов языка и у модуля.
    words = [lp.word_item(code, w, zlib.crc32(w["slug"].encode("utf-8")) & 0x7FFFFFFF)
             for w in _language_words(db, code, level)]
    try:
        grammar = grammar_lesson_list(code, "", db, None)["lessons"]
    except HTTPException:
        grammar = []
    return lp.build_level(code, level, words, grammar)


def lessons_of(db: Session, code: str, level: str) -> list[dict]:
    if level not in _levels(code):
        raise HTTPException(404, "unknown level")
    # Своя база у каждого теста и сервера; английский зависит только от файла.
    key = (code, level, packs._stamp(packs.cefr_path(level)) if code == "en" else str(db.get_bind().url))
    with _lock:
        hit = _built.get(key)
        if hit is not None:
            _built.move_to_end(key)
            return hit
    lessons = _build(db, code, level)
    if lessons:
        with _lock:
            _built[key] = lessons
            while len(_built) > _KEEP:
                _built.popitem(last=False)
    return lessons


# ------------------------------------------------------------------- прогресс
def _load(row) -> dict:
    try:
        data = json.loads(row.progress or "{}") if row else {}
    except ValueError:
        data = {}
    return data if isinstance(data, dict) else {}


class _Pilot:
    """Прогресс пилота для View. Английское слово в базе — под номером или, пока номера нет, под именем."""

    def __init__(self, db: Session, pilot: Pilot | None, code: str, lessons: list[dict]) -> None:
        from app.api_english import _get_phrasal_known_ids, _get_verb_marks_map, _pilot_known_slugs, _settings
        from app.api_integration import PathProgress
        from app.language_progress import known_slugs

        pid = pilot.id if pilot else 0
        self.progress = _load(db.get(PathProgress, pid)) if pid else {}
        self.done = course.worked_keys(db, pid, code, "lesson")
        self.ids: dict[str, int] = {}
        self.marks: dict[str, str] = {}
        self.known: set[str] = set()
        if code != "en":
            self.known = {f"word:{s}" for s in known_slugs(db, pid, code)}
        elif pid:
            self.ids = self._word_ids(db, lessons)
            self.marks = _get_verb_marks_map(db, pid)
            wf = _settings(db, pid).get("wf_known")
            self.known = ({f"word:{s}" for s in _pilot_known_slugs(db, pid)}
                          | {f"phrasal:{x}" for x in _get_phrasal_known_ids(db, pid)}
                          | {f"formation:{x}" for x in (wf if isinstance(wf, list) else [])}
                          | course.worked_keys(db, pid, "en", "verb"))
        self.view = lp.View(lessons, self.rec, self.is_known, lambda it: self.marks.get(it["source_id"], ""))

    @staticmethod
    def _word_ids(db: Session, lessons: list[dict]) -> dict[str, int]:
        from app.api_english import _attach_ids

        words = [{"slug": it["slug"], "word": it["label"]}
                 for x in lessons for b in x["blocks"] if b["kind"] == "words" for it in b["items"]]
        out: dict[str, int] = {}
        for i in range(0, len(words), 300):            # у SQLite есть предел параметров запроса
            out.update({w["slug"]: w["id"] for w in _attach_ids(db, words[i:i + 300]) if w["id"]})
        return out

    def key(self, it: dict) -> str:
        wid = self.ids.get(it.get("slug", "")) if it["kind"] == "word" else None
        return f"w:{wid}" if wid else it["key"]

    def rec(self, it: dict) -> dict | None:
        key = self.key(it)
        a, b = self.progress.get(key), self.progress.get(it["key"]) if key != it["key"] else None
        return lp.merge_item(a, b) if a and b else a or b

    def is_known(self, it: dict) -> bool:
        if it["kind"] == "word":
            return f"word:{it['slug']}" in self.known or f"word:{it['slug'].lower()}" in self.known
        if it["kind"] == "grammar":
            return course.lesson_key(it["source_id"]) in self.done
        if it["kind"] == "verb":
            return course.verb_key(it["source_id"]) in self.known
        return f"{it['kind']}:{it['source_id']}" in self.known


# ---------------------------------------------------------------------- ответы
def _topic(x: dict) -> dict:
    """Тема — в поле ru: переводчик ответов (app/localize.py) отдаст её на языке интерфейса."""
    return {"id": x["id"], "index": x["index"], "topic": {"ru": x["topic"]}, "part": x["part"], "style": x["style"]}


def _brief(it: dict, me: _Pilot) -> dict:
    keep = ("kind", "label", "num", "ipa", "ru", "detail", "affix", "tag", "level", "v2", "v3", "irregular")
    return {"key": it["key"], **{k: it[k] for k in keep if it.get(k)}, "info": me.view.item(it)}


def _find(db: Session, code: str, level: str, n: int) -> tuple[list[dict], dict]:
    lessons = lessons_of(db, code, level)
    if not 1 <= n <= len(lessons):
        raise HTTPException(404, "lesson not found")
    return lessons, lessons[n - 1]


def _item(lesson: dict, key: str) -> dict:
    it = next((x for b in lesson["blocks"] for x in b["items"] if x["key"] == key), None)
    if it is None:
        raise HTTPException(404, "card not found")
    return it


def _gate(db: Session, pilot: Pilot | None, code: str, level: str) -> dict:
    """Английские уровни открываются по порядку, как в «Наборах»."""
    if code != "en":
        return {"unlocked": True}
    from app.api_english import _cefr_level_info

    rows = _cefr_level_info(db, pilot.id if pilot else None, stop_at=level, developer=is_developer(pilot))
    row = next((r for r in rows if r["id"] == level), {"unlocked": True})
    return {"unlocked": bool(row["unlocked"]), **({"hint": {"ru": row["hint"]}} if row.get("hint") else {})}


def _open(db: Session, pilot: Pilot | None, code: str, level: str) -> None:
    if not _gate(db, pilot, code, level)["unlocked"]:
        raise HTTPException(403, {"code": "level_locked"})


@router.get("")
def path_level(code: str, level: str = "", db: Session = Depends(get_db),
               pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    levels = _levels(code)
    level = level if level in levels else levels[0] if levels else ""
    if not level:
        raise HTTPException(404, "no levels")
    out = {"code": code, "level": level, "levels": levels, **_gate(db, pilot, code, level)}
    if not out["unlocked"]:
        return {**out, "lessons": [], "next": -1, "info": lp.aggregate([])}
    lessons = lessons_of(db, code, level)
    data = _Pilot(db, pilot, code, lessons).view.level()
    if data["info"]["total"] and data["info"]["done"] == data["info"]["total"]:
        api_achievements.grant(db, pilot, f"{code}:level_{level.lower()}")
    data["lessons"] = [{**_topic(x), "counts": x["counts"], "info": x["info"]} for x in data["lessons"]]
    return {**out, **data}


@router.get("/{level}/{n}")
def path_lesson(code: str, level: str, n: int, db: Session = Depends(get_db),
                pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    _open(db, pilot, code, level)
    lessons, lesson = _find(db, code, level, n)
    me = _Pilot(db, pilot, code, [lesson])
    blocks = [{"kind": b["kind"], "info": me.view.block(b), "items": [_brief(it, me) for it in b["items"]],
               "next": lp.next_of([me.view.item(it) for it in b["items"]])} for b in lesson["blocks"]]
    return {**_topic(lesson), "level": level, "total": len(lessons), "blocks": blocks,
            "info": me.view.lesson(lesson), "next": lp.next_of([b["info"] for b in blocks])}


def _card(db: Session, code: str, it: dict, me: _Pilot) -> dict[str, Any]:
    rec = me.rec(it)
    out: dict[str, Any] = {**_brief(it, me), "say": it.get("say") or it["label"], "steps": [], "theory": []}
    if it["kind"] == "verb":
        from app import english_conjugation as cj

        verb = packs.find_verb(it["source_id"]) or {"lemma": it["source_id"]}
        v2, v3 = it["v2"] or None, it["v3"] or None
        tables = {m: cj.table(it["source_id"], mode=m, v2=v2, v3=v3) for m in ("affirmative", "negative", "question")}
        for t in packs.verb_tenses(verb):
            out["steps"].append({
                "tense": t["tense"], "tense_ru": t["tense_ru"], "form": t["en"], "ru": t["example"]["ru"],
                "en": t["example"]["en"] or t["en"],
                "forms": [[m, " · ".join(dict.fromkeys((tables[m].get(t["key"]) or {}).values()))] for m in tables]})
        out["forms"] = [it["label"], it["v2"], it["v3"], verb.get("ing") or ""]
    elif it["kind"] == "grammar":
        if code == "en":
            data = gdata.lesson(it["source_id"], it["source"])
        else:
            from app.api_language_learning import grammar_lesson_detail

            data = grammar_lesson_detail(code, it["source_id"], db, None)
        out["steps"] = [{"en": x.get("en") or "", "ru": x.get("ru") or ""}
                        for x in data.get("examples") or [] if x.get("en")]
        out["theory"] = [{"h": x.get("h") or "", "p": x.get("p") or "", "formula": x.get("formula") or ""}
                         for x in data.get("theory") or [] if x.get("p") or x.get("formula")][:4]
    else:
        out["steps"] = [dict(x) for x in it["examples"]]
    for i, step in enumerate(out["steps"]):
        step["info"] = lp.example_status(rec, i)
    return out


@router.get("/{level}/{n}/card")
def path_card(code: str, level: str, n: int, key: str = Query(..., max_length=200), db: Session = Depends(get_db),
              pilot: Pilot | None = Depends(get_optional_pilot)) -> dict[str, Any]:
    _open(db, pilot, code, level)
    lesson = _find(db, code, level, n)[1]
    return _card(db, code, _item(lesson, key), _Pilot(db, pilot, code, [lesson]))


class ResultIn(BaseModel):
    key: str = Field(max_length=200)
    #: номер примера или времени; пусто — сама карточка
    step: int | None = Field(default=None, ge=0, le=60)
    score: int | None = Field(default=None, ge=0, le=100)
    mark: str | None = Field(default=None, pattern="^(known|review)$")


@router.post("/{level}/{n}/result")
def path_result(code: str, level: str, n: int, body: ResultIn, db: Session = Depends(get_db),
                pilot: Pilot = Depends(get_current_pilot)) -> dict[str, Any]:
    from app.api_integration import PathProgress

    if (body.score is None) == (body.mark is None):
        raise HTTPException(422, "score or mark")
    _open(db, pilot, code, level)
    lesson = _find(db, code, level, n)[1]
    it = _item(lesson, body.key)
    me = _Pilot(db, pilot, code, [lesson])
    rec = me.rec(it)
    if body.score is not None:
        if body.step is None:
            rec = lp.record_word(rec, body.score)
        else:
            rec = lp.record_example(rec, body.step, body.score)
    elif body.step is not None:
        rec = lp.set_manual(rec, body.step, body.mark or "")
    else:
        rec = lp.set_known(rec, body.mark == "known")
    row = db.get(PathProgress, pilot.id)
    if row is None:
        row = PathProgress(pilot_id=pilot.id, progress="{}", marks="{}")
        db.add(row)
    # Перечитываем перед записью: модуль мог сохранить своё между запросами.
    progress = _load(row)
    progress[me.key(it)] = rec
    if body.score is not None and (it["kind"] != "verb" or body.step is None):     # время глагола запишет _share_verb
        study_log.add(db, pilot.id, section="path", lang=code, ref=me.key(it), score=body.score,
                      ok=body.score >= lp.PASS_SCORE)
    row.progress = json.dumps(progress, ensure_ascii=False)
    db.commit()
    if it["kind"] == "verb":
        _share_verb(db, pilot, it["source_id"], body)
    return _card(db, code, it, _Pilot(db, pilot, code, [lesson]))


def _share_verb(db: Session, pilot: Pilot, lemma: str, body: ResultIn) -> None:
    """Оценка времени и отметка глагола видны и на вкладке «Глаголы» — как из модуля."""
    from app import api_english as en

    if body.score is not None and body.step is not None and body.step < len(packs.VERB_TENSES):
        en.verbs_save_score(en.VerbScoreIn(lemma=lemma, tense=packs.VERB_TENSES[body.step][0], score=body.score),
                            db, pilot)
    elif body.mark and body.step is None:
        en.place_verb(db, pilot.id, lemma.lower(), "known" if body.mark == "known" else "unknown")
        db.commit()


# -------------------------------------------------------- обмен с десктопом
def _english_ids(db: Session, keys) -> dict[str, str]:
    """w:<номер> → w:<слово>: у десктопа номеров базы нет."""
    from app.api_english import VocabWord

    ids = sorted({int(k[2:]) for k in keys if k.startswith("w:") and k[2:].isdigit()})
    out: dict[str, str] = {}
    for i in range(0, len(ids), 500):
        for wid, slug, word in db.query(VocabWord.id, VocabWord.slug, VocabWord.word).filter(
                VocabWord.id.in_(ids[i:i + 500])):
            out[f"w:{wid}"] = f"w:{slug or word}"
    return out


def export_progress(db: Session, pid: int) -> dict[str, dict]:
    from app.api_integration import PathProgress

    progress = _load(db.get(PathProgress, pid))
    names = _english_ids(db, progress)
    out: dict[str, dict] = {}
    for key, rec in progress.items():
        key = names.get(key, key)
        out[key] = lp.merge_item(out.get(key), rec)
    return out


def import_progress(db: Session, pid: int, incoming: dict[str, dict]) -> int:
    from app.api_english import _attach_ids
    from app.api_integration import MAX_PATH_ITEMS, PathProgress

    if not incoming:
        return 0
    row = db.get(PathProgress, pid)
    if row is None:
        row = PathProgress(pilot_id=pid, progress="{}", marks="{}")
        db.add(row)
    progress = _load(row)
    slugs = [{"slug": k[2:], "word": k[2:]} for k in incoming if k.startswith("w:")]
    ids: dict[str, int] = {}
    for i in range(0, len(slugs), 300):
        ids.update({w["slug"]: w["id"] for w in _attach_ids(db, slugs[i:i + 300]) if w["id"]})
    n = 0
    for key, rec in incoming.items():
        wid = ids.get(key[2:]) if key.startswith("w:") else None
        real = f"w:{wid}" if wid else key[:200]
        merged = lp.merge_item(progress.get(real), rec)
        if merged != progress.get(real):
            progress[real] = merged
            n += 1
    if len(progress) > MAX_PATH_ITEMS:
        raise HTTPException(413, {"code": "too_large"})
    if n:
        row.progress = json.dumps(progress, ensure_ascii=False)
    return n
