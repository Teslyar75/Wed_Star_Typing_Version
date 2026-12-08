# ТЗ: отсек «ИНОСТРАННЫЕ ЯЗЫКИ» в вебе = зеркало десктопа

## Главные правила (нарушать нельзя)
1. **Единственный источник истины — десктоп (Python/Tk).** Его код лежит в `_desktop_ref/` (только чтение, не коммитить): `_desktop_ref/languages/*.py`, `_desktop_ref/languages/core/*.py`, `_desktop_ref/languages/plugins/*/`, `_desktop_ref/english/`.
2. **Сначала читай Python-файл целиком, потом пиши веб.** Структура, порядок элементов, названия кнопок/подписей (ключи `_t("...")`), числа по умолчанию, формулы, поведение — как в десктопе.
3. **ЗАПРЕЩЕНО выдумывать:** новые окна, вкладки, кнопки, режимы, тексты, анимации, которых нет в десктопе. Если в десктопе страница — заглушка (например «ИЗ КНИГИ (скоро)»), в вебе тоже заглушка с тем же текстом.
4. Разрешены только адаптации под веб (Tk → React): постраничная прокрутка/пагинация внутри панели вместо Tk-скроллера, `fetch` к API вместо чтения файлов, браузерный TTS/микрофон вместо Windows-голоса. Каждую адаптацию записывать в `docs/web/FOREIGN_LANGUAGES_PARITY.md` (колонка «адаптация»).
5. Ничего, что уже есть и работает в вебе (PWA, радио, скины, ContinueHub, Орион, 4 локали ru/uk/en/de), не ломать. Тесты не ослаблять, не skip/xfail.
6. Страница без прокрутки при 1366×768 и 1920×1080 (внутренняя прокрутка списков — можно).
7. **Маленькие шаги: один шаг ТЗ = один коммит** (русское сообщение, `feat(languages): ...`). После каждого шага — запись в `docs/web/FOREIGN_LANGUAGES_PARITY.md` (что перенесено 1:1 / адаптация / пробел) и в раздел «Лог шагов» ниже. Если лимит заканчивается — закоммитить текущее, записать «остановился на шаге N», остановиться.
8. Не трогать `main`/`master`, не мерджить, не force-push. Ветка: `agent/orion/web-foreign-languages`.
9a. **Данные — только через адаптер.** Читай `docs/web/LANGUAGE_CONTENT_ADAPTER.md`. ЗАПРЕЩЕНО копировать/коммитить в веб-репозиторий словари, карточки, предложения (`vocab_*.json`, `*.sqlite`, выгрузки), класть их во frontend. Фронтенд ходит только на `/api/languages/...` через `frontend/src/languages/api.ts`; бэкенд получает контент через `ContentSource` (`backend/app/content_source.py`). Уже существующие копии (например английские CEFR-наборы) не удалять и не расширять.
9. Проверки шага: `cd frontend && npx tsc --noEmit && npx vitest run`; при изменении backend — `cd backend && TRANSLATE_OFFLINE=1 CI=1 python -m pytest -q tests/test_language_learning.py tests/test_language_settings.py`.

## Что есть в вебе сейчас (на момент старта)
- Frontend: `frontend/src/languages/` — LanguagesPanel, Overview, Sets, Practice, Reading, Review, Warehouse, Book, Log, Settings, Grammar, Scanner, api.ts, types.ts, speech.ts; зона `languages` в `frontend/src/shell/zones.ts`.
- Backend: `backend/app/api_language_learning.py` (sets, cefr, practice, review, warehouse, grammar, reading, progress, settings, word-of-day), `api_languages.py`, `language_progress.py`.
- Задача — НЕ переписывать с нуля, а сверить каждую страницу с десктопом и довести до 1:1; лишнее (чего нет в десктопе) — убрать.

## Эталон десктопа: структура
Файл `_desktop_ref/languages/screen.py`, класс `LanguagesScreen`.

**A. Сетка языков** (`_show_language_grid`): заголовок «СЕКТОРЫ · НАБОРЫ»; в ряд карточки всех плагинов реестра (en, de, fr, it, es), каждая: код (EN/DE/..), название на языке (`name_target`), `name_native`, заметка «Уровень: {X}» (или «Начальный»). Клик по `en` открывает **родной отсек английского** (`_open_native_english`), не страницы языков; по остальным — `_select_language`.

**B. Экран языка** (`_build_language_ui`): кнопка «← ЯЗЫКИ», флаг+название, «Текущий уровень: {X}» (зелёным), ряд вкладок `SUBPAGES` строго в этом порядке: ОБЗОР, НАБОРЫ, МИССИИ, ЧТЕНИЕ, ПРОВЕРКА, СКЛАД, ИЗ КНИГИ, ЖУРНАЛ, НАСТРОЙКИ, ГРАММАТИКА. Старт — ОБЗОР. Сканер слова — не вкладка, а подэкран с возвратом в ОБЗОР.

**C. ОБЗОР** (`_build_overview`): панель «КУРС НА СЕГОДНЯ» (кольцо «ДНЕВНАЯ ЦЕЛЬ» = XP за сегодня / daily_goal(30); три показателя: К ПОВТОРЕНИЮ / НОВЫХ ДОСТУПНО / СЕРИЯ ДНЕЙ / ЛУЧШАЯ; кнопки «▶ НАЧАТЬ ЗАНЯТИЕ» и «БЫСТРАЯ МИССИЯ · 10»); «СЕКТОРЫ · НАБОРЫ» — карточки уровней A1..C2 («знаю K / N · код»), клик → НАБОРЫ на этом уровне; панель «ТЕЛЕМЕТРИЯ ПИЛОТА» (Всего XP, Серия дней, Изучено слов); панель «ПЕРЕХВАЧЕН СИГНАЛ · СЛОВО ДНЯ» (ранг+POS, лемма, «🔊 ГОЛОС», перевод, «СКАНИРОВАТЬ»; слово дня детерминированно по `date.toordinal()`). Логика уроков: `_study_words`, `_pick_lesson`, `_start_today`, `_start_quick`.

**D. НАБОРЫ** — `words_page.py` (`WordsPage`, `LEVELS`, `level_set`), порции `PORTION` из `core/sqlite_vocab.py`; «В МИССИИ».
**E. МИССИИ** — `_build_practice` и `_render_mission/_grade_mission/_mission_summary` в screen.py + `core/practice.py`: панель «ПОЛЁТНЫЙ ПЛАН» (источник: НАБОР · НЕЗНАКОМЫЕ / НА ПОВТОРЕНИИ / ОШИБКИ…, длина), навигация по заданиям, клавиши `_practice_key`, итог.
**F. ЧТЕНИЕ** — `reading_page.py` + `core/reading.py` (+ `speech.py`, ASR настройки).
**G. ПРОВЕРКА** — `_build_review/_render_review/_grade_review`, `core/review.py`, `core/scheduler.py` (SM-2, 4 оценки).
**H. СКЛАД** — `_build_warehouse/_show_warehouse`: «Поиск слова» + «НАЙТИ», «Карточек: N», строки `word_line · interval`, до 40 при поиске / 80 без запроса; пусто: «Ничего не найдено» / «Нет карточек на сегодня». `core/warehouse.py` (режимы карточек — только если они реально используются в screen.py).
**I. ИЗ КНИГИ** — заглушка «Из книги (скоро)».
**J. ЖУРНАЛ** — «ЖУРНАЛ ЯЗЫКА», «Попыток: N · ошибок: M», кнопка «ПОВТОРИТЬ ОШИБКИ» (→ МИССИИ с источником mistakes), список последних 60: `дд.мм чч:мм ✓/✗ лемма · режим`; пусто: «Записей пока нет».
**K. НАСТРОЙКИ** — «НАСТРОЙКИ · {name_native}», «Изменения сохраняются сразу»; переключатели ВКЛ/ВЫКЛ: autoplay, asr, self_assess, reverse, show_tr, xp_to_rank; выбор: daily_goal [10,20,30,50], new_per_day [5,10,20], reviews_per_day [20,50,100,200], session_len [5,10,20], rate [0,1,2: медленно/обычно/быстро], speech_strictness [soft/normal/strict], gloss_lang [ui/ru/en/uk/de]; подсказка про изучение по-английски; «СБРОСИТЬ НАСТРОЙКИ» (DEFAULT_SETTINGS из `core/progress.py`).
**L. ГРАММАТИКА** — `grammar_page.py` + `plugins/{de,fr,it,es}/grammar_engine.py` и данные грамматики.
**M. СКАНЕР** — `scanner.py` (`WordScanner`).
Прогресс: `core/progress.py` (LanguageProgress: cards/words/xp.by_day/best_streak/settings/attempts), доступ по CEFR `core/access.py`, награды `core/hooks.py`.

## Шаги (каждый = коммит)
- **S0. Аудит.** Прочитать screen.py и перечисленные файлы. Создать `docs/web/FOREIGN_LANGUAGES_PARITY.md`: таблица «элемент десктопа (файл:функция) → файл веба → статус (1:1 / расхождение / отсутствует / лишнее в вебе)». Никакого кода кроме документа. Коммит.
- **SA. Адаптер ContentSource (режим local).** По разделам 8–9 документа `LANGUAGE_CONTENT_ADAPTER.md`: создать `backend/app/content_source.py` (Protocol `ContentSource`, `LocalStaminaSource` = текущее поведение через импорт `stamina`, `HttpContentSource` — клиент к `CONTENT_API_URL`/`CONTENT_API_TOKEN` с ETag-кэшем, переключатель `CONTENT_SOURCE=local|http`, по умолчанию local); перевести `api_language_learning.py` с прямого `_vocab()` на источник. Поведение API и результаты тестов не меняются; добавить контрактный тест, который прогоняется на LocalStaminaSource (Http — на моке).
- **S1. Сетка языков + шапка языка + вкладки** (A, B): 5 карточек, en → существующий английский отсек, порядок и подписи вкладок, «← ЯЗЫКИ», «Текущий уровень». Убрать лишние элементы.
- **S2. ОБЗОР** (C) — точно по логике и подписям.
- **S3. НАБОРЫ** (D).
- **S4. МИССИИ** (E).
- **S5. ПРОВЕРКА** (G) + backend SM-2 как `core/scheduler.py`.
- **S6. СКЛАД + ЖУРНАЛ + ИЗ КНИГИ** (H, I, J).
- **S7. НАСТРОЙКИ** (K) + backend DEFAULT_SETTINGS.
- **S8. ЧТЕНИЕ** (F).
- **S9. СКАНЕР** (M).
- **S10. ГРАММАТИКА** (L) — сначала DE, затем FR/IT/ES.
- **S11. Финал:** локали ru/uk/en/de для всех новых строк (ключи как `_t`-строки десктопа), проверка без прокрутки страницы, обновить PARITY.md, итоговые прогоны tsc/vitest/pytest.

## Лог шагов (заполняют исполнители)
| Шаг | Модель | Коммит | Результат/тесты | Примечание |
|---|---|---|---|---|
