# HANDOFF — Star Typing Web

Обновлено: 2026-12-19 ~10:30 (Europe/Kiev).
Репозиторий: `D:\Star Typing Web`.
Ветка: `agent/orion/web-parity-2026-12-19` (отправлена в `origin`, PR #62: https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/62). В неё собраны коммит `cfe590e` и предыдущие локальные наработки; `origin/master` на GitHub — `c423244`.

## Сделано 26.12 — «Документы»: схемы, макеты, картинки (ветка `agent/claude/docs-diagrams`)

- Сервер: `api_docs.py`, `docs_files.py`, `docs_io.py`, копия десктопа `docs_shared/` (`backend/tools/sync_docs.py <путь к My_Stamina> [--check]`); веб: `frontend/src/docs/scheme/`. Описание — `docs/web/DOCS_WEB.md`.
- Новая таблица `pilot_doc_files` и колонка `pilot_docs.kind` создаются сами при запуске. Нужен `pillow`. Go-сервер новую таблицу не считает: предел 100 МБ на пилота держит Python.
- Раскладку меняют в My_Stamina, затем синхронизация и та же правка в `scene.ts`; расхождение ловит `scene.test.ts`.
- Далее: обмен документами с программой без файлов, схема по описанию от Ориона, папки и метки.

## Сделано 25.12 — «Эфир» (ветка `agent/claude/crew-comm`)

- Сервер: `api_comm.py`, `comm_models.py`, `comm_images.py`, `comm_translate.py`; веб: `frontend/src/comm/`. Описание — `docs/web/COMM_ETHER_WEB.md`.
- **При установке** поставить зависимости бэкенда (`pip install -r requirements.txt`): добавился `pillow`. Прежняя лента переносится сама при первом запуске.
- Окно личной переписки поверх отсеков: `MiniChat.tsx`, `MiniWindow.tsx`, клавиши — `miniKeys.ts`.
- Проверено вживую двумя пилотами через копию Go-сервера с двумя процессами Python.
- Далее: учёт `comm_files` в квоте Go-сервера (сейчас предел держит Python), официальный или свой переводчик, комнаты учителя.

## Сделано 25.12 — курсы и тренажёры «Отдыха» (ветка `agent/claude/lounge-courses`)

- Ещё шесть курсов (ветка `agent/claude/lounge-courses-cs`): алгоритмы, паттерны и SOLID, архитектура ПО, HTML, CSS, JavaScript.
  Страницы выполняет рамка `iframe sandbox="allow-scripts"` — `frontend/src/lounge/courses/webRunner.ts`, обвязка общая с десктопом.
- Первые восемь курсов: `backend/app/api_courses.py`, `backend/app/lounge_courses/` (копия десктопа), `frontend/src/lounge/courses/`. Python исполняет Pyodide в браузере (`cdn.jsdelivr.net`), сервер чужой Python не запускает.
- Терминалы: стенды и миссии — копия десктопа, `backend/tools/sync_lounge.py <путь к My_Stamina> [--check]`; у каждого пилота свои файлы.
- VIM: логика урока — `vim/session.ts`; 44 эталонных решения десктопа — `desktop.parity.test.ts`.
- Тренажёры скорочтения: `backend/app/drill_core.py` — копия десктопа (`backend/tools/sync_lounge.py --check`), API — `/api/speedread/drills`, экран — `speedread/DrillView.tsx`.
- «Из карточек слов» открывается на текущем уроке «Пути»: `api_typing_cards.py` `_lesson`, место — `st_path:<язык>` в браузере.
- Место в книге: набор из карточек не трогает книгу на борту, место каждого текста — `st_cargo_places` в браузере (`cargo/processText.ts`), тест `cargo/bookPlace.test.tsx`.
- **После слияния обязательно** пересеять контент из новой версии десктопа, иначе VIM отвечает 503 (Docker, Linux и PowerShell на пустой базе берут задания из кода сервера):
  `python -m app.seed_content --trainer vim` (и `docker`, `linux`, `powershell`).
## Сделано 27.12 — заселение ИИ-агента (ветка `agent/claude/agent-onboarding`)

- Мастер `orion/AgentWizard.tsx`, вход `openrouterLogin.ts` (возврат на `/agent-login/openrouter`), инструкция `OrionGuide.tsx`, замена модели и характер — `api_orion.py`. Карта — узел `ship-agent-wizard` в My_Stamina.
- Вход OpenRouter одной кнопкой требует https (или localhost).

## Сделано 23.12 — интеграция клиентов (ветка `agent/claude/module-integration`)

- Модуль и веб: общий вход, тема, язык, обновление счётчиков; десктоп: вход по билету и обмен прогрессом. Описание — `docs/web/INTEGRATION.md`.
- Разделы «Основной список / Знаю / Не знаю»; история радиорубки открывается на YouTube (`radio/TrackHistory.tsx`).
- «Свой текст» → «Из карточек слов» (`cargo/CardSentencesModal.tsx`, `api_typing_cards.py`); перевод карточек на языке интерфейса (`localize.py`, `i18n/lazyTr.tsx`).
- «Языки»: 4 группы вкладок (`languages/PageGroups.tsx`). Орион: автосмена агента (`api_orion.py` `_spares`/`_ask_agent`, `orion/switchI18n.ts`).
- Далее: собственный экран «Путь» (A1–C2) поверх `/api/integration/path`, затем оптимизация с замеров.

## Правила

- Десктоп (`D:\Star_Typing`) — эталон интерфейса, порядка вкладок и функционала; веб и мобильный — тонкие клиенты общей базы через API.
- Ничего не пушить, не публиковать и не деплоить без явного решения Сергея. Коммиты только локальные.
- Не перезаписывать чужие незакоммиченные изменения и не откатывать существующие правки.
- Старые worktree `D:\tmp\web-phrasal`, `D:\tmp\web-verbs-12` не трогать.

## Сделано 23.12 (ветка `agent/orion/lessons-tab-2026-12-22`, worktree `D:\tmp\stw-lessons`)

Goal: вкладка «Уроки» в «Стандартном варианте» (EN + языки-плагины) повторяет меню «Учить» мобильного модуля (`LearnMenu.tsx`): 9 карточек в том же порядке, иконки, названия, подсказки, стрелка, фильтр по разделам и переход в соответствующие разделы/подвкладки.

- `frontend/src/english/LessonsPage.tsx` — `LESSONS` (9 карточек), `visibleLessons`, `EN_SECTIONS`, `PLUGIN_SECTIONS`; `LessonsPage` с `data-lesson-id` для тестов.
- `shell/routes.ts` (`EN_PAGES`, `LANGUAGES_PAGES`), `english/types.ts`, `languages/types.ts` — `lessons` после `overview`.
- `EnglishPanel.tsx` — `EN_LABEL`/`PAGES`/`EN_SURFACE`, рендер `LessonsPage`, `openLesson` → сканер/склад/книга/грамматика/наборы (`verbs`/`cefr`/`std`)/фразовые/словообразование.
- `LanguagesPanel.tsx` — `LANG_LABEL`/`LANG_SURFACE`, `setsTab`/`initialTab`, `openLesson` для DE/ES/FR/IT; `LanguagesSetsPage.tsx` — проп `initialTab`.
- `i18n/setup.ts` — ключи `en_lessons_*`/`en_lesson_*` для ru/en/uk/de/es/fr/it; `index.css` — стили `.en-lessons`.
- `packages/themes/old_england.json` — подписи скина «Старая Англия» без «склада» и без дубля вкладки «Уроки» (`en_lessons_tab` → «Тематические уроки», `en_lesson_warehouse` → «Картотека слов»).
- Тесты: `english/LessonsPage.test.tsx`, обновлены `zones.test.ts`, `LanguagesPanel.mount.test.tsx`. Итог: `npx tsc --noEmit` — ok, `npx vitest run` — 87 файлов / 373 теста passed, `npm run build` — ok.

## Сделано 19.12

- `frontend/src/english/WordFormationPage.tsx` и CSS-блок `/* Word formation */` в `frontend/src/index.css` переписаны под десктопный `stamina/english/pages_word_formation.py`:
  - верхний тулбар: `☰ Категории`, заголовок «Словообразование», текущая категория, «Повторы: 5 10 15 20», чекбокс «Скрыть перевод»;
  - строка поиска и уровней `Все A1…C2`;
  - сайдбар 260 px: «Категории» (Аффиксация, Конверсия, Словосложение, Семейства слов) и «Подтип:» со счётчиками (Все, Префиксы 45, Суффиксы 153 и т.д.);
  - шапка «Категория — подтип» / «Поиск: q», «Показано: X из Y», строка правила;
  - карточки формул как на десктопе, уровень и IPA, кнопки 🎤, «Знаю», счётчик `reps/target`, удержание «👁» для временного показа перевода, `▶` через `SpeakButton`; скрытие перевода и `example_en` при `hideRu`, `example_ru` остаётся видимым;
  - нижняя панель произношения `MicTransmit` (слово, «Произнесите: …», лучший балл, бейдж повторов), POST `/known`, `/rep`, `/target`;
  - кнопка «Показать ещё (N)» вместо `SHOW MORE`.
- Верхние вкладки English приведены к десктопному порядку: Обзор, Наборы, Миссии, Проверка систем, Склад карточек, Из книги, Фразовые глаголы, Словообразование, Грамматика, Отсеки, Журнал, Настройки.
  - `word-formation` добавлен в `EnPage` (`frontend/src/english/types.ts`), `PAGES`/`EN_SURFACE` (`EnglishPanel.tsx`), `EN_PAGES` (`frontend/src/shell/routes.ts`);
  - убран из под-вкладок `SetsHubPage.tsx` (там остались `std, cefr, verbs, book`);
  - `openSets("word_formation")`, `go("word_formation")` и `?en=word_formation` ведут на отдельную вкладку «Словообразование».
- `backend/app/api_language_learning.py`: `EN_ONLY_SECTIONS` расширен до `("warehouse", "verbs", "phrasal", "word_formation", "books")` — API `/api/languages` отдаёт английскому разделы `phrasal` и `word_formation`.
- Веб-интерфейс переведён с 5173 на **5174** (5173 занят Expo web мобильного):
  - `start-web-nodocker.ps1` / `stop-web-nodocker.ps1` — порт 5174;
  - `backend/app/main.py` — CORS для `http://localhost:5174` и `http://127.0.0.1:5174`;
  - `D:\Star_Typing_Launchers\start-web.ps1` вызывает `D:\Star Typing Web\start-web-nodocker.ps1`;
  - ярлык `Star Typing Web - Запуск.lnk` указывает на `D:\Star_Typing_Launchers\start-web.cmd` → `start-web.ps1`.

## Проверки

- `npx tsc --noEmit` — exit 0.
- `npx vitest run src/english src/shell/zones.test.ts --reporter=dot` — **15 файлов, 46 тестов passed**.
- `npm run build` — зелёный.
- Playwright (Edge headless) на `http://127.0.0.1:5174` с cookie пилота:
  - после вкладки «Языки» порядок вкладок совпадает с десктопом;
  - «Словообразование» открывается отдельной вкладкой, 30 карточек из 198 в «Аффиксации — Все подтипы»;
  - переключение категорий (Конверсия — 30 из 30), подтипов (Префиксы — 30 из 45), уровней (B2 в Конверсии — 0 из 0), чекбокса «Скрыть перевод» (класс `is-hidden` снимается/ставится), кнопки `☰ Категории` (сайдбар скрывается) работает; ошибок консоли нет.
- API на 8000 перезапущен после правки `api_language_learning.py`:
  - `/api/health` — 200;
  - `/api/languages` — у `en` разделы `['words', 'cefr', 'frequency', 'reading', 'warehouse', 'verbs', 'phrasal', 'word_formation', 'books', 'grammar']`;
  - `/api/english/hub-stats` — `word_formation: {total: 334, known: 0, ready: true}`;
  - `http://127.0.0.1:5174/` и `http://localhost:5173/` — 200.
- Backend-тесты (до перезапуска API): `pytest tests/test_english_phrasal.py tests/test_language_learning.py tests/test_content_source.py -q` — 49 passed, 4 failed + 4 errors, все в `tests/test_content_source.py` (не связаны с правками: `test_local_source_implements_protocol`, `test_languages`, `test_manifest_has_required_fields[http_mock]`, `test_language_by_code[http_mock]` и локальные варианты).

## Запуск и порты

- API: `uvicorn app.main:app` из `D:\Star Typing Web\backend` на **127.0.0.1:8000** (общий для веба и Expo web; запускается скриптами `D:\Star_Typing_Launchers\start-mobile.ps1` или `start-web-nodocker.ps1`).
- Веб-интерфейс: Vite на **127.0.0.1:5174**, запуск — `D:\Star_Typing_Launchers\start-web.ps1` (или ярлык «Star Typing Web - Запуск»).
- Мобильный Expo web: **http://localhost:5173**, запуск — `D:\Star_Typing_Launchers\start-mobile.ps1`.
- Остановка: `stop-web.ps1` освобождает 8000 и 5174; `stop-mobile.ps1` — 8000 и 5173. Оба скрипта могут погасить общий API.

## Остаток

- Проверить вживую голосовой ввод в нижней панели словообразования с реальным микрофоном (в Playwright проверена разметка/логика, не запись).
- Просмотреть вёрстку на узких экранах (`<= 1100px`, `<= 720px`): сайдбар уходит наверх, кнопка `☰ Категории` скрывает его.
- При необходимости — ручная сверка мелких деталей с десктопом на реальном экране.
- Новые пуши и PR — только после решения Сергея. PR #62 согласован и открыт; старые PR #55 и #61 остаются открытыми.
