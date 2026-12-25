"""Предложения из карточек слов для слепой печати («Свой текст» → «Из карточек слов»).

Порт stamina/english/typing_cards.py: те же источники слов и тот же порядок.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app import word_sort
from app.auth_deps import get_optional_pilot
from app.db import get_db
from app.pilots import Pilot

router = APIRouter(prefix="/api/typing-cards", tags=["typing-cards"])

LANGS = ("en", "de", "fr", "es", "it")
SOURCES = ("study", "unknown", "review", "warehouse", "known")
_ENDS = ".!?…"
_CLOSERS = "\"'»”)]"

Word = dict[str, Any]  # slug, word, rank, sents=[(en, ru)]


def clean(sentence: str) -> str:
    """Предложение одной строкой и с точкой на конце — чтобы перевод не съехал на соседнее."""
    s = " ".join(sentence.split())
    if s and s.rstrip(_CLOSERS)[-1:] not in tuple(_ENDS):
        s += "."
    return s


def _groups(marks: dict[str, str], cards: dict[str, tuple[int, str]], wh: dict[str, str],
            lists: list[tuple[str, str, list[str]]]) -> dict[str, list[str]]:
    """Источник → слова. cards: слово → (интервал, срок); wh: слово → полка склада."""
    unknown = [s for s, m in marks.items() if m == "unknown"]
    known = [s for s, m in marks.items() if m == "known"]
    learned = {s for s, (interval, _due) in cards.items() if interval >= 21}
    review = sorted((s for s in cards if marks.get(s) != "known" and s not in learned), key=lambda s: cards[s][1])
    away = [s for s, st in wh.items() if st == "away"]
    shelf = [s for s in dict.fromkeys([*known, *cards]) if (marks.get(s) == "known" or s in learned)
             and wh.get(s, "") not in ("away", "done", "set")]
    out = {"study": list(dict.fromkeys(unknown + review + away)), "unknown": unknown, "review": review,
           "warehouse": shelf, "known": known}
    for list_id, _name, slugs in lists:
        out[f"list:{list_id}"] = list(slugs)
    return out


def _english(db: Session, pid: int):
    from app import api_english as en

    marks: dict[str, str] = {}
    cards: dict[str, tuple[int, str]] = {}
    wh: dict[str, str] = {}
    for c, slug, word in (
        db.query(en.CardProgress, en.VocabWord.slug, en.VocabWord.word)
        .join(en.VocabWord, en.VocabWord.id == en.CardProgress.word_id)
        .filter(en.CardProgress.pilot_id == pid).order_by(en.CardProgress.id).all()
    ):
        s = slug or word
        marks[s] = word_sort.mark_of(c)
        # строка появляется и от одной отметки, поэтому карточка — та, что повторялась или ждёт проверки
        if c.reps or c.interval or (not marks[s] and not c.returned_at and not c.wh_state):
            cards[s] = (int(c.interval or 0), c.due.isoformat() if c.due else "")
        if c.wh_state:
            wh[s] = c.wh_state
    items: dict[int, list[str]] = {}
    for list_id, slug, word in (
        db.query(en.EnglishListItem.list_id, en.VocabWord.slug, en.VocabWord.word)
        .join(en.VocabWord, en.VocabWord.id == en.EnglishListItem.word_id)
        .join(en.EnglishList, en.EnglishList.id == en.EnglishListItem.list_id)
        .filter(en.EnglishList.pilot_id == pid).order_by(en.EnglishListItem.id).all()
    ):
        items.setdefault(list_id, []).append(slug or word)
    lists = [(str(l.id), l.name, items.get(l.id, []))
             for l in db.query(en.EnglishList).filter_by(pilot_id=pid).order_by(en.EnglishList.id).all()]

    def words(slugs: set[str]) -> dict[str, Word]:
        out: dict[str, Word] = {}
        todo = sorted(slugs)
        for i in range(0, len(todo), 500):
            for w in db.query(en.VocabWord).filter(en.VocabWord.slug.in_(todo[i:i + 500])).all():
                sents = [(s["en"], s["ru"]) for s in en._card_sents(w)]
                if sents:
                    out[w.slug] = {"slug": w.slug, "word": w.word, "rank": w.rank or 0, "sents": sents}
        return out

    return marks, cards, wh, lists, words


def _plugin(db: Session, pid: int, code: str):
    from app.api_language_learning import _vocab
    from app.language_progress import load_progress, sort_rows

    data = load_progress(db, pid, code).data
    source = _vocab(code)
    marks = {s: word_sort.mark_of(r) for s, r in sort_rows(db, pid, code).items()}
    cards = {str(s): (int(c.get("interval") or 0), str(c.get("due_date") or ""))
             for s, c in (data.get("cards") or {}).items() if isinstance(c, dict)}
    wh = {str(s): str(i["wh_state"]) for s, i in (data.get("words") or {}).items()
          if isinstance(i, dict) and i.get("wh_state")}
    lists = [(str(l.get("id") or ""), str(l.get("name") or ""), [str(s) for s in l.get("slugs") or [] if s])
             for l in data.get("lists") or [] if isinstance(l, dict)]

    def words(slugs: set[str]) -> dict[str, Word]:
        out: dict[str, Word] = {}
        for slug in slugs:
            entry = source.get_word(slug)
            sents = [(ex.text, ex.translation or "") for ex in (entry.examples or []) if ex.text] if entry else []
            if sents:
                out[slug] = {"slug": slug, "word": entry.lemma, "rank": int(entry.frequency_rank or 0), "sents": sents[:5]}
        return out

    return marks, cards, wh, lists, words


def _lesson(db: Session, pilot: Pilot | None, code: str, level: str, n: int) -> tuple[dict | None, list[Word]]:
    """Урок «Пути», на котором стоит пилот, и его слова с примерами (typing_cards.lesson_words десктопа).

    Место в «Пути» браузер присылает сам; без него — первый непройденный урок первого уровня."""
    from app import api_path as path
    from app import english_packs as packs

    try:
        levels = path._levels(code)
        if not levels:
            return None, []
        if level not in levels or not path._gate(db, pilot, code, level)["unlocked"]:
            level, n = levels[0], 0
        lessons = path.lessons_of(db, code, level)
    except HTTPException:                 # у языка нет материалов
        return None, []
    if not lessons:
        return None, []
    if not 1 <= n <= len(lessons):
        n = max(0, path._Pilot(db, pilot, code, lessons).view.level()["next"]) + 1
    lesson = lessons[n - 1]
    out: list[Word] = []
    seen: set[str] = set()
    for block in lesson["blocks"]:
        for it in block["items"]:
            if it["key"] in seen or it["kind"] == "grammar":
                continue
            seen.add(it["key"])
            examples = it["examples"]
            if it["kind"] == "verb":
                verb = packs.find_verb(it["source_id"]) or {"lemma": it["source_id"]}
                examples = [t["example"] for t in packs.verb_tenses(verb)]
            sents = [(x["en"], x.get("ru") or "") for x in examples if x.get("en")]
            if sents:
                out.append({"slug": it.get("slug") or it["key"], "word": it["label"], "rank": 0, "sents": sents})
    return {**path._topic(lesson), "level": level, "count": len(out)}, out


def _rows(words: list[Word], per_word: int) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for w in words:
        for text, ru in w["sents"][:per_word]:
            en = clean(text)
            if en and en not in seen:
                seen.add(en)
                out.append({"slug": w["slug"], "word": w["word"], "en": en, "ru": " ".join(ru.split()), "tr_lang": "ru"})
    return out


@router.get("/{code}")
def typing_cards(
    code: str,
    source: str = "study",
    level: str = Query("", max_length=8),
    n: int = Query(0, ge=0),
    per_word: int = Query(1, ge=1, le=5),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    pilot: Pilot | None = Depends(get_optional_pilot),
) -> dict[str, Any]:
    """Источники слов со счётчиками и страница предложений выбранного источника."""
    if code not in LANGS:
        raise HTTPException(404, "unknown language")
    pid = pilot.id if pilot else 0
    marks, cards, wh, lists, words_of = _english(db, pid) if code == "en" else _plugin(db, pid, code)
    groups = _groups(marks, cards, wh, lists)
    lesson, lesson_words = _lesson(db, pilot, code, level, n)
    if source not in groups and not (source == "lesson" and lesson_words):
        source = "study"
    load: Callable[[set[str]], dict[str, Word]] = words_of
    have = load({s for slugs in groups.values() for s in slugs})
    names = {f"list:{i}": name for i, name, _s in lists}
    chosen = lesson_words if source == "lesson" else [have[s] for s in groups[source] if s in have]
    if source in ("unknown", "known", "warehouse"):
        chosen.sort(key=lambda w: (w["rank"] or 10**9, w["word"].lower()))
    rows = _rows(chosen, per_word)
    return {
        "lang": code,
        "source": source,
        "lesson": lesson if lesson_words else None,
        "sources": [{"id": sid, "name": names.get(sid, ""), "count": sum(1 for s in slugs if s in have)}
                    for sid, slugs in groups.items()],
        "total": len(rows),
        "offset": offset,
        "items": rows[offset:offset + limit],
    }
