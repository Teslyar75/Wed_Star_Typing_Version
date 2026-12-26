"""Копия общих модулей «Документов» из десктопа (эталон) в веб: схемы, макеты, Word, HTML, примеры для сверки.

Править эти файлы нужно в My_Stamina, а здесь — повторить копию. Перевод ``stamina.i18n`` заменяется
русскими ключами: надписи заготовок переводит клиент.

    python tools/sync_docs.py D:/Star_Typing            # обновить копию
    python tools/sync_docs.py D:/Star_Typing --check    # только сверить (код 1 — разошлись)
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHARED = ROOT / "backend" / "app" / "docs_shared"
MODULES = ("mdlite.py", "scheme_core.py", "scheme_templates.py", "docs_export.py", "docs_docx.py")
FONT = "RobotoMono-VariableFont_wght.ttf"

I18N = b"from stamina.i18n import t as _t\n"
PLAIN = b"\n\ndef _t(text: str) -> str:\n    return text\n"


def port(raw: bytes) -> bytes:
    text = raw.replace(b"\r\n", b"\n")
    if I18N in text:
        # функция — после импортов
        text = text.replace(I18N + b"\n", b"").replace(b"from stamina import scheme_core as core\n",
                                                       b"from stamina import scheme_core as core\n" + PLAIN, 1)
    return text.replace(b"from stamina import ", b"from app.docs_shared import ")


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 2
    desktop = Path(args[0])
    pairs = [(desktop / "stamina" / m, SHARED / m, port) for m in MODULES]
    pairs.append((desktop / "stamina" / "assets" / "fonts" / "roboto_mono" / FONT, SHARED / "fonts" / FONT, bytes))
    pairs.append((desktop / "tests" / "data" / "scheme_cases.json",
                  ROOT / "frontend" / "src" / "docs" / "scheme" / "scheme_cases.json", lambda b: b.replace(b"\r\n", b"\n")))
    stale = 0
    for src, dst, change in pairs:
        want = change(src.read_bytes())
        have = dst.read_bytes() if dst.exists() else b""
        if have == want or (dst.suffix != ".ttf" and have.replace(b"\r\n", b"\n") == want):
            continue
        stale += 1
        print(("отличается: " if "--check" in sys.argv else "обновлён: ") + str(dst.relative_to(ROOT)))
        if "--check" not in sys.argv:
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(want)
    if not stale:
        print("копия совпадает с десктопом")
    return int(bool(stale) and "--check" in sys.argv)


if __name__ == "__main__":
    sys.exit(main())
