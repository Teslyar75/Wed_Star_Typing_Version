"""Данные скинов из My_Stamina → packages/themes: цвета, набор форм (kit), идея, звания, слова мира.

    python backend/tools/sync_skins.py <путь к My_Stamina> [--check]

Свои для сайта поля (assets, sounds, slideshow, shape, fonts.files) не трогаем. У «Старой Англии» словарь
сайта больше и сделан вручную: из десктопа добавляются только недостающие ключи.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[2] / "packages" / "themes"
SKINS = ("spaceship", "bathyscaphe", "steampunk", "scriptorium", "neon_city", "zen_garden", "old_england")
#: Фраза десктопа → ключ сайта (namespace ui).
KEYS = {
    "МОСТИК": "bridge", "МИССИИ": "missions", "БОРТЖУРНАЛ": "flight_log",
    "МИССИЯ {0}-{1:02d} · {2}": "mission_head", "ПРОГРЕСС МАРШРУТА": "route_progress",
    "◉ НАВИГАЦИОННЫЙ КАНАЛ": "nav_channel", "НАВИГАЦИОННЫЙ КАНАЛ": "nav_channel", "ДВИГАТЕЛЬ": "engine",
    "НАВИГАЦИЯ ПАЛЬЦЕВ": "finger_nav", "ТЕЛЕМЕТРИЯ": "telemetry", "К ЗАПУСКУ ГОТОВ": "ready_short",
    "● В ПОЛЁТЕ": "flying", "МИССИЯ ВЫПОЛНЕНА": "debrief_mission_ok", "МИССИЯ НЕ ЗАСЧИТАНА": "debrief_mission_fail",
    "ОТЧЁТ О ПОЛЁТЕ": "debrief_title", "ВСЕ СИСТЕМЫ В НОРМЕ": "systems_ok", "ПУЛЬТ ПИЛОТА": "console_sub", "Esc или Пробел — продолжить полёт": "pause_hint",
}
#: Переводы идеи на языки, которых нет в файлах десктопа.
IDEA = {
    "spaceship": {"es": "El puente de la nave: todos los instrumentos a la vista alrededor del teclado.",
                  "fr": "La passerelle du vaisseau : tous les instruments en vue autour du clavier.",
                  "it": "La plancia della nave: tutti gli strumenti in vista attorno alla tastiera."},
    "bathyscaphe": {"es": "Profundidad y sonar: menú e instrumentos en columnas a la izquierda, la velocidad es la profundidad.",
                    "fr": "Profondeur et sonar : menu et instruments en colonnes à gauche, la vitesse est la profondeur.",
                    "it": "Profondità e sonar: menu e strumenti in colonne a sinistra, la velocità è la profondità."},
    "steampunk": {"es": "Una máquina de escribir en el banco: teclas redondas, manómetros a los lados de la hoja.",
                  "fr": "Une machine à écrire sur l'établi : touches rondes, manomètres de part et d'autre de la feuille.",
                  "it": "Una macchina da scrivere sul banco: tasti rotondi, manometri ai lati del foglio."},
    "scriptorium": {"es": "Una hoja grande y una pluma: texto grande, las cifras anotadas al margen.",
                    "fr": "Une grande feuille et une plume : texte en grand, les chiffres notés en marge.",
                    "it": "Un grande foglio e una penna: testo grande, i numeri annotati a margine."},
    "neon_city": {"es": "La terminal del runner: datos en una línea, menú abajo, teclado a todo lo ancho.",
                  "fr": "Le terminal du runner : mesures sur une ligne, menu en bas, clavier sur toute la largeur.",
                  "it": "Il terminale del runner: dati su una riga, menu in basso, tastiera a tutta larghezza."},
    "zen_garden": {"es": "Silencio: sin marcos ni esferas, solo el texto, las manos y una línea tranquila de cifras.",
                   "fr": "Silence : ni cadres ni cadrans, seulement le texte, les mains et une ligne discrète de chiffres.",
                   "it": "Silenzio: niente cornici né quadranti, solo il testo, le mani e una riga quieta di numeri."},
    "old_england": {"es": "Una redacción en Fleet Street: cinta telegráfica, teclas esmaltadas, resumen en columna de periódico.",
                    "fr": "Une rédaction sur Fleet Street : ruban télégraphique, touches émaillées, résumé en colonne de journal.",
                    "it": "Una redazione in Fleet Street: nastro telegrafico, tasti smaltati, sommario a colonna di giornale."},
}


def merged(web: dict, desk: dict) -> dict:
    out = dict(web)
    out["colors"] = {**web["colors"], **desk["colors"]}
    out["kit"] = desk["kit"]
    out["idea"] = {**desk["idea"], **IDEA[desk["id"]]}
    if desk.get("ranks_i18n"):
        out["ranks"], out["ranks_i18n"] = desk.get("ranks") or desk["ranks_i18n"]["ru"], desk["ranks_i18n"]
    voice = {lang: dict(v) for lang, v in (web.get("voice") or {}).items()}
    for lang, words in (desk.get("voice") or {}).items():
        mine = voice.setdefault(lang, {})
        for phrase, key in KEYS.items():
            if phrase in words:
                text = words[phrase].replace("{1:02d}", "{1}").removeprefix("◉ ")
                if desk["id"] == "old_england":
                    mine.setdefault(key, text)
                else:
                    mine[key] = text
    if voice:
        out["voice"] = voice
    return out


def main() -> int:
    root, check = Path(sys.argv[1]), "--check" in sys.argv
    stale = []
    for skin in SKINS:
        path = HERE / f"{skin}.json"
        web = json.loads(path.read_text(encoding="utf-8"))
        new = merged(web, json.loads((root / "stamina" / "themes" / f"{skin}.json").read_text(encoding="utf-8")))
        if new != web:
            stale.append(skin)
            if not check:
                path.write_text(json.dumps(new, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print("устарели:" if check else "обновлены:", ", ".join(stale) or "нет")
    return 1 if check and stale else 0


if __name__ == "__main__":
    raise SystemExit(main())
