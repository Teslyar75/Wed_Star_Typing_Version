"""Снять дамп КОНТЕНТА сервиса в docs/web/dump/.

Только справочники: слова, переводы, предложения, тексты и их выравненные пары.
Личные таблицы (прогресс, аккаунты, сессии) не попадают в дамп ПО ПОСТРОЕНИЮ:
список разрешённых таблиц явный, а не «всё, кроме».

    python tools/dump_content.py            # снять и сжать
    python tools/dump_content.py --check    # только проверить, что личных нет

Решение и правила — docs/web/CONTENT_DUMP.md.
"""

from __future__ import annotations

import argparse
import datetime
import gzip
import io
import os
import sqlite3
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
ROOT = BACKEND.parent

# Источник по умолчанию — та база, где реально лежит наполненный контент.
# В этом клоне (`stw-vim`) `star_typing_web.db` почти пустая: контент наполнялся
# в клоне `web_star_typing`. Где он лежит — заранее не угадать, поэтому:
#   1) CONTENT_DB_SRC из окружения (самый надёжный способ);
#   2) несколько ожидаемых мест рядом с этим клоном;
#   3) своя база.
# Выбранный источник печатается всегда — молчаливый пустой дамп недопустим.

def _candidates() -> list[Path]:
    here = BACKEND / "star_typing_web.db"
    roots = [ROOT.parent, ROOT.parent / "Star_Typing", ROOT]
    out: list[Path] = []
    env = os.environ.get("CONTENT_DB_SRC")
    if env:
        out.append(Path(env))
    for r in roots:
        out.append(r / "web_star_typing" / "backend" / "star_typing_web.db")
    out.append(here)
    return out


def _words(path: Path) -> int:
    """Сколько слов в базе (0 — пустая или это не та база)."""
    try:
        if not path.is_file():
            return 0
        con = sqlite3.connect(str(path))
        try:
            return int(con.execute("SELECT COUNT(*) FROM vocab_words").fetchone()[0])
        finally:
            con.close()
    except sqlite3.Error:
        return 0


def _pick_src() -> tuple[Path, int]:
    """Первая база, где есть слова; если таких нет — своя (и это будет видно)."""
    cands = _candidates()
    for cand in cands:
        n = _words(cand)
        if n:
            return cand, n
    own = BACKEND / "star_typing_web.db"
    return own, _words(own)


DEFAULT_SRC, DEFAULT_WORDS = _pick_src()
OUT_DIR = ROOT / "docs" / "web" / "dump"
OUT = OUT_DIR / "content_dump.sql.gz"

# Разрешённые таблицы контента. Всё, чего здесь нет, в дамп не попадает.
CONTENT = ("vocab_words", "texts", "paragraphs", "sentences", "segments", "translations")

# Явный сторож: эти таблицы личные при любых обстоятельствах.
PERSONAL = {
    "pilots", "card_progress", "english_settings", "english_lists", "english_list_items",
    "english_review_log", "english_speech_attempts", "language_progress",
    "language_word_progress", "practice_tasks", "practice_reps", "practice_task_events",
    "typing_sessions", "speed_results", "pilot_texts", "pilot_docs", "pilot_doc_versions",
    "pilot_key_stats", "pilot_portal", "pilot_radio_favs", "pilot_import_log",
    "comm_messages", "comm_read", "orion_messages", "orion_agents", "orion_audit",
    "orion_prefs", "orion_proposals", "orion_roles", "orion_settings", "orion_tasks",
    "lounge_scores", "portal_results", "portal_state", "mission_claims",
    "drill_progress", "teacher_groups", "teacher_group_members", "course_item_progress",
    "accounts", "account_identities", "account_sessions", "account_pilots",
    "account_link_codes", "account_audit", "pilot_achievements", "pilot_summary",
}


def quote(v) -> str:
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


def dump(src: Path) -> tuple[str, dict[str, int]]:
    con = sqlite3.connect(str(src))
    cur = con.cursor()
    have = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    tables = [t for t in CONTENT if t in have]
    missing = [t for t in CONTENT if t not in have]

    lines = [
        "-- Star Typing: дамп КОНТЕНТА сервиса (слова, предложения, тексты, переводы)",
        "-- Источник: %s" % src,
        "-- Снят: %s" % datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "-- Таблицы: %s" % ", ".join(tables),
        "-- ЛИЧНЫЕ ДАННЫЕ (прогресс, аккаунты, сессии) В ДАМП НЕ ВХОДЯТ.",
        "-- Правила и развёртывание: docs/web/CONTENT_DUMP.md",
        "",
        "PRAGMA foreign_keys=OFF;",
        "BEGIN TRANSACTION;",
    ]
    counts: dict[str, int] = {}
    for t in tables:
        create = cur.execute("SELECT sql FROM sqlite_master WHERE name=?", (t,)).fetchone()[0]
        lines += ["", "-- ---- %s" % t, "%s;" % create]
        cols = None
        n = 0
        for row in cur.execute('SELECT * FROM "%s"' % t):
            if cols is None:
                cols = [d[0] for d in cur.description]
            lines.append('INSERT INTO "%s" (%s) VALUES (%s);' % (
                t,
                ", ".join('"%s"' % c for c in cols),
                ", ".join(quote(v) for v in row),
            ))
            n += 1
        counts[t] = n
    lines += ["", "COMMIT;"]
    if missing:
        lines.append("-- НЕ НАЙДЕНЫ в источнике: %s" % ", ".join(missing))
    con.close()
    return "\n".join(lines) + "\n", counts


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Дамп контента Star Typing")
    ap.add_argument("--src", default=None,
                    help="исходная sqlite-база (по умолчанию — та, где есть слова)")
    ap.add_argument("--check", action="store_true", help="только проверить, что личных нет")
    args = ap.parse_args(argv)

    src = Path(args.src) if args.src else DEFAULT_SRC
    print("источник: %s (%d слов)" % (src, _words(src)))
    if not src.is_file():
        print("нет файла: %s" % src, file=sys.stderr)
        return 2

    bad = set(CONTENT) & PERSONAL
    if bad:
        print("ОШИБКА: контент и личные пересеклись: %s" % ", ".join(sorted(bad)), file=sys.stderr)
        return 1

    if not _words(src):
        print("ВНИМАНИЕ: в источнике нет слов — дамп будет пустым.", file=sys.stderr)
        print("Укажите базу с контентом: --src <путь к star_typing_web.db> "
              "или CONTENT_DB_SRC=...", file=sys.stderr)
    text, counts = dump(src)
    if args.check:
        leaked = [t for t in PERSONAL if ('"-- ---- %s"' % t) in text or ('"%s"' % t) in text]
        print("таблиц в дампе:", len(counts), "| строк:", sum(counts.values()))
        print("личных в дампе:", leaked or "нет")
        return 1 if leaked else 0

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT, "wt", encoding="utf-8", compresslevel=9) as f:
        f.write(text)
    raw = len(text.encode("utf-8"))
    print("дамп: %s" % OUT)
    for t, n in counts.items():
        print("  %-14s %6d строк" % (t, n))
    print("  %-14s %6d строк итого" % ("ВСЕГО", sum(counts.values())))
    print("  %.1f МБ сжатый, %.1f МБ распакованный"
          % (os.path.getsize(OUT) / 1048576.0, raw / 1048576.0))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
