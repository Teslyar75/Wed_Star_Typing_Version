"""Произношение DE/ES/FR/IT: оценка со своими буквами, выбор модели, маршрут."""
from __future__ import annotations

import os
import uuid

os.environ.setdefault("ALLOW_DEV_SECRET", "1")

import pytest
from fastapi.testclient import TestClient

from app import english_asr
from app.lang_score import LANGS, NUMBERS, score_best, score_sentence, score_word, tokens
from app.main import app


def test_numbers_complete():
    assert LANGS == ("de", "es", "fr", "it") and all(len(v) == 21 for v in NUMBERS.values())


@pytest.mark.parametrize("lang, text, want", [
    ("de", "Für 5 Äpfel, bitte!", ["für", "fünf", "äpfel", "bitte"]),
    ("fr", "L’été, c'est-à-dire 17", ["l", "été", "c", "est", "à", "dire", "dix", "sept"]),
    ("es", "¿Por qué no?", ["por", "qué", "no"]),
    ("it", "L'amico è qui.", ["l", "amico", "è", "qui"]),
])
def test_tokens_keep_letters(lang, text, want):
    assert tokens(text, lang) == want


@pytest.mark.parametrize("lang, said, heard", [
    ("de", "Ich möchte Bücher für dich.", "ich möchte bücher für dich"),
    ("de", "Die Krankenversicherung zahlt.", "die kranken versicherung zahlt"),
    ("de", "Ich gehe zum Haupt Bahnhof.", "ich gehe zum hauptbahnhof"),
    ("es", "¿Dónde está el niño?", "donde esta el niño"),
    ("fr", "Où est l'école ?", "ou est l' école"),
    ("it", "Perché l'amico è qui?", "perché l'amico è qui"),
])
def test_right_speech_is_full(lang, said, heard):
    score, marks = score_sentence(said, heard, lang)
    assert score == 100 and all(ok for _, ok in marks), marks


def test_wrong_speech_is_not_passed():
    score, marks = score_sentence("Ich trinke gern Kaffee", "ich trinke gern wasser", "de")
    assert score == 75 and marks[-1] == ("kaffee", False)
    assert score_sentence("Der Mann ist alt", "die frau war jung", "de")[0] == 0
    assert score_sentence("El perro come", "", "es")[0] == 0 and score_best("a", [], "es") == (0, [], "")
    # Короткие слова похожестью не засчитываются.
    assert score_sentence("die", "der", "de")[0] == 0


def test_word():
    assert score_word("für", ["vier", "für"], "de") == (100, "für")
    assert score_word("Hund", ["der hund"], "de")[0] == 100
    assert score_word("Krankenhaus", ["kranken haus"], "de")[0] == 100
    assert score_word("es gibt", ["es gibt"], "de")[0] == 100
    assert score_word("perro", ["gato"], "es")[0] < 60 and score_word("perro", [], "es") == (0, "")


def _model(folder):
    (folder / "am").mkdir(parents=True)


def test_model_folders(tmp_path, monkeypatch):
    _model(tmp_path / "vosk-model-small-en-us-0.15")
    _model(tmp_path / "lang" / "vosk-model-small-de-0.15")
    _model(tmp_path / "vosk-model-small-es-0.42")
    for env in (tmp_path / "vosk-model-small-en-us-0.15", tmp_path):       # путь к английской модели или ко всей папке
        monkeypatch.setattr(english_asr, "_candidate_dirs", lambda env=env: [env])
        assert english_asr.find_lang_dir("de").name == "vosk-model-small-de-0.15"
        assert english_asr.find_lang_dir("es").name == "vosk-model-small-es-0.42"
        assert english_asr.find_lang_dir("fr") is None


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def test_route(client, monkeypatch):
    heard = {"de": ["ich lese ein buch"], "en": ["i read a book"]}
    asked: list[str] = []
    monkeypatch.setattr(english_asr, "asr_status", lambda lang="en": {"ok": lang != "it", "reason": "vosk model not found", "lang": lang})
    monkeypatch.setattr(english_asr, "recognize_wav", lambda data, lang="en": asked.append(lang) or heard[lang])
    r = client.post("/api/pilots/register", json={"callsign": "say-" + uuid.uuid4().hex[:8], "pin": "7391"}).json()
    wav = {"audio": ("a.wav", b"RIFF" + b"\0" * 4 + b"WAVE" + b"\0" * 60, "audio/wav")}

    def say(**form):
        return client.post("/api/english/asr", files=wav, data=form)

    got = say(expected="Ich lese ein Buch.", lang="de", word_id=5).json()
    assert (got["score"], got["passed"], got["lang"], got["xp"]) == (100, True, "de", 5)
    assert say(expected="I read a book").json()["score"] == 100 and asked == ["de", "en"]      # без языка — английский
    assert say(expected="x", lang="xx").status_code == 400 and say(expected="x", lang="it").status_code == 503
    assert client.get("/api/english/asr/status", params={"lang": "de"}).json()["lang"] == "de"
    assert client.get("/api/english/asr/status", params={"lang": "xx"}).status_code == 400
    assert client.get("/api/pilots/me").json()["xp"] == 10

    from app.api_english import CardProgress, SpeechAttempt
    from app.db import SessionLocal
    from app.study_log import StudyEvent
    with SessionLocal() as db:
        assert db.query(SpeechAttempt).filter_by(pilot_id=r["id"]).count() == 1                # только английская
        assert db.query(CardProgress).filter_by(pilot_id=r["id"]).count() == 0
        assert sorted(e.lang for e in db.query(StudyEvent).filter_by(pilot_id=r["id"])) == ["de", "en"]
