"""Копия учебных стендов и курсов «Отдыха» из десктопа (эталон) в веб-бэкенд.

Править эти файлы нужно в My_Stamina, а здесь — повторить копию. Единственная замена: вместо
перевода ``stamina.i18n`` строки остаются русскими ключами — переводит их клиент.

    python tools/sync_lounge.py D:/Star_Typing            # обновить копию
    python tools/sync_lounge.py D:/Star_Typing --check    # только сверить (код 1 — разошлись)
"""
from __future__ import annotations

import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"
SIM = ("docker_sim.py", "docker_reference.py", "linux_sim.py", "linux_reference.py", "ps_sim.py",
       "powershell_reference.py", "terminal_sim.py", "terminal_missions.py", "safe_regex.py")
COURSE = ("__init__.py", "loader.py", "project.py", "checker.py", "progress.py", "py_harness.py", "web_harness.js", "net_lab.js", "sql_run.py", "mongo_sim.py",
          "go_interp.py", "go_parse.py", "go_run.py")


I18N = b"from stamina.i18n import t as _t\n"
PLAIN = b"def _t(text: str) -> str:\n    return text\n"


def pairs(desktop: Path):
    lounge = desktop / "stamina" / "lounge"
    yield desktop / "stamina" / "speedread" / "drill_core.py", APP / "drill_core.py"
    for name in ("book_trim.py", "book_trim.json"):
        yield desktop / "stamina" / name, APP / name
    yield desktop / "tests" / "data_book_trim.json", APP.parent / "tests" / "data_book_trim.json"
    for name in SIM:
        yield lounge / name, APP / "lounge_sim" / name
    for name in COURSE:
        yield lounge / "courses" / name, APP / "lounge_courses" / name
    for src in sorted((lounge / "courses" / "content").glob("*.md")):
        yield src, APP / "lounge_courses" / "content" / src.name
    projects = lounge / "courses" / "projects"          # «Мастерская»: образцы файлов ученика
    for src in sorted(p for p in projects.rglob("*") if p.is_file()):
        yield src, APP / "lounge_courses" / "projects" / src.relative_to(projects)


def content(src: Path) -> bytes:
    data = src.read_bytes()
    if src.suffix in (".png", ".jpg", ".webp"):
        return data
    return data.replace(b"\r\n", b"\n").replace(b"\n" + I18N, b"\n\n" + PLAIN)


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 2
    stale = 0
    for src, dst in pairs(Path(args[0])):
        text = content(src)
        if dst.exists() and content(dst) == text:
            continue
        stale += 1
        print(("отличается: " if "--check" in sys.argv else "обновлён: ") + str(dst.relative_to(APP.parent)))
        if "--check" not in sys.argv:
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(text)
    print("совпадает" if not stale else f"файлов: {stale}")
    return 1 if stale and "--check" in sys.argv else 0


if __name__ == "__main__":
    raise SystemExit(main())
