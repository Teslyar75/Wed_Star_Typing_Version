"""Вкладка «Глаголы»: разделы «Знаю» / «Не знаю», фильтры и статусы 12 времён.

Порядок и статусы считает app/lesson_path.py — тот же файл, что в десктопе. Прогресс времён лежит
в path_progress (как у «Пути» и мобильного модуля), раздел глагола — в verb_marks.
У гостя прогресса времён нет: только разделы и оценки.
"""

from __future__ import annotations

import json

from sqlalchemy.orm import Session

from app import course_progress as course
from app import english_packs as packs
from app import lesson_path as lp
from app import word_sort

_rows: tuple[tuple, list[dict]] = ((), [])


def verb_rows() -> list[dict]:
    """Карточки всех глаголов; пересобираются, только когда сменились файлы паков."""
    global _rows
    stamp = tuple(packs._stamp(packs.data_dir() / "verbs" / f"{name}.json") for name in ("irregular", "frequent_1000"))
    if _rows[0] != stamp:
        _rows = (stamp, lp.verb_rows(packs.all_verbs()))
    return _rows[1]


class VerbDeck:
    def __init__(self, db: Session, pilot) -> None:
        from app import api_english as en
        from app.api_integration import PathProgress
        from app.api_path import _load

        self.db, self.pid = db, pilot.id if pilot else 0
        en._ensure_verb_marks_table(db)
        self.places = {r.lemma: r for r in db.query(en.VerbMark).filter_by(pilot_id=self.pid)}
        self.row = db.get(PathProgress, self.pid) if self.pid else None
        self.progress = _load(self.row)
        self.worked = course.worked_keys(db, self.pid, "en", "verb")

    def rec(self, lemma: str) -> dict | None:
        return self.progress.get(f"v:{lemma}")

    def _mark(self, it: dict) -> str:
        return word_sort.mark_of(self.places.get(it["source_id"].lower()))

    def _back(self, it: dict) -> int:
        row = self.places.get(it["source_id"].lower())
        return int(row.returned_at or 0) if row is not None else 0

    def _info(self, it: dict, now: int | None = None) -> dict:
        lemma = it["source_id"]
        return lp.item_status(it, self.rec(lemma), course.verb_key(lemma) in self.worked, self._mark(it), now)

    def _brief(self, it: dict) -> dict:
        return {"lemma": it["label"], **{k: it[k] for k in ("ipa", "ru", "level", "v2", "v3", "irregular", "rank")},
                "mark": self._mark(it), "returned": bool(self._back(it)), "info": self._info(it)}

    def view(self, offset: int, limit: int, **filters) -> dict:
        now = lp.now_ms()
        out = lp.verb_deck(verb_rows(), lambda it: self._info(it, now), self._mark, self._back, **filters)
        items = out.pop("items")
        return {**out, "total": len(items), "offset": offset,
                "items": [self._brief(it) for it in items[offset:offset + limit]]}

    def item(self, verb: dict) -> dict:
        """Карточка глагола со статусами 12 времён (steps)."""
        it = lp.verb_item(verb)
        rec = self.rec(it["source_id"])
        return {**self._brief(it), "wordBest": lp.num((rec or {}).get("wordBest")),
                "steps": [lp.example_status(rec, i) for i in range(lp.TENSES)]}

    # ------------------------------------------------------------------ запись (commit — у вызывающего)
    def _put(self, lemma: str, rec: dict) -> None:
        from app.api_integration import PathProgress

        if self.row is None:
            self.row = PathProgress(pilot_id=self.pid, progress="{}", marks="{}")
            self.db.add(self.row)
        self.progress[f"v:{lemma}"] = rec
        self.row.progress = json.dumps(self.progress, ensure_ascii=False)

    def sort(self, lemma: str, mark: str) -> None:
        self._put(lemma, lp.sort_verb(self.rec(lemma), mark))

    def record(self, lemma: str, step: int | None, *, score: int | None = None, mark: str = "") -> None:
        rec = self.rec(lemma)
        if score is None:
            rec = lp.set_manual(rec, step, mark)
        elif step is None:
            rec = lp.record_word(rec, score)
        else:
            rec = lp.set_manual(lp.record_example(rec, step, score), step, "")   # свежая оценка важнее отметки
        self._put(lemma, rec)
