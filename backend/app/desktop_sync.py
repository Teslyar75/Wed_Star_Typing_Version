"""Прогресс пилота одним документом для обмена с десктопом (app/api_integration.py).

`collect` отдаёт состояние сервера, `apply` принимает изменения. Формат — см.
docs/web/INTEGRATION.md. Правила `apply`: оценки и опыт только растут, «знаю»
снимается лишь по явному `unmark`, строки не удаляются. Повтор того же запроса
ничего не меняет.
"""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from app import word_sort
from app.stpilot import _date, _epoch, _is_lab_slug, _r4, _ts, _word_ids

LANGS = ("de", "es", "fr", "it")
MAX_RUNS = 500  # столько забегов хранит десктоп (stamina/storage.py)


def _empty() -> dict[str, Any]:
    return {"known": [], "not_known": [], "unsure": [], "back": {}, "tr": {}, "cards": {}, "lists": [], "done": {},
            "scores": {}, "marks": {}, "marks_back": {}, "phrasal": [], "phrasal_reps": {}, "wf": [], "wf_reps": {}, "grammar": [], "xp": 0}


def _collect_mark(out: dict[str, Any], row, slug: str) -> None:
    """Раздел быстрой сортировки: «Знаю», «Не знаю» или время возврата в основной список."""
    mark = word_sort.mark_of(row)
    out["known" if mark == "known" else "not_known"].append(slug)
    if mark == "unknown":
        out["unsure"].append(slug)
    elif not mark and row.returned_at:
        out["back"][slug] = int(row.returned_at)


def _apply_back(row, at: int) -> int:
    if word_sort.mark_of(row) or int(at) <= int(row.returned_at or 0):
        return 0
    row.returned_at = int(at)
    return 1


def _verb_scores(scores: dict[str, int]) -> dict[str, int]:
    """Оценки глаголов под одним ключом: «go:4» старых версий десктопа — то же, что «go:past_simple»."""
    from app.english_packs import VERB_TENSES

    out: dict[str, int] = {}
    for key, v in scores.items():
        lemma, _, t = key.rpartition(":")
        if t.isdigit() and int(t) < len(VERB_TENSES):
            key = f"{lemma}:{VERB_TENSES[int(t)][0]}"
        out[key] = max(out.get(key, 0), int(v or 0))
    return out


def _run_key(run: dict) -> tuple:
    return (str(run.get("mode") or ""), int(run.get("chars") or 0), int(run.get("typed") or 0),
            int(run.get("errors") or 0), _r4(run.get("cpm")), _r4(run.get("elapsed")))


def _lessons(db: Session, pid: int, lang: str) -> list[str]:
    from app import course_progress as course

    return sorted(k.split(":", 1)[1] for k in course.worked_keys(db, pid, lang, "lesson") if ":" in k)


def _english_settings(db: Session, pid: int):
    from app.api_english import EnglishSettings

    row = db.query(EnglishSettings).filter_by(pilot_id=pid).first()
    try:
        data = json.loads(row.data or "{}") if row else {}
    except ValueError:
        data = {}
    return row, data if isinstance(data, dict) else {}


def _collect_english(db: Session, pid: int) -> dict[str, Any]:
    from app import api_english as en

    out = _empty()
    rows = (db.query(en.CardProgress, en.VocabWord.slug, en.VocabWord.word)
            .join(en.VocabWord, en.VocabWord.id == en.CardProgress.word_id)
            .filter(en.CardProgress.pilot_id == pid).all())
    for c, slug, word in rows:
        s = slug or word
        _collect_mark(out, c, s)
        if c.my_tr:
            out["tr"][s] = c.my_tr
        if c.reps or c.interval:
            out["cards"][s] = {"ef": float(c.ease or 2.5), "interval": int(c.interval or 0),
                               "reps": int(c.reps or 0), "due": c.due.isoformat() if c.due else ""}
        if c.wh_state == "done":
            out["done"][s] = {"stars": int(c.wh_stars or 0), "avg": float(c.wh_avg or 0)}
        out["xp"] += int(c.english_xp or 0)
    items: dict[int, list[str]] = {}
    for list_id, slug, word in (
        db.query(en.EnglishListItem.list_id, en.VocabWord.slug, en.VocabWord.word)
        .join(en.VocabWord, en.VocabWord.id == en.EnglishListItem.word_id)
        .join(en.EnglishList, en.EnglishList.id == en.EnglishListItem.list_id)
        .filter(en.EnglishList.pilot_id == pid).order_by(en.EnglishListItem.id).all()
    ):
        items.setdefault(list_id, []).append(slug or word)
    for l in db.query(en.EnglishList).filter_by(pilot_id=pid).order_by(en.EnglishList.id).all():
        out["lists"].append({"name": l.name, "fav": l.kind == "favorite", "slugs": items.get(l.id, [])})
    out["scores"] = _verb_scores({r.score_key: int(r.best_score or 0)
                                  for r in db.query(en.VerbScore).filter_by(pilot_id=pid).all()})
    out["marks"] = en._get_verb_marks_map(db, pid)
    out["marks_back"] = {r.lemma: int(r.returned_at) for r in db.query(en.VerbMark).filter_by(pilot_id=pid)
                         if r.returned_at and not r.mark}
    out["phrasal"] = en._get_phrasal_known_ids(db, pid)
    out["phrasal_reps"] = en._get_phrasal_reps(db, pid)
    _row, settings = _english_settings(db, pid)
    if isinstance(settings.get("wf_known"), list):
        out["wf"] = [str(x) for x in settings["wf_known"]]
    if isinstance(settings.get("wf_reps"), dict):
        out["wf_reps"] = {str(k): int(v or 0) for k, v in settings["wf_reps"].items()}
    out["grammar"] = _lessons(db, pid, "en")
    return out


def _collect_language(db: Session, pid: int, lang: str) -> dict[str, Any]:
    from app.language_progress import LanguageWordProgress, load_progress

    out = _empty()
    for row in db.query(LanguageWordProgress).filter_by(pilot_id=pid, language=lang).all():
        _collect_mark(out, row, row.slug)
    data = load_progress(db, pid, lang).data
    for slug, item in data["words"].items():
        if item.get("tr"):
            out["tr"][slug] = str(item["tr"])
        if item.get("wh_state") == "done":
            out["done"][slug] = {"stars": int(item.get("wh_stars") or 0), "avg": 0.0}
    for slug, c in (data.get("cards") or {}).items():
        if isinstance(c, dict) and (c.get("repetitions") or c.get("interval")):
            out["cards"][slug] = {"ef": float(c.get("ease_factor") or 2.5), "interval": int(c.get("interval") or 0),
                                  "reps": int(c.get("repetitions") or 0), "due": str(c.get("due_date") or "")}
    out["lists"] = [{"name": str(l.get("name") or ""), "fav": l.get("id") == "favorites",
                     "slugs": [s for s in l.get("slugs") or [] if isinstance(s, str)]}
                    for l in data.get("lists") or [] if isinstance(l, dict)]
    out["grammar"] = _lessons(db, pid, lang)
    out["xp"] = int((data.get("xp") or {}).get("total") or 0)
    return out


def collect(db: Session, pilot) -> dict[str, Any]:
    from app.api_missions import DrillProgress, PilotKeyStat
    from app.sessions import TypingSession

    from app.api_path import export_progress

    pid = pilot.id
    langs = {"en": _collect_english(db, pid)}
    for lang in LANGS:
        langs[lang] = _collect_language(db, pid, lang)
    runs = (db.query(TypingSession).filter_by(pilot_id=pid)
            .order_by(TypingSession.id.desc()).limit(MAX_RUNS).all())
    return {
        "v": 1, "callsign": pilot.callsign, "xp": int(pilot.xp or 0), "skin": pilot.skin or "spaceship",
        "langs": langs, "path": export_progress(db, pid),
        "missions": {d.mission_id: int(d.best_stars or 0)
                     for d in db.query(DrillProgress).filter_by(pilot_id=pid).all()},
        "keys": {k.key: [int(k.hits or 0), int(k.errors or 0)]
                 for k in db.query(PilotKeyStat).filter_by(pilot_id=pid).all()},
        "runs": [{"chars": s.chars, "typed": s.typed, "errors": s.errors, "elapsed": s.elapsed, "cpm": s.cpm,
                  "acc": s.acc, "rhythm": s.rhythm, "best_streak": s.best_streak, "mode": s.mode,
                  "ts": _epoch(s.created_at) or 0} for s in reversed(runs)],
    }


# --------------------------------------------------------------------- приём
def _mark_worked(db: Session, pid: int, lang: str, kind: str, keys: set[str]) -> int:
    from app import course_progress as course

    have = {r.item_key: r for r in db.query(course.CourseItemProgress).filter_by(
        pilot_id=pid, language=lang, kind=kind).all()}
    n = 0
    for key in sorted(k[:200] for k in keys):
        row = have.get(key)
        if row is None:
            row = course.CourseItemProgress(pilot_id=pid, language=lang, kind=kind, item_key=key,
                                            progress=0, total=1, attempts=0, worked=False)
            db.add(row)
            have[key] = row
        if not row.worked:
            row.progress, row.worked = max(int(row.progress or 0), int(row.total or 1)), True
            n += 1
    return n


def _slug_ids(db: Session, slugs: set[str]) -> dict[str, int]:
    """slug → id; слова, которого нет в словаре, добавляются как своё (служебные id — нет)."""
    from app.api_english import VocabWord

    slugs = {s for s in slugs if isinstance(s, str) and s.strip()}
    lab = {s for s in slugs if _is_lab_slug(s)}
    ids = _word_ids(db, slugs - lab, {"words_added_to_vocab": 0})
    if lab:
        ids.update({s: i for i, s in db.query(VocabWord.id, VocabWord.slug).filter(VocabWord.slug.in_(lab)).all()})
    return ids


def _apply_english(db: Session, pid: int, d) -> int:
    from app import api_english as en
    from app import course_progress as course

    n = 0
    slugs = set(d.known) | set(d.tr) | set(d.cards) | set(d.done) | set(d.unsure) | set(d.back)
    for l in d.lists:
        slugs |= {s for s in l.get("slugs") or [] if isinstance(s, str)}
    ids = _slug_ids(db, slugs | set(d.unsure_off))
    # Снять отметку можно только у слова, которое сервер уже знает.
    ids_un = {s: i for i, s in db.query(en.VocabWord.id, en.VocabWord.slug)
              .filter(en.VocabWord.slug.in_(set(d.unmark))).all()} if d.unmark else {}
    cards = {c.word_id: c for c in db.query(en.CardProgress).filter_by(pilot_id=pid).all()}

    def card(slug: str):
        wid = ids.get(slug)
        if wid is None:
            return None
        if wid not in cards:
            cards[wid] = en.CardProgress(
                pilot_id=pid, word_id=wid, ease=2.5, interval=0, reps=0, due=date.today(), bin="inbox",
                english_xp=0, known=0, my_tr="", mark="", wh_state="", wh_runs=0, wh_goal=2, wh_stars=0,
                wh_avg=0.0, wh_q="", wh_run="")
            db.add(cards[wid])
        return cards[wid]

    for slug in d.known:
        c = card(slug)
        if c is not None and word_sort.mark_of(c) != "known":
            word_sort.place(c, "known")
            if (c.wh_state or "") not in ("away", "done"):
                c.wh_state = "shelf"
            n += 1
    for slug, wid in ids_un.items():
        c = cards.get(wid)
        if c is not None and word_sort.mark_of(c) == "known":
            word_sort.place(c, "")
            if c.wh_state == "shelf":
                c.wh_state = ""
            n += 1
    for slug in d.unsure:
        c = card(slug)
        if c is not None and word_sort.mark_of(c) != "unknown":
            word_sort.place(c, "unknown")
            n += 1
    for slug in d.unsure_off:
        c = card(slug) if slug in ids else None
        if c is not None and word_sort.mark_of(c) == "unknown":
            word_sort.place(c, "")
            n += 1
    for slug, at in d.back.items():
        c = card(slug)
        n += _apply_back(c, at) if c is not None else 0
    for slug, text in d.tr.items():
        c = card(slug)
        if c is not None and text.strip():
            c.my_tr = text.strip()[:256]
            n += 1
    for slug, v in d.cards.items():
        c = card(slug)
        if c is None:
            continue
        c.ease, c.interval = float(v.get("ef") or 2.5), int(v.get("interval") or 0)
        c.reps, c.due = int(v.get("reps") or 0), _date(v.get("due"))
        if c.interval >= 21:
            c.bin = "learned"
        n += 1
    for slug, v in d.done.items():
        c = card(slug)
        if c is not None:
            c.wh_state = "done"
            c.wh_stars = max(int(c.wh_stars or 0), int(v.get("stars") or 0))
            c.wh_avg = max(float(c.wh_avg or 0), float(v.get("avg") or 0))
            n += 1
    db.flush()
    for l in d.lists:
        kind = "favorite" if l.get("fav") else "custom"
        name = str(l.get("name") or "")[:128]
        q = db.query(en.EnglishList).filter_by(pilot_id=pid, kind=kind)
        row = q.first() if kind == "favorite" else q.filter_by(name=name).first()
        if row is None:
            row = en.EnglishList(pilot_id=pid, name=name, kind=kind)
            db.add(row)
            db.flush()
        have = {w for (w,) in db.query(en.EnglishListItem.word_id).filter_by(list_id=row.id).all()}
        for s in l.get("slugs") or []:
            if s in ids and ids[s] not in have:
                db.add(en.EnglishListItem(list_id=row.id, word_id=ids[s]))
                have.add(ids[s])
                n += 1
    now = datetime.utcnow()
    if d.marks or d.marks_back:
        en._ensure_verb_marks_table(db)
        have = {r.lemma: r for r in db.query(en.VerbMark).filter_by(pilot_id=pid).all()}
        for lemma, mark in d.marks.items():
            lemma = lemma.strip().lower()[:64]
            row = have.get(lemma)
            if not lemma or mark not in en.VERB_MARKS_ALLOWED or (row.mark if row else "") == mark:
                continue
            if row is None:
                row = have[lemma] = en.VerbMark(pilot_id=pid, lemma=lemma, mark="", returned_at=0)
                db.add(row)
            word_sort.place(row, mark)
            row.updated_at = datetime.utcnow()
            n += 1
        for lemma, at in d.marks_back.items():
            lemma = lemma.strip().lower()[:64]
            row = have.get(lemma)
            if row is None and lemma:
                row = have[lemma] = en.VerbMark(pilot_id=pid, lemma=lemma, mark="", returned_at=0)
                db.add(row)
            if row is not None and not row.mark and int(at) > 0:
                # Время десктопа точнее, чем момент, когда сервер принял снятую отметку.
                was, row.returned_at = int(row.returned_at or 0), int(at) if lemma in d.marks else max(
                    int(row.returned_at or 0), int(at))
                n += int(row.returned_at != was)
    if d.scores:
        have_sc = {r.score_key: r for r in db.query(en.VerbScore).filter_by(pilot_id=pid).all()}
        for key, score in _verb_scores(d.scores).items():
            score = max(0, min(100, int(score)))
            row = have_sc.get(key[:128])
            if row is None:
                db.add(en.VerbScore(pilot_id=pid, score_key=key[:128], best_score=score))
                n += 1
            elif score > int(row.best_score or 0):
                row.best_score, row.updated_at = score, now
                n += 1
        _mark_worked(db, pid, "en", "verb",
                     {course.verb_key(k.split(":", 1)[0]) for k, v in d.scores.items() if v >= 80})
    if d.phrasal or d.phrasal_unmark:
        have_ph = {r.entry_id: r for r in db.query(en.PhrasalKnown).filter_by(pilot_id=pid).all()}
        for e in set(d.phrasal) - set(have_ph):
            db.add(en.PhrasalKnown(pilot_id=pid, entry_id=e[:128]))
            n += 1
        for e in set(d.phrasal_unmark) & set(have_ph) - set(d.phrasal):
            db.delete(have_ph[e])
            n += 1
    if d.phrasal_reps:
        have_rep = {r.entry_id: r for r in db.query(en.PhrasalRep).filter_by(pilot_id=pid).all()}
        for e, cnt in d.phrasal_reps.items():
            row = have_rep.get(e[:128])
            if row is None:
                db.add(en.PhrasalRep(pilot_id=pid, entry_id=e[:128], count=max(0, int(cnt))))
                n += 1
            elif cnt > int(row.count or 0):
                row.count, row.updated_at = int(cnt), now
                n += 1
    if d.wf or d.wf_unmark or d.wf_reps:
        row, data = _english_settings(db, pid)
        known = {str(x) for x in data.get("wf_known") or []} if isinstance(data.get("wf_known"), list) else set()
        data["wf_known"] = sorted((known | set(d.wf)) - (set(d.wf_unmark) - set(d.wf)))
        reps = dict(data.get("wf_reps") or {}) if isinstance(data.get("wf_reps"), dict) else {}
        for e, cnt in d.wf_reps.items():
            reps[e] = max(int(reps.get(e) or 0), int(cnt))
        data["wf_reps"] = reps
        if row is None:
            row = en.EnglishSettings(pilot_id=pid, data="{}")
            db.add(row)
        row.data = json.dumps(data, ensure_ascii=False)
        n += 1
    if d.grammar:
        n += _mark_worked(db, pid, "en", "lesson", {course.lesson_key(x) for x in d.grammar})
    # Опыт английского в вебе — сумма english_xp карточек (как в app/stpilot.py).
    rows = sorted(cards.values(), key=lambda c: -(c.reps or 0))
    add = d.xp - sum(int(c.english_xp or 0) for c in rows)
    if add > 0 and rows:
        share, rest = divmod(add, len(rows))
        for i, c in enumerate(rows):
            c.english_xp = int(c.english_xp or 0) + share + (1 if i < rest else 0)
        n += 1
    return n


def _apply_language(db: Session, pid: int, lang: str, d) -> int:
    from app import course_progress as course
    from app.language_progress import LanguageProgressRow, LanguageWordProgress, load_progress

    n = 0
    data = load_progress(db, pid, lang).data
    rows = {r.slug: r for r in db.query(LanguageWordProgress).filter_by(pilot_id=pid, language=lang).all()}
    words = data["words"]

    def word(slug: str):
        if slug not in rows:
            rows[slug] = LanguageWordProgress(pilot_id=pid, language=lang, slug=slug[:256], known=False,
                                              mark="", returned_at=0)
            db.add(rows[slug])
        return rows[slug]

    for slug in d.known:
        row = word(slug)
        if word_sort.mark_of(row) != "known":
            word_sort.place(row, "known")
            item = words.setdefault(slug, {})
            item["known"] = True
            item.setdefault("known_at", date.today().isoformat())
            if item.get("wh_state") not in ("away", "done"):
                item["wh_state"] = "shelf"
            n += 1
    for slug in set(d.unmark) - set(d.known):
        row = rows.get(slug)
        if row is not None and row.known:
            word_sort.place(row, "")
            words.pop(slug, None)
            n += 1
    for slug in d.unsure:
        if word_sort.mark_of(word(slug)) != "unknown":
            word_sort.place(rows[slug], "unknown")
            words.pop(slug, None)
            n += 1
    for slug in d.unsure_off:
        if word_sort.mark_of(rows.get(slug)) == "unknown":
            word_sort.place(rows[slug], "")
            n += 1
    for slug, at in d.back.items():
        n += _apply_back(word(slug), at)
    for slug, text in d.tr.items():
        if slug in words and text.strip():
            words[slug]["tr"] = text.strip()[:256]
            n += 1
    for slug, v in d.done.items():
        if slug in words:
            words[slug]["wh_state"] = "done"
            words[slug]["wh_stars"] = max(int(words[slug].get("wh_stars") or 0), int(v.get("stars") or 0))
            n += 1
    for slug, v in d.cards.items():
        old = data["cards"].get(slug) if isinstance(data["cards"].get(slug), dict) else {}
        data["cards"][slug] = {
            **old, "interval": int(v.get("interval") or 0), "ease_factor": float(v.get("ef") or 2.5),
            "repetitions": int(v.get("reps") or 0), "due_date": _date(v.get("due")).isoformat(),
            "last_review": old.get("last_review")}
        n += 1
    for l in d.lists:
        fav, name = bool(l.get("fav")), str(l.get("name") or "")[:128]
        mine = next((x for x in data["lists"] if isinstance(x, dict) and (
            x.get("id") == "favorites" if fav else x.get("id") != "favorites" and x.get("name") == name)), None)
        if mine is None:
            mine = {"id": "favorites" if fav else f"l{int(datetime.now().timestamp() * 1000) + n}", "name": name,
                    "slugs": [], "created": date.today().isoformat()}
            data["lists"].append(mine)
        have = mine.setdefault("slugs", [])
        for s in l.get("slugs") or []:
            if isinstance(s, str) and s not in have:
                have.append(s)
                n += 1
    if d.grammar:
        n += _mark_worked(db, pid, lang, "lesson", {course.lesson_key(x) for x in d.grammar})
    xp = data["xp"]
    if d.xp > int(xp.get("total") or 0):
        xp["total"] = d.xp
        n += 1
    if n:
        row = db.query(LanguageProgressRow).filter_by(pilot_id=pid, language=lang).first()
        if row is None:
            row = LanguageProgressRow(pilot_id=pid, language=lang, data="{}")
            db.add(row)
        row.data = json.dumps(data, ensure_ascii=False)
    return n


def apply(db: Session, pilot, body) -> dict[str, int]:
    from app.api_missions import DrillProgress, PilotKeyStat
    from app.sessions import TypingSession

    pid = pilot.id
    report: dict[str, int] = {}
    pilot.xp = max(int(pilot.xp or 0), body.xp)
    for lang, delta in body.langs.items():
        report[lang] = _apply_english(db, pid, delta) if lang == "en" else _apply_language(db, pid, lang, delta)
    if body.path:
        from app.api_path import import_progress

        report["path"] = import_progress(db, pid, body.path)
    if body.missions:
        have = {r.mission_id: r for r in db.query(DrillProgress).filter_by(pilot_id=pid).all()}
        for mid, stars in body.missions.items():
            row = have.get(mid[:64])
            if row is None:
                row = have[mid[:64]] = DrillProgress(pilot_id=pid, mission_id=mid[:64], best_stars=0, attempts=1)
                db.add(row)
            row.best_stars = max(int(row.best_stars or 0), max(0, int(stars)))
    if body.keys:
        have_k = {r.key: r for r in db.query(PilotKeyStat).filter_by(pilot_id=pid).all()}
        for ch, v in body.keys.items():
            if not ch or len(ch) > 8 or len(v) != 2:
                continue
            row = have_k.get(ch)
            if row is None:
                row = have_k[ch] = PilotKeyStat(pilot_id=pid, key=ch, hits=0, errors=0)
                db.add(row)
            row.hits, row.errors = max(int(row.hits or 0), int(v[0])), max(int(row.errors or 0), int(v[1]))
    added = 0
    if body.runs:
        have_r = {_run_key({c: getattr(s, c) for c in ("mode", "chars", "typed", "errors", "cpm", "elapsed")})
                  for s in db.query(TypingSession).filter_by(pilot_id=pid).all()}
        for r in body.runs:
            r = {**r, "mode": str(r.get("mode") or "cargo")[:32]}
            key = _run_key(r)
            if key in have_r:
                continue
            have_r.add(key)
            mid = str(r.get("mission") or "")
            row = TypingSession(
                pilot_id=pid, text_id=None, mode=r["mode"], lang=(mid.split("-")[0] if "-" in mid else "en")[:16],
                chars=int(r.get("chars") or 0), typed=int(r.get("typed") or 0), errors=int(r.get("errors") or 0),
                elapsed=float(r.get("elapsed") or 0), cpm=float(r.get("cpm") or 0), acc=float(r.get("acc") or 0),
                rhythm=float(r.get("rhythm") or 0), best_streak=int(r.get("best_streak") or 0))
            ts = _ts(r.get("ts"))
            if ts:
                row.created_at = ts
            db.add(row)
            added += 1
    report["runs"] = added
    return report
