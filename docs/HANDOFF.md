# HANDOFF — зеркало отсека «Иностранные языки»
Ветка: `agent/orion/web-foreign-languages`. PR (draft, не сливать): https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/47
Обновлено: 2026-12-03 23:10 (Europe/Kiev).

## Правила
- Десктоп — эталон содержания; в вебе вход в любой язык, включая EN, — только через «Иностранные языки». Отдельного отсека английского нет.
- База живёт локально у Сергея и пушится только в My_Stamina. В веб-репо базу не пушить. Этап 2 адаптера не начинать.
- Один зелёный шаг = commit + push. PR #47 не мержить.
- Не трогать `%APPDATA%\Stamina` и `_orion/`. Запрещены force-push, `down -v`, reset --hard, clean в грязном дереве.

## Статус
| Шаг | Статус |
|---|---|
| S0, SA, FIX SA | готово (f6d74ae, f53957f, 37d0767) |
| S1 равный путь EN=DE/FR/ES/IT | готово (6ec9e18), tsc и vitest зелёные |
| Зачистка мёртвого UI-отсека английского | готово (этот коммит): UI `frontend/src/english/` удалён; TTS/ASR вынесены в `frontend/src/speech/`; `api_english.py` переименован в `english_models.py` |
| S2–S11 | не начаты (следующий — S2 ОБЗОР) |
| Этап 2 адаптера | ждать хостинг |

## Зачистка: что удалено и что оставлено
Удалён UI-отсек: EnglishPanel и страницы CEFR/Overview/Grammar/Lists/Log/Missions/Review/Scanner/SetsHub/Settings/StarMaps/Verbs/Warehouse/FromBook, SpeakButton, VoicePicker, MicTransmit, MatchReadout, starGrid, types — вместе с их тестами.

Живые утилиты речи перенесены в `frontend/src/speech/` (speak, asr, voices, textutil, voskCache, speechStd, serverAsr). Импорты в guide, comm, docs, chat, reading/sets, BilingualReader, theme переведены на `../speech/...`.

`backend/app/api_english.py` **нельзя было просто удалить**: модели и роутер `/api/english/*` нужны teacher, course_progress, stpilot, lab, SpeedRead `/api/english/from-book` и `/api/english/asr`. Файл переименован в `backend/app/english_models.py`, `include_router` в `main.py` сохранён. Это осознанный остаток спец-пути данных, не UI-отсек.

Таб `"english"` оставлен только для редиректа в languages с фокусом EN. ContinueHub берёт прогресс EN с `/api/languages/en/progress`. Поле верхнего уровня `due` в этом ответе сейчас нет (есть `due` на карточках) — бейдж due в хабе может не показаться; на падение это не влияет.

## Локальный запуск в контейнере (не запускать агентом: без `up` / `down -v`)
- `docker compose config` — ок. `npm run build` во `frontend/` — ок.
- Каталог-заглушка `backend/.engine-empty` нужна для bind по умолчанию, если не задан `STAMINA_REPO_HOST`.
- Команды для Windows PowerShell и что проверить в «Иностранных языках» — в отчёте коммита/агента.

## Локальный pytest на Teslyar75
Полный `pytest` в одном процессе на этой машине зависает: `tests/test_advanced_grammar_web.py`, `test_course_progress.py` и `test_language_settings.py` при импорте ставят `STAMINA_REPO_ROOT=D:\tmp\st-terra`, после чего `test_content_source` идёт в большой каталог. На CI этого пути нет, тесты skip. По файлам: 53 зелёных, `test_e2e_seed_is_tiny_and_done` красный только на грязной локальной `star_typing_web.db` (на чистой БД зелёный), два файла с `st-terra` зависают. Не удалять `st-terra` и `star_typing_web.db`.
