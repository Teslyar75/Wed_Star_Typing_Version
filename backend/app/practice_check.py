"""Упражнения задания: что показать ученику и как проверить ответ.

Правильность решает сервер: слово и предложение ученик пишет, у глагола — вторую и третью
формы, в уроке отвечает на все упражнения. Произношение оценивает устройство, поэтому такая
оценка в отчёте помечена. Ответы без сети приходят позже и проверяются здесь же.
"""
from __future__ import annotations

import difflib
import re
from typing import Any

from sqlalchemy.orm import Session

from app import english_packs as packs
from app import grammar_data as gdata

PASS = 80
LANGS = ("en", "de", "es", "fr", "it")


def _norm(text: Any) -> str:
    s = str(text or "").replace("’", "'").replace("`", "'").casefold()
    return " ".join(re.sub(r"[^\w' ]+", " ", s).split())


def _same(given: str, wanted: list[str]) -> int:
    """100 — верно. Опечатка даёт меньше зачётного порога, как бы близко ни было."""
    got = _norm(given)
    best = 0
    for w in wanted:
        want = _norm(w)
        if want and got == want:
            return 100
        best = max(best, round(100 * difflib.SequenceMatcher(None, got, want).ratio()))
    return min(best, PASS - 1)


# ------------------------------------------------------------------- уроки
def lesson(lang: str, lesson_id: str) -> tuple[str, list[dict]] | None:
    """Название урока и упражнения: id, type, q, options, answers (правильные), show, why."""
    if lang == "en":
        try:
            data = gdata.lesson(lesson_id)
        except (ValueError, FileNotFoundError):
            return None
        return str(data.get("title") or lesson_id), [
            {"id": str(ex.get("id") or f"e{i}"), "type": str(ex.get("type") or "fill"), "q": str(ex.get("q") or ""),
             "options": [str(o) for o in ex.get("options") or []], "raw": ex, "why": str(ex.get("why") or "")}
            for i, ex in enumerate(data.get("exercises") or [], 1)]
    from app.api_language_learning import _accepted_answers, _engine_or_none

    engine = _engine_or_none(lang)
    data = engine.lesson(lesson_id) if engine else None
    if not data:
        return None
    out = []
    for d in data.get("drills") or []:
        a = d.get("answer") or []
        a = [a] if isinstance(a, str) else [str(x) for x in a]
        typ = str(d.get("type") or "fill")
        out.append({"id": str(d.get("id") or ""), "type": typ, "q": str(d.get("prompt") or ""),
                    "options": [str(o) for o in d.get("options") or []],
                    "answers": _accepted_answers(lang, a, typ), "show": a[0] if a else "",
                    "why": str(d.get("why") or "")})
    return str(data.get("title") or lesson_id), out


def _drill_ok(drill: dict, given: str) -> tuple[bool, str]:
    if "raw" in drill:
        ok, answers = gdata.answer_verdict(drill["raw"], given)
        return bool(ok), answers[0] if answers else ""
    return given.strip() in drill["answers"], drill["show"]


# ------------------------------------------------------------------- слова
def word_row(db: Session, lang: str, item: dict) -> dict | None:
    """Карточка слова: написание, перевод, примеры — из словаря, а не из задания."""
    if lang == "en":
        from app.api_english import VocabWord, _parse_meta

        w = db.get(VocabWord, int(item.get("word_id") or 0))
        if w is None:
            return None
        meta = _parse_meta(w.meta)
        return {"word": w.word, "slug": w.slug or w.word.lower(), "translation": w.translation or meta.get("ru") or "",
                "ipa": meta.get("ipa") or "",
                "sentences": [{"en": s.get("en") or "", "ru": s.get("ru") or ""}
                              for s in meta.get("sentences") or [] if isinstance(s, dict) and s.get("en")]}
    from app.api_language_learning import _serialize, _vocab

    entry = _vocab(lang).get_word(str(item.get("source_id") or ""))
    if entry is None:
        return None
    row = _serialize(entry, lang)
    return {"word": row["word"], "slug": row["slug"], "translation": row["translation"], "ipa": row["ipa"],
            "sentences": [{"en": s["en"], "ru": s["ru"]} for s in row["sentences"]]}


def _forms(raw: str) -> list[str]:
    parts = [x.strip() for x in re.split(r"[/,]", raw or "") if x.strip()]
    return [raw, *parts]


def exercise(db: Session, lang: str, item: dict) -> dict:
    """Что показать ученику. `kind`: word | sentence | verb | lesson | say (только вслух)."""
    typ = str(item.get("type") or "word")
    base = {"key": item["key"], "lang": lang, "label": item.get("label") or "", "translation": item.get("detail") or ""}
    if typ == "grammar":
        found = lesson(lang, str(item.get("source_id") or "")) if item.get("source_id") else None
        if found and found[1]:
            return {**base, "kind": "lesson", "label": found[0], "lesson_id": item.get("source_id"),
                    "drills": [{k: d[k] for k in ("id", "type", "q", "options")} for d in found[1]]}
        return {**base, "kind": "say"}
    if typ == "verb":
        verb = packs.find_verb(str(item.get("source_id") or item.get("label") or ""))
        if verb is None:
            return {**base, "kind": "say"}
        return {**base, "kind": "verb", "label": verb["lemma"], "v2": verb.get("v2") or "", "v3": verb.get("v3") or "",
                "translation": verb.get("ru") or "", "ipa": verb.get("ipa") or "",
                "sentences": [{"en": e.get("en") or "", "ru": e.get("ru") or ""} for e in (verb.get("examples") or [])[:3]]}
    row = word_row(db, lang, item)
    if row is None:
        return {**base, "kind": "say"}
    if typ == "sentence":
        idx = int(item.get("sentence_index") or 0)
        if 0 <= idx < len(row["sentences"]):
            s = row["sentences"][idx]
            return {**base, "kind": "sentence", "label": s["en"], "translation": s["ru"], "word": row["word"]}
        return {**base, "kind": "say"}
    return {**base, "kind": "word", "label": row["word"], "translation": row["translation"] or base["translation"],
            "ipa": row["ipa"], "sentences": row["sentences"][:3]}


def written_word(lang: str, item: dict) -> bool:
    """Слово или предложение, которое ученик пишет: само слово и есть ответ."""
    return item.get("type") in ("word", "warehouse", "sentence") and bool(item.get("word_id") or lang != "en")


def without_answers(ex: dict) -> dict:
    """Упражнение для среза: вопрос без ответа, форм, примеров и транскрипции."""
    out = {**ex, "exam": True}
    if ex["kind"] in ("word", "sentence") and ex.get("translation"):
        out["label"] = ""
    for key in ("v2", "v3", "ipa", "sentences", "word"):
        out.pop(key, None)
    return out


def check(db: Session, lang: str, item: dict, answers: dict[str, str]) -> tuple[int, list[dict]] | None:
    """Оценка 0–100 и разбор по частям; None — проверить этот пункт письменно нельзя."""
    ex = exercise(db, lang, item)
    if ex["kind"] == "lesson":
        _title, drills = lesson(lang, str(item.get("source_id")))
        rows = []
        for d in drills:
            ok, show = _drill_ok(d, str(answers.get(d["id"], "")))
            rows.append({"id": d["id"], "ok": ok, "answer": show, "why": d["why"], "ref": f"{item.get('source_id')}:{d['id']}"})
        return round(100 * sum(r["ok"] for r in rows) / len(rows)), rows
    if ex["kind"] == "verb":
        rows = []
        for form in ("v2", "v3"):
            score = _same(answers.get(form, ""), _forms(ex[form]))
            rows.append({"id": form, "ok": score == 100, "answer": ex[form], "why": ""})
        return (100 if all(r["ok"] for r in rows) else 50 if any(r["ok"] for r in rows) else 0), rows
    if ex["kind"] in ("word", "sentence"):
        score = _same(answers.get("text", ""), [ex["label"]])
        return score, [{"id": "text", "ok": score == 100, "answer": ex["label"], "why": ""}]
    return None


# --------------------------------------------- что можно положить в задание
def valid(lang: str, item: dict) -> bool:
    """Пункт другого языка: слово или урок, которые правда есть в словаре."""
    src = str(item.get("source_id") or "")
    if item["type"] == "grammar":
        return lesson(lang, src) is not None
    return item["type"] == "word" and word_row(None, lang, item) is not None


def _word_item(lang: str, slug: str, word: str, translation: str, wid: int | None = None) -> dict:
    return {"type": "word", "word_id": wid, "source_id": slug[:48], "label": word[:160], "translation": translation[:240]}


def pick(db: Session, lang: str, kind: str, q: str = "", level: str = "", offset: int = 0, limit: int = 40) -> dict:
    """Слова, уроки и глаголы для задания: поиск, уровень, страница."""
    q = q.strip()
    needle = q.casefold()
    if kind == "grammar":
        if lang == "en":
            rows = [(r["id"], r["title"], r.get("en") or "", r.get("level") or "") for r in gdata.all_index()]
        else:
            from app.api_language_learning import _engine_or_none

            engine = _engine_or_none(lang)
            rows = [(r.get("id") or "", r.get("title") or "", r.get("subtitle") or "", r.get("level") or "")
                    for r in (engine.lessons(None) if engine else [])]
        rows = [r for r in rows if (not level or str(r[3]).upper().startswith(level))
                and (not needle or any(needle in str(x).casefold() for x in r))]
        return {"total": len(rows), "items": [
            {"type": "grammar", "word_id": None, "source_id": i, "label": str(title)[:160],
             "translation": " · ".join(x for x in (lv, sub) if x)[:240]}
            for i, title, sub, lv in rows[offset:offset + limit]]}
    if kind == "verb":
        rows = [v for v in packs.all_verbs() if lang == "en" and (not level or str(v.get("cefr") or "").startswith(level))
                and (not needle or needle in v["lemma"] or needle in str(v.get("ru") or "").casefold())]
        return {"total": len(rows), "items": [
            {"type": "verb", "word_id": None, "source_id": v["lemma"], "label": v["lemma"],
             "translation": str(v.get("ru") or "")[:240]} for v in rows[offset:offset + limit]]}
    if lang == "en":
        from sqlalchemy import func

        from app.api_english import VocabWord

        query = db.query(VocabWord)
        if level:
            slugs = [s for lv in packs.available_levels() if lv.startswith(level) for s in packs.cefr_slugs(lv)]
            query = query.filter(VocabWord.slug.in_(slugs))
        if needle:
            like = "%" + needle.replace("\\", "").replace("%", "").replace("_", "") + "%"
            query = query.filter(func.lower(VocabWord.word).like(like) | func.lower(VocabWord.translation).like(like))
        words = query.order_by(func.lower(VocabWord.word) != needle, VocabWord.rank, VocabWord.id)
        return {"total": query.count(), "items": [_word_item("en", w.slug or w.word.lower(), w.word, w.translation or "", w.id)
                                                  for w in words.offset(offset).limit(limit)]}
    from app.api_language_learning import _serialize, _vocab

    source = _vocab(lang)
    if needle:
        found = [e for e in source.search(q) if e and (not level or (e.cefr_level or "").startswith(level))]
        found.sort(key=lambda e: e.lemma.casefold() != needle)
        total, entries = len(found), found[offset:offset + limit]
    else:
        slugs = source.get_slugs_by_cefr(level or "A1")
        total, entries = len(slugs), [e for s in slugs[offset:offset + limit] if (e := source.get_word(s))]
    rows = [_serialize(e, lang) for e in entries]
    return {"total": total, "items": [_word_item(lang, r["slug"], r["word"], r["translation"]) for r in rows]}


def find_words(db: Session, lang: str, words: list[str]) -> dict:
    """Список слов учителя → пункты задания; чего нет в словаре — отдельно."""
    items, missing = [], []
    for raw in dict.fromkeys(w.strip() for w in words if w.strip()):
        if lang == "en":
            from sqlalchemy import func

            from app.api_english import VocabWord

            w = db.query(VocabWord).filter(func.lower(VocabWord.word) == raw.lower()).first()
            hit = _word_item("en", w.slug or w.word.lower(), w.word, w.translation or "", w.id) if w else None
        else:
            from app.api_language_learning import _find_word, _serialize, _vocab

            source = _vocab(lang)
            e = source.get_word(raw.lower()) or _find_word(source, raw)
            r = _serialize(e, lang) if e else None
            hit = _word_item(lang, r["slug"], r["word"], r["translation"]) if r else None
        if hit is None:
            missing.append(raw[:64])
        elif hit not in items:
            items.append(hit)
    return {"items": items, "missing": missing}
