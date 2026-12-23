"""Картинки терраформеров и переводы тренажёра — из десктопа (My_Stamina) в веб.

Веб не рисует полигоны: модели 12 роботов заранее отрисованы гладким рендером
десктопа (stamina/terraformer_render.py). На робота три уровня подгрузки:

    <id>.webp        — робот крупно, грузится при показе в ангаре
    <id>_turn.webp   — 16 кадров поворота (4×4), грузится, только когда робота крутят
    <id>_map.webp    — значок для карты и списка

Запуск (нужны numpy, Pillow и дисплей не нужен):
    python tools/export_terraformer.py /путь/к/My_Stamina [--texts]
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "terraformer"
TEXTS = ROOT / "frontend" / "src" / "terraformer" / "i18n"
SRC = ROOT / "frontend" / "src" / "terraformer"
FRAMES, SIDE, CELL, POSTER, MAP_H = 16, 4, 320, 480, 112


def images() -> None:
    from PIL import Image
    from stamina import terraformer_models as tm, terraformer_render as tr

    OUT.mkdir(parents=True, exist_ok=True)

    def frame(rid: str, i: int, size: int):
        f = tr.render(rid, yaw=tm.DEFAULT_YAW + i * 2 * math.pi / FRAMES, width=size, height=size)
        im, at = f.image(0.6)
        full = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        full.paste(im, at)
        return full

    for rb in tm.ROBOTS:
        poster = frame(rb.id, 0, POSTER)
        poster.save(OUT / f"{rb.id}.webp", quality=82, method=6)
        icon = poster.crop(poster.getbbox())
        icon.resize((round(icon.width * MAP_H / icon.height), MAP_H), Image.Resampling.LANCZOS).save(
            OUT / f"{rb.id}_map.webp", quality=82, method=6)
        sheet = Image.new("RGBA", (CELL * SIDE, CELL * SIDE), (0, 0, 0, 0))
        for i in range(FRAMES):
            sheet.paste(frame(rb.id, i, CELL), ((i % SIDE) * CELL, (i // SIDE) * CELL))
        sheet.save(OUT / f"{rb.id}_turn.webp", quality=76, method=6)
        print(rb.id, [p.stat().st_size // 1024 for p in sorted(OUT.glob(rb.id + "*.webp")) if p.stem.split("_turn")[0].split("_map")[0] == rb.id], "КБ")


def texts(desktop: Path) -> int:
    """Все tt("…") и N_("…") из frontend/src/terraformer; перевод — из словарей десктопа,
    а чего там нет (тексты заданий и роботов десктоп не переводит) — остаётся внесённый в веб."""
    keys: set[str] = set()
    for p in sorted(SRC.glob("*.ts*")):
        if ".test." in p.name:
            continue
        for m in re.finditer(r'\b(?:tt|N_)\(\s*("(?:[^"\\]|\\.)*")', p.read_text(encoding="utf-8")):
            keys.add(json.loads(m.group(1)))
    TEXTS.mkdir(parents=True, exist_ok=True)
    missing = 0
    for lang in ("uk", "en", "de", "es", "fr", "it"):
        src = json.loads((desktop / "stamina" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))
        own = TEXTS / f"{lang}.json"
        src = (json.loads(own.read_text(encoding="utf-8")) if own.exists() else {}) | {k: v for k, v in src.items() if v}
        gone = sorted(k for k in keys if not src.get(k))
        for k in gone:
            print(f"{lang}: нет перевода: {k}")
        missing += len(gone)
        out = {k: src[k] for k in sorted(keys) if src.get(k)}
        (TEXTS / f"{lang}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("строк:", len(keys), "без перевода:", missing)
    return missing


if __name__ == "__main__":
    desktop = Path(sys.argv[1])
    sys.path.insert(0, str(desktop))
    if "--texts" in sys.argv:
        sys.exit(1 if texts(desktop) else 0)
    images()
