# Прогресс (факты)

Обновлять **после** push/CI, не до. Зелёный = завершённый GitHub check, не running и не только локальный прогон.

Репозиторий: [Teslyar75/Wed_Star_Typing_Version](https://github.com/Teslyar75/Wed_Star_Typing_Version)  
Actions: [https://github.com/Teslyar75/Wed_Star_Typing_Version/actions](https://github.com/Teslyar75/Wed_Star_Typing_Version/actions)

## Ветки / PR

| Этап | SHA | Ветка | PR | GitHub CI | Docker | Примечание |
| --- | --- | --- | --- | --- | --- | --- |
| Лаборатория (LOD) | `119eb90` | `cursor/laboratory-compartment-dd72` | [#33](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/33) | local OK · CI pending | pending | visual/work/full; Ctrl+0; +master `ff6f694` (guide); merge PR не делали |
| Орион guide jokes/facts full port | `aafe84f` | `cursor/orion-guide-content-648e` | [#32](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/32) | **5/5 SUCCESS** | **SUCCESS** | **merged** → `ff6f694`; desktop guide_idle 60+60; remember kind; ONLINE ambient |
| Advanced Grammar in Use C1/C2 | `7ac41b8` (основной `eb2b3b3`) | `agent/pickle/advanced-grammar-web` | [#44](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/44) — **MERGED** `170a64d` | локально backend **289 passed**, frontend **229 passed**, e2e **54 passed**; CI 5/5 SUCCESS | Docker 2/2 pass | 20 уроков из десктопа `7252a27`; снимок для Docker + `GRAMMAR_ADVANCED_LESSONS_DIR`; «Заново» и порог 80%; релиз v0.4.0; hotfix `cc084cf` (`backend/.dockerignore`) в master, CI 5/5 SUCCESS |
| master | `cb39582` | `master` | — | — | — | + PR #40 languages API (`cb39582`), 30.11 |
| Общий API языков плагинов (мобильный паритет) | `ee1475a` | `agent/pickle/set-words-i18n` | [#40](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/40) | backend pass · frontend pass · e2e fail (4× `alt-starmaps`, как на master) | 2/2 pass | **merged** → `cb39582`; локально 11 passed |
| OpenCode автопорт (10013) | `580e9b4` | `cursor/opencode-port-auto-06a2` | [#27](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/27) | **5/5 SUCCESS** | **SUCCESS** | **merged** → `33ec4cf`; автопорт + `ORION_SILENT_SAY=1` |
| Орион индикатор связи | `ce190b1` | `cursor/orion-link-indicator-dc67` | [#28](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/28) | **5/5 SUCCESS** | **SUCCESS** | **merged** → `72721c8`; health + индикатор |
| Security: texts ACL + upload limits + SSRF | *(merge master)* | `cursor/security-text-access-e31f` | [#30](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/30) | pending | pending | auth+pilot_texts/is_public; 413; SSRF; после merge master (PR27–29) |
| Орион Agents layout (no-scroll) | `202de6b` | `cursor/orion-agents-layout-15ea` | [#25](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/25) | **5/5 SUCCESS** | **SUCCESS** | **merged** Сергеем в `cc7afac` |
| S0 | — | — | [#17](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/17) | merged | — | e2e CI |
| S1 | — | — | [#18](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/18) | merged | — | зоны / EN lifecycle |
| S2 | — | — | [#19](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/19) | merged | — | Документы MVP |
| S3 | — | — | [#20](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/20) | merged | — | Эфир = чат пилотов |
| S4 (часть) | — | — | [#21](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/21), [#22](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/22) | merged | — | Орион вкладки, журнал, дзен, autoupdate; остаток — polish `task_progress` |
| CEFR / settings / no-scroll / docs matrix | — | — | [#23](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/23) | merged | — | DOCUMENTS_PARITY.md на master |
| Документы: закрытие пробелов parity | `f693ed1` | `cursor/docs-parity-gaps-84c6` | [#24](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/24) | **5/5 SUCCESS** | **SUCCESS** | корзина, шаблоны, MD-лента, import/export, find/undo, TTS |
| Эфир HUD + chat reuse / Docs `.btn`→HUD | `89c0a21` | `cursor/comm-hud-buttons-fd24` | [#29](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/29) | **5/5 SUCCESS** | **SUCCESS** | пилот↔пилот; `.btn` alias `hud-btn`; вложения; см. COMM_ETHER_WEB.md |
| S5 — English плотность/сканер | `b060267` | `s5-english-density-scanner` | [#46](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/46) | merged | — | компактный сканер, плотность, lifecycle сохранён |
| S6b — языки DE/FR/IT/ES | `5271ad2`, `ed4be7f` | `agent/pickle/s6b-languages` | — | pending | — | задел: панель + 11 подстраниц, зона `languages`; в работе |

`gh` — только чтение. Создавать/обновлять PR — `ManagePullRequest`.

## Решения (коротко)

| Когда | Решение |
| --- | --- |
| 08.11 S0–S3 | очередь и merge-запрет без явного указания Сергея |
| 08.11 10:38 | S3 Эфир = зона `comm`, не радио |
| 11.11 | master содержит PR17–22; следующий PR — от master |
| 11.11 | CEFR: данные vendored в `backend/app/data/english`; карточки без примеров показываются; страница 24; `/cefr/counts` отдельно |
| 11.11 | Документы: сверка → [DOCUMENTS_PARITY.md](./DOCUMENTS_PARITY.md) (PR #23) |
| 11.11 CI | PR #23 HEAD `679e7e5`: **GitHub 5/5 SUCCESS** (backend/frontend/e2e + Docker×2). |
| 11.11 | Эфир roadmap: рост до чата с картинками/вложениями — архитектура расширяема, реализация позже |
| 11.11 | Документы: закрытие пробелов parity (корзина, шаблоны, MD-лента, import/export, find/undo, preview, TTS); PDF=Print; visual=preview-вкладка; LLM/почта — вне очереди |
| 11.11 CI | PR #24 HEAD `f693ed1`: **GitHub 5/5 SUCCESS** (backend/frontend/e2e + Docker×2). Merge не делали. |
| 11.11 | Орион `agents`: карточка и привязка в две колонки, узкий список, evo-strip, манеры/режим во вкладках |
| 11.11 CI | PR #25 HEAD `dd9ddcc`/`202de6b`: **GitHub 5/5 SUCCESS**; merge Сергеем → master `cc7afac`. |
| 11.11 | Security backend: тексты только через cookie-пилот + `pilot_texts`; Gutenberg `is_public` (read-only без полки); upload limits + epub zip-bomb; SSRF (ICY/Gutenberg/BYO). |
| 11.11 CI | PR #30 HEAD `9f35b3e`: **GitHub 5/5 SUCCESS** (backend/frontend/e2e + Docker×2). Merge не делали. |

| 11.11 CI | PR #28 HEAD `5581f87`: **GitHub 5/5 SUCCESS** (backend/frontend/e2e + Docker×2). Merge не делали. |
| 12.11 | Лаборатория web: порт desktop PR#36 — три LOD, сущность, зум к курсору, слепок, F1; зона Ctrl+0. Merge не делать. |
| 12.11 CI | PR #33 HEAD `38a7194`: **GitHub 5/5 SUCCESS** (backend/frontend/e2e + Docker×2). Merge не делали. |
| 12.11 | PR #32 guide content **merged** → master `ff6f694`. В PR #33: merge `origin/master` (без rebase/force); CHANGELOG/PROGRESS — обе записи; lab Ctrl+0 / settings Ctrl+9; Гид toggle сохранён. |
| 30.11 | PR #40 (общий API плагинов) **merged** → master `cb39582` по прямому разрешению пилота: backend/frontend/Docker зелёные, e2e красный на 4 тестах `alt-starmaps` — тот же набор падает на master `f9b51ec` (run `46211171797`). |
| 30.11 CI | PR #40 HEAD `ee1475a`: backend pass, frontend pass, Docker 2/2 pass, e2e 4 failed + 49 passed (run `46247751921`, rerun `141301240432`). Локально после merge: `pytest tests/test_language_learning.py tests/test_language_settings.py -q` — 11 passed. |

| 30.11 | Ветка gent/pickle/task-status-history (не слита): таблицы practice_task_events и course_item_progress, отметки «проработано» для слов/глаголов/уроков/упражнений, /api/teacher/coverage, сортировка непроработанных первыми, /api/english/grammar/check. Локально: targeted pytest 24 passed, compileall чисто; переводы мобильных фраз добавлены в 7 файлов mobile_i18n. |

| 30.11 | PR [#41](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/41) **merged** → master `9985495` по прямому разрешению пилота; мобильный PR [#2](https://github.com/Teslyar75/MyLingoStar/pull/2) → main `c278d59`. После merge локально: targeted pytest 24 passed, `tsc` чисто, `npm test` 3 passed. |
| 30.11 CI | PR #41 HEAD `9985495`: backend **failure** — 3 новых теста `test_course_progress` опирались на внешний каталог десктопа и на набор больше 120 слов; frontend pass, Docker 2/2 pass, e2e — известный красный baseline `alt-starmaps`. Исправление в ветке `agent/pickle/ci-course-progress-fix`: локально 5 passed, в режиме без каталога 3 passed + 2 skip. |
| 30.11 | Advanced C1/C2: PR [#44](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/44) **merged** `170a64d`; релиз `v0.4.0` `bff6127` ([заметки](https://github.com/Teslyar75/Wed_Star_Typing_Version/releases/tag/v0.4.0)), hotfix `cc084cf` (`backend/.dockerignore`) и docs `0c45756` в master. CI master: quality `46350170016`, Docker `46350169830` — success. Checkout деплоя `D:\Star_Typing\web_star_typing` обновлён до `0c45756`. Локальный `docker compose up -d --build` заблокирован нехваткой оперативной памяти на хосте: Docker Desktop не стартует, демон уходит в зомби (`com.docker.service` stopped, `wsl -l -v` таймаутится). Это ограничение машины, не код/конфиг репозиция; релиз от этого не зависит, контейнеры проверены CI `Docker 2/2 pass`. Повторять локальный запуск только по отдельному разрешению пилота. |
| 30.11 | Цепочка переноса: **десктоп → веб → мобильный**. Advanced C1/C2 сначала доводится на десктопе, веб повторяет его контент и правила проверки через общий API, мобильный потом использует веб как референс. Слияния PR и деплоя без явного разрешения Сергея не делать. |
| 02.12 | Один вход для всех языков: English становится карточкой в зоне «Иностранные языки», как в десктопе; отдельная зона `english` уходит. |
| 02.12 | Единая инфраструктура: аккаунт живёт в desktop/web/mobile. Desktop — личный и публичный клиент, web — публичная площадка (меняют только владельцы), mobile — бонус для языков и преподавателей. |
| 02.12 | Работа частями: одна порция → проверки → push в ветку на GitHub, затем следующая. |

## В работе (локально, без PR/CI)

| Полный паритет VIM | `agent/orion/web-vim-trainer` | экзамен (`exam` из базы, подсказки закрыты), песочница PRACTICE_GRID, изоляция Esc (F3), макросы `q`/`@`, строка команд `:` и `/` (режим COMMAND), `:s/old/new/[gi]` с диапазонами `%`/`N,M`/`$`, `:d`, `:N`, подсветка найденного | фронт **285 passed** (61 файл), `tsc` чисто, `npm run build` ок; backend **14 passed** (+2 skip) |

| Справка F2 (VIM) | `agent/orion/web-vim-trainer` | `VimReference.tsx`: темы из базы (`/references`, 28 тем), поиск по команде/описанию, карточка клавиши с примером, пометки «работает / упрощено / только в VIM», кнопка «К уроку»; F2 и Esc в тренажёре | фронт **269 passed**, `tsc` чисто, `npm run build` ок |

| Прогресс VIM (сервер) | `agent/orion/web-vim-trainer` | `trainer_progress` + `api_trainer_progress.py`: `GET /trainers/{t}/progress`, `POST .../lessons/{id}/done` (идемпотентно, гость — 401); фронт сливает серверный прогресс с локальным кэшем | backend **14 passed** (+2 skip); фронт **263 passed**, `tsc` чисто |

| VIM-тренажёр (веб) | `agent/orion/web-vim-trainer` | порт `vim_engine.py` → `frontend/src/lounge/vim/` (`engine.ts` состояние и движения, `operations.ts` операторы/режимы/регистры, `lessons.ts` проверка `expect`); `VimTrainer.tsx` + `VimGame.tsx`, карточка в лобби; 6 ключей в 7 языках | **17** тестов движка + **4** компонента; `tsc` чисто, `npm run build` ок, весь фронт **263 passed** |

| Задача | Ветка | Что сделано | Проверки |
| --- | --- | --- | --- |
| Колесо мыши везде, где есть ползунок | `agent/orion/web-vim-trainer` | `installNoWheelScroll` гасил колесо глобально, а работал только по белому списку зон — грамматика, склад, «Из книги», журнал в него не входили, поэтому крутился только ползунок. Белый список заменён универсальным правилом: колесо разрешено, если у элемента (или родителя) `overflow-y: auto/scroll` и контент больше окна; на краю прокрутки событие уходит выше. Списки зон оставлены только как быстрое исключение | `noWheelScroll.test.ts` **5 passed** (грамматика, языковой отсек, произвольный прокручиваемый блок, не-прокручиваемый блок, кабина не едет); фронт **318 passed** |
| Вёрстка языков как у английского | `agent/orion/web-vim-trainer` | `.lang-overview-grid` — две колонки `1.7fr / 0.95fr` и `min-height: calc(100vh - 9rem)`, как `.en-overview-grid`; страницы языка (`sets/practice/reading/review/warehouse/lists/log/settings/grammar`) получили ту же высоту, чтобы окно не сжималось сверху | фронт **318 passed**; `tsc` чисто |
| Вход своим десктопным профилем | `agent/orion/web-vim-trainer` | `POST /api/pilots/login-desktop`: PIN проверяется по профилю десктопа (`%APPDATA%\Stamina`), веб-пилот создаётся под тем же позывным; кнопка переноса больше не заблокирована без входа. Проверено на живом сервере: `George Orwell` / `1984` → 200, чужой PIN → 401 | `test_desktop_login` **3 passed** |

| Словари читаются из базы | `agent/orion/web-vim-trainer` | `_vocab()` отдаёт `DbVocabSource` (общая база), флаг `CONTENT_VOCAB_FROM_DB`; пустая таблица — откат на прежний источник. Исправлен дефект: `get_word` открывал чужую сессию и молча возвращал `None` | `test_db_vocab_switch` 4 passed; языковые API **21 passed**; на живой базе DE A1 = 306 |
| Секторы CEFR | `agent/orion/web-vim-trainer` | обзор языка: вместо частотных полос — уровни A1–C2 из `/cefr/levels` (код, число слов, «знаю N / M», 10 сегментов), как на десктопных скриншотах | `LanguagesCefrSectors.test.tsx` 4 passed; фронт **310 passed** |

| Чистка после freellmapi | `agent/orion/web-vim-trainer` | удалены три stash-дубля (патчи сохранены в `_backups/freellmapi-stashes-20261207/`); `3b4af07` НЕ влит — в нём `allow_credentials=False` (ломает cookie-сессию пилота) и жёсткий путь `D:\\Star_Typing` в compose; из WIP взят только тест `fetchLanguages`; `.gitignore` получил `*.db.bak*` (бэкапы базы по 27 МБ не попадут в индекс) | фронт **306 passed**, `git check-ignore` подтверждает игнор |

| Словари из десктопа в базу | `agent/orion/web-vim-trainer` | `seed_vocab.py` кладёт DE/ES/FR/IT из десктопных `vocab_*.json` в `content_words`/`content_examples`; `db_vocab.py` — читатель с интерфейсом десктопного `VocabSource`. **72 144 слова, 163 014 предложений**; порядок слияния уровней как у десктопа (`words.update` по slug) | `test_seed_vocab` 2 passed; сверка с десктопом по каждому уровню совпала (DE A1 306 … C2 8993) |
| Плашки языков | `agent/orion/web-vim-trainer` | `language_badge.py`: уровень по XP (300/800/1500/3000/5000) и 10 сегментов; `/api/languages` отдаёт `level/started/segments/xp`; CSS плашек — тёмная панель, скошенный угол, зелёная рамка, код и нативное имя по углам | бэкенд 4 passed; `LanguagesOverview.test.tsx` 5 passed; фронт 303 passed |
| Отсеки DE/FR/ES/IT | `agent/orion/web-vim-trainer` | `api_language_lists.py` (списки в прогрессе языка, гость 401, «Избранное» не удаляется) + вкладка `LanguagesListsPage.tsx` с созданием, импортом и экспортом | бэкенд 7 passed; страница 5 passed |
| Грамматика: прокрутка и «ЭКРАН» | `agent/orion/web-vim-trainer` | отсек языков прокручивается (единственное исключение из правила «без прокрутки»), шапка вкладок sticky; кнопка `⛶ ЭКРАН` оставляет только урок, выход — Esc или O | `GrammarScreen.test.tsx` 3 passed; фронт 303 passed |
| Вход в кабину: пробел и Enter | `agent/orion/web-vim-trainer` | пробел печатается в поле позывного; Enter/пробел принадлежат кнопке в фокусе; диалог Ориона не глушит клавиши и не блокирует Tab (`role="status"`) | фронт 303 passed, `tsc` чисто |

| Общая база (контент) | `agent/orion/web-vim-trainer` от `origin/agent/orion/web-foreign-languages` | `backend/app/content_models.py` — 10 таблиц (`content_words/examples/grammar_lessons/grammar_tables/lessons/references/strings`, `content_versions`, `trainer_progress`, `sync_events`); `backend/app/seed_content.py` — сид VIM из десктопа (55 уроков, 28 тем справки); `db.py` — регистрация моделей и починка `orion_prefs` на чистой базе; решение в `docs/web/SHARED_DATABASE.md` | `tests/test_seed_content.py` 3 passed (в т.ч. идемпотентность); `test_content_source.py`/`test_catalog.py` — как на базовой линии (4 failed/4 errors были и до правок, нужен каталог десктопа) |



| Задача | Ветка | Что сделано | Проверки |
| --- | --- | --- | --- |
| S6b — языки DE/FR/IT/ES | `agent/pickle/s6b-languages` | панель + 11 подстраниц, зона `languages`, API чтения; ключи чтения добавлены в de/ru/uk | backend **289 passed**; `localeKeys.test.ts` **6 passed** |

Источник контента — десктоп `agent/pickle/advanced-grammar-c2` (`7252a27`), оттуда же Rules/check. В вебе лежит только компактный снимок 20 JSON в `backend/app/data/english/grammar/advanced` (для Docker); `GRAMMAR_ADVANCED_LESSONS_DIR` переопределяет путь на актуальный десктоп. Команда `docker-compose.yml` монтирует `backend/app/data/english` в `/english-data`, поэтому снимок доступен без соседнего клона десктопа.

Локальные оговорки (не являются следствием этой правки):

- `python -m pytest -q`: 1 failed — `tests/test_opencode_bridge_port.py::test_pick_listening_server_skips_busy_port` (Windows разрешает bind `0.0.0.0` поверх занятого `127.0.0.1`). Проверено на чистом `master bd2731d` в отдельном worktree: падает так же.
- Playwright локально не запускать: порты 8000/5173 уже заняты старыми серверами; при `CI=1` webServer отказывается их переиспользовать, а без `CI` тот же базовый `e2e/english-hub.spec.ts` падает на экране входа. Новый `e2e/english-grammar.spec.ts` добавлен для прогона в CI.
- `npm run build` печатает пять унаследованных CSS-предупреждений (в том числе `.en-nav .btn , uppercase */` до строки 8075 `index.css`); сборка завершается успешно.

## Локальные прогоны vs CI

В отчёте всегда разделять:

- **Локально:** команда + число passed (этот агент / эта машина).
- **GitHub Actions:** URL run, conclusion success/failure/**in_progress**.

Не писать «CI зелёный», если checks ещё running.
| 03.12 | Web-языковой отсек до уровня десктопа: backend GET /api/languages/{code}/word-of-day + review/warehouse, POST review (SM-2); web adapter: update_card/mistakes/recent_attempts, attempts в to_json; frontend: review/warehouse/log реальные страницы + слово дня через общий API. Check: backend 37 passed, tsc clean, vitest 229, build ok, commit 1601354. |
| 03.12 | Английский в общем языковом отсеке: `en` добавлен в LEARNABLE_CODES, word-of-day/review/warehouse для en отвечают 200; тест на en. Проверено: test_language_learning 13 passed, test_language_settings 5 passed, compileall ok; Docker backend пересобран, стек healthy. |
