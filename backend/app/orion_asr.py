"""Server-side Russian ASR for Orion voice input (Vosk, fully offline).

Brave and some Chromium builds do not provide Google Web Speech, so the Orion
voice button records PCM in the browser and posts WAV to /api/orion/asr.
The model is the same small Russian Vosk model used by the desktop voice tool.
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

from app.english_asr import _alts, _pcm_from_wav

SAMPLE_RATE = 16000
_lock = threading.Lock()
_model = None
_model_error: str | None = None
_model_path: Path | None = None


def _candidate_dirs() -> list[Path]:
    out: list[Path] = []
    for key in ("ORION_ASR_MODEL_DIR", "ORION_ASR_MODEL", "VOSK_MODEL_RU_DIR"):
        raw = os.environ.get(key, "").strip()
        if raw:
            out.append(Path(raw))
    home_cfg = Path.home() / ".config" / "models"
    out.extend([
        home_cfg / "vosk-model-small-ru-0.22",
        home_cfg,
        Path("/models/vosk-model-small-ru-0.22"),
        Path("/models"),
    ])
    here = Path(__file__).resolve()
    web_root = here.parents[2]
    for base in (web_root, web_root.parent):
        models = base / "models"
        out.extend([models / "vosk-model-small-ru-0.22", models, models / "lang"])
    return out


def _is_ru_model(p: Path) -> bool:
    return p.is_dir() and p.name.startswith("vosk-model") and "ru" in p.name.lower() and (p / "am").exists()


def find_model_dir() -> Path | None:
    for base in _candidate_dirs():
        if not base.exists():
            continue
        if _is_ru_model(base):
            return base
        if base.is_dir():
            for p in sorted(base.iterdir()):
                if _is_ru_model(p):
                    return p
    return None


def asr_status() -> dict:
    path = find_model_dir()
    try:
        import vosk  # noqa: F401
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "reason": f"vosk not installed: {exc}", "model": None}
    if path is None:
        return {"ok": False, "reason": "vosk ru model not found", "model": None}
    return {"ok": True, "reason": "ready", "model": str(path)}


def _ensure_model():
    global _model, _model_error, _model_path
    with _lock:
        if _model is not None:
            return _model
        if _model_error:
            raise RuntimeError(_model_error)
        path = find_model_dir()
        if path is None:
            _model_error = "vosk ru model not found"
            raise RuntimeError(_model_error)
        try:
            import vosk

            vosk.SetLogLevel(-1)
            _model = vosk.Model(str(path))
            _model_path = path
            return _model
        except Exception as exc:  # noqa: BLE001
            _model_error = str(exc)
            raise


def recognize_wav(data: bytes) -> list[str]:
    pcm = _pcm_from_wav(data)
    if not pcm:
        return []
    model = _ensure_model()
    import vosk

    rec = vosk.KaldiRecognizer(model, SAMPLE_RATE)
    step = SAMPLE_RATE * 2  # 0.5 s of 16-bit mono
    alts: list[str] = []
    for i in range(0, len(pcm), step):
        chunk = pcm[i : i + step]
        if rec.AcceptWaveform(chunk):
            got = [a for a in _alts(rec.Result()) if a.strip()]
            if got:
                alts = got
    tail = rec.FinalResult()
    final = [a for a in _alts(tail) if a.strip()]
    if final:
        alts = final
    seen: set[str] = set()
    out: list[str] = []
    for a in alts:
        k = a.strip().lower()
        if k and k not in seen:
            seen.add(k)
            out.append(a.strip())
    return out
