"""Оценка речи для немецкого, испанского, французского и итальянского.

Правила те же, что у английского (`english_score`): доля узнанных слов образца, длинное слово прощает
одну-две буквы, короткое — нет. Отличие одно: английская формула знает только a–z и рвёт «für» на «f» и
«r», поэтому отдельное слово с такими буквами зачесть не могла. Здесь слово остаётся целым.
"""
from __future__ import annotations

import re
import unicodedata

from app.english_score import similarity

#: Числа 0–20: в тексте цифры, а распознаватель пишет словами.
_NUMBERS = {
    "de": "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn "
          "siebzehn achtzehn neunzehn zwanzig",
    "es": "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis "
          "diecisiete dieciocho diecinueve veinte",
    "fr": "zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept "
          "dix-huit dix-neuf vingt",
    "it": "zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici "
          "diciassette diciotto diciannove venti",
}
NUMBERS = {lang: words.split() for lang, words in _NUMBERS.items()}
LANGS = tuple(NUMBERS)


def tokens(text: str, lang: str) -> list[str]:
    """Слова в нижнем регистре со своими буквами. Апостроф и дефис делят слово: «l'amico» → «l», «amico»."""
    out: list[str] = []
    for w in re.findall(r"[^\W_]+", unicodedata.normalize("NFC", text).lower()):
        if w.isdecimal() and int(w) <= 20:
            out += NUMBERS[lang][int(w)].split("-")
        else:
            out.append(w)
    return out


def fold(word: str) -> str:
    """Без значков над буквами: на слух «où» и «ou» одинаковы, распознаватель их путает."""
    word = word.replace("ß", "ss").replace("œ", "oe").replace("æ", "ae")
    return "".join(c for c in unicodedata.normalize("NFD", word) if not unicodedata.combining(c))


def _same(a: str, b: str) -> bool:
    a, b = fold(a), fold(b)
    return a == b or (min(len(a), len(b)) > 3 and similarity(a, b) >= 0.8)


def score_sentence(expected: str, heard: str, lang: str) -> tuple[int, list[tuple[str, bool]]]:
    exp, got = tokens(expected, lang), tokens(heard, lang)
    if not exp:
        return 0, []
    n, m = len(exp), len(got)
    # best[i][j] — сколько слов узнано; шаг (сколько слов образца, сколько услышанных).
    # Шаги 1×2 и 2×1: немецкое составное слово распознаватель пишет то слитно, то двумя.
    best = [[0] * (m + 1) for _ in range(n + 1)]
    step = [[(0, 0)] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        for j in range(m + 1):
            for di, dj, gain in ((1, 0, 0), (0, 1, 0), (1, 1, 1), (1, 2, 1), (2, 1, 2)):
                if di > i or dj > j or (gain and not _same("".join(exp[i - di:i]), "".join(got[j - dj:j]))):
                    continue
                total = best[i - di][j - dj] + gain
                if step[i][j] == (0, 0) or total > best[i][j]:
                    best[i][j], step[i][j] = total, (di, dj)
    ok = [False] * n
    i, j = n, m
    while i or j:
        di, dj = step[i][j]
        if di and dj:
            ok[i - di:i] = [True] * di
        i, j = i - di, j - dj
    return round(100 * sum(ok) / n), list(zip(exp, ok))


def score_best(expected: str, alternatives: list[str], lang: str) -> tuple[int, list[tuple[str, bool]], str]:
    best: tuple[int, list[tuple[str, bool]], str] = (0, [], "")
    for alt in alternatives:
        if alt.strip():
            score, marks = score_sentence(expected, alt, lang)
            if not best[2] or score > best[0]:
                best = (score, marks, alt.strip())
    return best


def score_word(target: str, alternatives: list[str], lang: str) -> tuple[int, str]:
    """(балл, что услышано). Сочетание («es gibt», «por favor») оценивается как фраза."""
    words = tokens(target, lang)
    if len(words) != 1:
        score, _marks, heard = score_best(target, alternatives, lang)
        return score, heard
    want, best, heard = fold(words[0]), 0.0, ""
    for alt in alternatives:
        got = [fold(t) for t in tokens(alt, lang)]
        for t in got + ["".join(got)]:
            sim = similarity(t, want) if t else 0.0
            if not heard or sim > best:
                best, heard = sim, alt
    return round(100 * best), heard
