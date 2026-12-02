# Очередь этапов S0–S7 (актуальный backlog)

Канон этой очереди — указания Сергея 08.11.2026 (S0→S1→S2…; 10:12 весь план разрешён).  
Не путать с историческими «S1 Горбов» / «S7 skins» в [STATUS.md](./STATUS.md).

Перед каждым этапом: точечно сверить **актуальные** web-доки + desktop 3.8.3 (`9622f3e`) **только по этому отсеку**. Переносить смысл, не Tk. Если требования существенно противоречат — остановиться и записать в [BLOCKERS.md](./BLOCKERS.md), не выдумывать фичи.

База следующего этапа = **проверенный remote HEAD** предыдущего PR, не master, пока S0–S7 не влиты.

| Этап | Статус | База | Ветка / PR |
| --- | --- | --- | --- |
| S0 e2e CI | **merged** → master | `master` | [PR #17](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/17) |
| S1 зоны / EN / lifecycle | **merged** → master | S0 | [PR #18](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/18) |
| S2 Документы MVP | **merged** → master | S1 | [PR #19](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/19) |
| S3 Эфир (чат пилотов) | **merged** → master | S2 | [PR #20](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/20) |
| S4 Орион + журнал/дзен/autoupdate | **mostly** (PR #21/#22 в master) | S3 | [PR #21](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/21), [PR #22](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/22); остаток — polish `task_progress` |
| CEFR self-contained + lazy + settings/no-scroll | in progress | master | текущий PR (`cursor/cefr-lazy-parity-acfe`) |
| S5 English плотность/сканер | не начат | — | отдельная ветка/PR |
| S6 стопор книги/главы | не начат | S5 | отдельная ветка/PR |
| S7 browser/a11y/visibility | не начат | S6 | отдельная ветка/PR |
| S6b — Мультиязычность: DE/FR/IT/ES паритеты English | не начат | S5 | отдельная ветка/PR |
| S7b — Лобби: 5 недостающих игр (Terraformer, VIM, Docker, Linux, PS) | не начат | S6b | отдельная ветка/PR |

Документы: сверка desktop↔web — [DOCUMENTS_PARITY.md](./DOCUMENTS_PARITY.md) (крупные пробелы не в этом PR).

Статус обновлять в [PROGRESS.md](./PROGRESS.md) по факту, не заранее.

---

## Общие критерии любого этапа

- Отдельная ветка `cursor/<имя>-2598` от проверенной базы. Не rebase/amend/force-push опубликованного.
- PR через `ManagePullRequest`: `base_branch` = ветка зависимости; в теле — ссылки на предыдущие PR. GitHub SoT: `stack_on` на Origin недоступен.
- Сохранить: PWA, радио-хост, скины, ContinueHub, Орион (как зону), React 19 / Vite / FastAPI.
- 4 локали (ru/uk/en/de), classic/alt, 1366×768 и 1920×1080: **страница** без прокрутки (`scrollHeight - innerHeight ≤ 1`). Внутренняя пагинация — по существующим правилам.
- Данные новых отсеков: существующий web data/API, изоляция по cookie-пилоту, тесты «чужой не читает» там, где данные личные. Эфир — **общий канал**: чужие сообщения как раз должны быть видны.
- Точечные тесты при отладке; на финальном HEAD — полный frontend + backend + e2e CI и Docker. Не skip/xfail.
- Не merge / deploy / release. Не письма, не Drive, не внешние трекеры.
- Не начинать следующие отсеки раньше своей очереди. Lab / Qoder / widget — вне очереди.

---

## S0 — e2e CI (готово)

Починить падения CI e2e: экипаж/гид/миссии/english-hub, sqlite WAL + `star_typing_web_e2e.db`, `workers: 1`.  
HEAD `462bc08`. Merge **не** делали.

## S1 — зоны / активный EN / lifecycle (готово)

Контракт зон (тогда 7, без Docs/Comm), Ctrl+1…N по `ZONE_ORDER`, abort/epoch/ResizeObserver, скрытые EN-страницы не в DOM, радио-хост всегда смонтирован.  
HEAD `7c9a276`. Зависит от PR17. Merge **не** делали.

## S2 — Документы MVP (готово)

**Цель:** зона Документы **перед Орионом**. MVP: список/создание/редактирование; безопасное автосохранение; версии 10 мин / 20; печать браузера.  
HEAD `d45e1bd` · [PR #19](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/19). Merge **не** делали.

## S3 — Эфир (чат пилотов)

**Окончательная формулировка Сергея 10:38:** не переносить все возможности Ориона или Документов. Нужна **часть, необходимая для активного общения в чате**. Не полный паритет и не клон. Цель — полноценное активное общение пилотов друг с другом (10:37), не односторонняя лента и не разговор с ИИ.

### Desktop 3.8.3 `9622f3e` (read-only) — что такое Эфир

Имя «эфир» встречается в двух местах; это **не одно и то же**:

| Что | Код / док | Смысл |
| --- | --- | --- |
| Зона **ЭФИР** | `stamina/nav.py` `ZONE_ORDER`: `comm` между `radio` и `docs`; `stamina/comm.py`, `comm_screen.py`, `comm_hook.py`; [COMM_ETHER.md](https://github.com/Teslyar75/My_Stamina/blob/9622f3e5dd2f9935a5a3dfb36b68ddbe9b3f7d1a/docs/COMM_ETHER.md); CAPABILITIES §10 | Общий канал экипажа: пилоты пишут **друг другу** |
| Подстраница радиорубки «эфир» | `radio/air`, web `radio_air` | Эфир как **вещание** станции, не чат |

Прежняя трактовка S3 как «только radio» была ошибкой созвучия. Радиорубка уже есть; её изоляция по пилоту на этой ветке **сохранена**, но это не смысл этапа.

Орион (`stamina/orion.py` / `orion_screen.py`, CAPABILITIES §11) — чат с **агентом**, задачи, архив, права. С Эфиром общая только идея «лента + ввод».

### Выбранные функции (и только они)

| Берём | Источник | Зачем для чата |
| --- | --- | --- |
| Зона `comm` в шапке, порядок как desktop: radio → **comm** → docs → orion | `nav.py` ZONE_ORDER | Отдельное назначение, Ctrl по факту длины шапки |
| Общая лента, send / messages / unread / mark_read | `comm.py` | Два пилота видят и отвечают |
| Enter / ОТПРАВИТЬ, ОБНОВИТЬ, своё ▸, цвет позывного | `comm_screen.py` | Активный ответ, не только просмотр |
| Лимиты 500 знаков / 500 сообщений; пустое отбрасывается; гость не пишет | `comm.py` / экран | Как desktop |
| Автор только из cookie; `author`/`pilot_id`/`callsign` в теле игнор | web Документы | Нельзя писать чужим именем |
| Честный статус ошибки отправки | web Документы (статус, не редактор) | Пилот видит отказ, не «тишину» |
| Список + pager + compose + копировать + открыть длинный текст | web Орион, **только экран Чат** | Без прокрутки страницы; не тащить ИИ |

### Явно не берём

- Орион: задачи, архив/поиск, настройки агента, LLM/BYO/hosted, картинки в чат, GitHub, права Командира.
- Документы: редактор, версии, печать, совместное редактирование, публикация всех личных документов, вложения-комбайн.
- Голос/видео/личные каналы, модерация флота, presence, онлайн I-001 (COMM_ETHER §5, §9).
- Переписывать радиорубку с нуля.

10:36 «как в Орионе» и 10:37 «часть Документов» читать **через 10:38**: только то, без чего чат пилотов не работает.

### Проверки S3

- Backend: два **изолированных тестовых** пилота (не Сергей): A пишет → B видит и отвечает → A видит ответ; чужое имя в теле не принимается; без cookie — 401; чужой не читает **личные документы**.
- E2E: два контекста браузера, те же сценарии; 9 зон; страница без прокрутки.
- Не слать реальные сообщения от имени Сергея.

Регрессия: Документы и Орион не ломать. Радио-хост S1 сохранить.

### Roadmap Эфира (после S3)

Базовый S3 (текст) в master. Расширение по указанию пилота: UI общения Ориона **без ИИ**, поиск/MD/экспорт из Документов, картинки в ленте (`images_json`, миграция без потери). Матрица: [COMM_ETHER_WEB.md](./COMM_ETHER_WEB.md).

## S4 — Орион: поведение, задачи + архив

В master уже влиты [PR #21](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/21) / [#22](https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/22): вкладки Ориона Chat/Agents/Archive, журнал, дзен, autoupdate.  
Остаток S4: polish поведения `task_progress` / archive (пагинация, зависание, цвет, поиск) по desktop, без исполнения PR агентом. Hosted/BYO ключи не логировать. Не добавлять платежи.

## S5 — English: плотность / сканер

Плотность экранов и сканер — по сверке desktop `stamina/english` vs `frontend/src/english/*`. Не прятать существующие подстраницы. Lifecycle abort/epoch S1 сохранить.

## S6 — стопор конца книги / главы

Порт смысла «КНИГА-стопор» (desktop, журнал WEB_PORT_PLAN): остановка на конце книги и главы в читалке/наборе. Без прокрутки страницы. Не тащить wheel_router.

## S7 — подтверждённые browser / a11y / visibility

Только **подтверждённые** улучшения (клавиатура, видимость, скрытая вкладка, фокус), **без** повторного создания уже существующих функций (HelpDrawer, keynav, `document.hidden` пауза космоса — сначала проверить, что уже есть). Не «S7 skins» из STATUS.

## S6b — Мультиязычность: DE/FR/IT/ES паритеты English

**Цель:** Довести 4 языка (DE, FR, IT, ES) до полного паритета с English-отсеком — 10 подстраниц + Сканер + карточка в сетке языков. Каждый язык — отдельная ветка/PR (порядок: DE → FR → IT → ES), база = master после S5.

### Desktop эталон (read-only)
`stamina/languages/screen.py` — `LanguagesScreen` с `SUBPAGES = [overview, sets, practice, reading, review, warehouse, book, log, settings, grammar]` + `WordScanner` (модалка) + `SectorCard` сетка 5 языков.

Каждый язык плагин: `stamina/languages/plugins/{de,fr,it,es}/`:
- `grammar_engine.py` — ленивая загрузка JSON (courses.json, tables.json, bridges.json, уровни a1.json…c2.json)
- `vocab` — SQLite (load_vocab), search/glosses/gloss_lang

### Веб-архитектура
- Единая зона `languages` в шапке (после `english`), `Ctrl+K` по факту длины шапки
- `LanguagesPanel` — корневой компонент: селектор языка (grid карточек) + ленивые подстраницы
- Роут: `/languages/:lang/:page` где `:lang` ∈ {de,fr,it,es}, `:page` ∈ SUBPAGES
- Переиспользовать English компоненты (паттерны), подменять только данные/движки:
  - `ScannerPage` — уже язык-агностичен, нужен эндпоинт `/api/languages/:lang/scan`
  - `GrammarPage` — переключаемый движок (DE/FR/ES/IT загружают свои JSON)
  - `MissionsPage` / `ReviewPage` (SM2) / `WarehousePage` / `SettingsPage` — общие, настройки из прогресса языка
  - `ReadingPage` — **новый компонент** (нет в English вебе, есть на десктопе)
  - `FromBookPage` / `LogPage` — общие паттерны

### Бэкенд
- `GET /api/languages` — реестр плагинов (уже есть в `api_languages.py`)
- `GET /api/languages/:lang/progress` — прогресс пилота по языку
- `GET /api/languages/:lang/vocab` — словарь (поиск, глоссы)
- `POST /api/languages/:lang/scan` — сканер слова (соседи, предложения, пользовательские списки)
- `GET /api/languages/:lang/grammar` — курсы/уровни/уроки (лениво: courses.json → level file → tables.json)
- `POST /api/languages/:lang/practice` — генерация миссий (MissionGenerator)
- `POST /api/languages/:lang/review` — SM2 обновление карточки
- `GET/POST /api/languages/:lang/warehouse` — склад карточек
- `GET/POST /api/languages/:lang/settings` — настройки языка

### Порядок PR (каждый язык отдельно)
1. **S6b-DE** — Немецкий (самый полный: bridges.json, grammar_page.py логика)
2. **S6b-FR** — Французский
3. **S6b-IT** — Итальянский
4. **S6b-ES** — Испанский

Каждый PR: бэкенд эндпоинты + фронтенд `LanguagesPanel` + компоненты подстраниц + тесты + e2e (2 контекста пилота, изоляция прогресса).

### Критерии готовности языка
- Сетка языков: 5 карточек (EN/DE/FR/IT/ES), клик по DE/FR/IT/ES открывает `LanguagesPanel` с табами SUBPAGES
- Все 10 подстраниц работают без прокрутки страницы (`scrollHeight - innerHeight ≤ 1`)
- Сканер: 3 колонки, фокус-режим (O/Щ), микрофон, навигация соседей
- Грамматика: ленивые уровни→уроки→вводная→теория(блоки)→упражнения(по одному)→итог, мостики RU→DE, ПРАВИЛО, ПРОВЕРЬ СЕБЯ, 80%, банк слов
- Чтение (reading): тексты с подсветкой, аудио, проверка понимания — **новый компонент**
- Настройки: все тумблеры + выборы из desktop
- CI: backend/frontend/e2e/Docker зелёные

## S7b — Лобби: 5 недостающих игр (Terraformer, VIM, Docker, Linux, PS)

**Цель:** Довести веб-лобби до паритета с десктопом — 8 игр (сейчас 3: Tetris, Snake, Breakout). База = master после S6b (все 5 языков в master).

### Desktop эталон (read-only)
`stamina/lounge/screen.py` — `GAMES` массив 8 игр, `LoungeScreen` с 3-колончной сеткой карточек, превью на canvas, запуск игры в `game_host`.

| Игра | Класс | Ключевые фичи | Общий код |
|------|-------|---------------|-----------|
| **Terraformer** | `TrainerGame` | Стратегия A1–C2, 8 уровней, отряд (до 8 юнитов), туман войны (`explored`/`visited`), 8 зданий (height/price/income/required_level), песчаный червь (след, специя, обход месторождений), изо/плоский вид (I), зум Ctrl+колесо/панорама СКМ, миссии/тревоги (24), ресурсы (кредиты/специя), blueprint save v7 | `terraformer_strategy.py` (чистая логика), `iso.py` (изо-математика), `terraformer_trainer.py` (Tk рендер) |
| **VIM Trainer** | `VimTrainerGame` | 12 уроков, интерактивная сетка, панель F2 (`vim_ref_panel.py`: 14 тем, 95 клавиш, `sim`/`partial`/`real` honesty), tools row, h/j/k/l, w/b/e, x/dw/dd, i/a/o, cw/cc, v/V, /, u, счётчики, gg/G, 0/$ | `vim_engine.py`, `vim_reference.py`, `vim_ref_panel.py`, `ref_list.py` |
| **Docker Trainer** | `DockerTrainerGame` | Терминальный симулятор, 13 миссий, панель F2 (`docker_ref_panel.py`: 11 тем, 103 команды, `sim` flag), песочница, прогресс в store | `docker_sim.py` (чистый симулятор), `docker_reference.py`, `docker_ref_panel.py` |
| **Linux Trainer** | `LinuxTrainerGame` | Терминальный симулятор (общий `terminal_sim.py`), 12 миссий, панель F2 (10 тем), пайпы/ cron/ ssh/ архивы/ systemctl | `terminal_sim.py`, `linux_reference.py`, `docker_ref_panel.py` (общий паттерн) |
| **PowerShell Trainer** | `PowerShellTrainerGame` | Терминальный симулятор, 13 миссий, панель F2 (8 тем), объекты/пайплайн/JSON/фильтры/порты | `terminal_sim.py`, `powershell_reference.py`, `docker_ref_panel.py` |

### Веб-архитектура
- `LoungePanel` — уже есть (3 игры), расширить до 8 карточек
- Каждая игра = отдельный компонент в `frontend/src/lounge/`
- Общий `GameShell` (как desktop `GameShell`) — toolbar, help (F1), zen (Ctrl+O), pause (Esc), back to lobby
- **Terraformer**: `<canvas>` рендер (iso + flat), изо-математика из `iso.py` → TS, туман/здания/червь/отряд — стейт в React/Redux или Zustand
- **VIM**: Grid engine (TS порт `vim_engine.py`), 12 уроков JSON, ReferencePanel (F2) — общий компонент
- **Terminal Trainers (3)**: Общий `TerminalSimulator` (TS порт `terminal_sim.py` — FS state, perms, pipes, cron, env, `to_dict/from_dict`), 3 набора миссий JSON, общий `ReferencePanel` (F2) с данными из `*_reference.py`

### Общие компоненты для порта
1. **ReferencePanel** (F2) — 3 колонки: темы слева (список), поиск команд по центру, карточка команды справа (cmd/desc/example/sim/theory/blurb), кнопки "→ В СТРОКУ" / "▶ ВЫПОЛНИТЬ", теория темы (3 тезиса) над списком команд. Переиспользуется: Docker, Linux, PS, VIM.
2. **TerminalSimulator** — stateful: FS (файлы с правами/владельцем/архивами), cwd, env vars, crontab, pipes `&&` `;` `|` (stdout левой → stdin правой), `serialize/deserialize` для save/load. Переиспользуется: Docker, Linux, PS.
3. **IsoMath** — порт `iso.py`: `world_to_screen`, `screen_to_world`, `tile_polygon`, `pick_tile` (math.floor), `zoom_at`, `visible_cell_bounds`, `draw_order_key`, `terrain_gz`, `surface_gz`, `wall_drop_gz`, `pick_surface`, `apply_zoom`. Для Terraformer canvas рендера.
4. **VimEngine** — порт `vim_engine.py`: сетка, курсоры, режимы, операторы, текстовые объекты, регистры (упрощённо), undo, поиск, команды.

### Порядок PR (последовательно, сложность ↓)
1. **S7b-1 ReferencePanel + TerminalSimulator** — общие блоки для 3 терминальных игр + VIM
2. **S7b-2 VIM Trainer** — 12 уроков, grid engine, ReferencePanel
3. **S7b-3 Docker Trainer** — TerminalSimulator + Docker missions + ReferencePanel
4. **S7b-4 Linux Trainer** — TerminalSimulator + Linux missions + ReferencePanel
5. **S7b-5 PowerShell Trainer** — TerminalSimulator + PS missions + ReferencePanel
6. **S7b-6 Terraformer** — IsoMath + Strategy + Canvas рендер + Missions + Blueprint save/load

### Критерии готовности каждой игры
- Карточка в лобби: превью (SVG/canvas), название, подзаголовок, описание, рекорд, кнопка "▶ ИГРАТЬ"
- Игра: полный функционал десктопа, клавиатура/мышь, нет прокрутки страницы
- Сохранение прогресса (localStorage + API `/api/lounge/scores` + `/api/lounge/save`)
- F1 — справка игры, Ctrl+O — зенид, Esc — пауза/меню, "← В ЛОББИ" — возврат
- CI: frontend тесты + e2e (запуск игры, прохождение 1 миссии, возврат в лобби)

---

## Вне очереди (не начинать)

My_Stamina, Qoder, Лаборатория, widget, новая sync-архитектура профилей, merge/deploy/release, платные зависимости, LLM on-demand. Онлайн-эфир флота (I-001) — не S3.
