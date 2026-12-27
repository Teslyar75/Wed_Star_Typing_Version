"""Картинки «Эфира»: проверить по содержимому, уменьшить и пересохранить без метаданных.

Имени файла и заявленному типу не верим. Новый файл собирается из одних пикселей, поэтому EXIF с
местом съёмки, XMP и всё приписанное к картинке в него не попадает.
"""

from __future__ import annotations

import io
import threading
import warnings

from fastapi import HTTPException

FORMATS = ("PNG", "JPEG", "WEBP", "GIF")
MAX_PIXELS = 40_000_000
SIDE, THUMB = 1600, 360
#: По одной: большая картинка в памяти занимает сотню мегабайт.
_ONE = threading.Lock()


def available() -> bool:
    try:
        import PIL.Image  # noqa: F401
    except ImportError:
        return False
    return True


def _webp(im, side: int, quality: int) -> tuple[bytes, int, int]:
    from PIL import Image

    im = im.copy()
    im.thumbnail((side, side), Image.Resampling.LANCZOS)
    clean = Image.new(im.mode, im.size)
    clean.paste(im)                       # только пиксели: info исходника остаётся позади
    out = io.BytesIO()
    clean.save(out, "WEBP", quality=quality, method=4)
    return out.getvalue(), clean.width, clean.height


def process(raw: bytes) -> tuple[bytes, bytes, int, int]:
    """(картинка, миниатюра, ширина, высота) или HTTP 415/413/503 с понятным кодом."""
    if not available():
        raise HTTPException(503, {"code": "no_images"})
    from PIL import Image, ImageOps

    with _ONE, warnings.catch_warnings():
        warnings.simplefilter("ignore")
        try:
            im = Image.open(io.BytesIO(raw), formats=FORMATS)
            if im.width * im.height > MAX_PIXELS:
                raise HTTPException(413, {"code": "image_big"})
            if im.format == "JPEG":
                im.draft("RGB", (SIDE, SIDE))
            im.load()
            im = ImageOps.exif_transpose(im)
            alpha = "A" in im.getbands() or "transparency" in im.info
            im = im.convert("RGBA" if alpha else "RGB")
            image, w, h = _webp(im, SIDE, 84)
            return image, _webp(im, THUMB, 78)[0], w, h
        except HTTPException:
            raise
        except Image.DecompressionBombError as exc:
            raise HTTPException(413, {"code": "image_big"}) from exc
        except Exception as exc:  # noqa: BLE001 — битый файл роняет Pillow по-разному
            raise HTTPException(415, {"code": "image_bad"}) from exc
