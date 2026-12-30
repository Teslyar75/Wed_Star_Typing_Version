# Интеграция клиентов: веб, десктоп, «Мобильный модуль»

Общая точка — сервер (`backend/`). Модуль (New_MyLingoStar) встроен как iframe
`/mobile-module/` того же адреса. Узел карты десктопа: `lang-mobile-module`.

## Модуль внутри веба

Cookie `st_token` общая, поэтому второго входа нет. Файлы:
`frontend/src/mobileModule/moduleBridge.ts` (протокол), `useModuleBridge.ts` (связь).
Сообщения принимаются только от своего iframe и своего адреса.

| Направление | Сообщение | Что происходит |
|---|---|---|
| модуль → веб | `ready` | веб отвечает `context` |
| модуль → веб | `pilot` | вошли, вышли или сменили пилота: веб перечитывает профиль |
| модуль → веб | `skin`, `ui-lang` | веб применяет сразу, тему сохраняет пилоту |
| модуль → веб | `progress` | события `st-xp` и `st-progress`: счётчики обновляются, занятие не прерывается |
| веб → модуль | `context` | тема и язык интерфейса |
| веб → модуль | `pilot` | профиль сменился в вебе |
| веб → модуль | `refresh` | вернулись в окно модуля после работы в вебе (не чаще раза в 20 с) |

Все сообщения: `{source: "mylingo-module" | "star-typing-host", v: 1, type, …}`.

## API `/api/integration`

| Метод | Назначение |
|---|---|
| `POST /desktop-ticket` | вход по одноразовому билету десктопа |
| `GET`, `POST /path` | прогресс «Пути» и раскладка «Знаю / Не знаю», таблица `path_progress` |
| `GET`, `POST /sync` | весь прогресс пилота одним документом (`desktop_sync.py`) |

- Билет: десктоп кладёт SHA-256 в `pilots/<id>/web_ticket.json`, сервер читает его из
  `DESKTOP_DATA_DIR`. Действует 60 секунд и один раз. Без `DESKTOP_DATA_DIR` — 503.
- «Путь»: лучшие оценки и попытки берутся по максимуму, отметки — по времени.
- Обмен: оценки, повторы и опыт только растут; «знаю» снимается только явным
  списком `unmark`; повторная отправка ничего не меняет; чужой позывной — 409.

## Журнал занятий

Таблицы `study_events` (каждое занятие) и `study_days` (итоги дня), код — `study_log.py`.

| Метод | Назначение |
|---|---|
| `POST /api/journal` | до 500 записей с устройства; ответ `{taken, added, skipped}` |
| `GET /api/journal/days?days=14&lang=de` | итоги по дням, разделам и устройствам |

- Занятия на сайте сервер пишет сам; десктоп присылает накопленное (`stamina/journal.py`).
- Номер записи уникален у пилота: повтор и полный обмен `/api/integration/sync` её не удваивают.
- `checked` — ответ проверил сервер; присланная с устройства оценка такой отметки не имеет.
- День берётся с устройства ученика. Пауза дольше 2 минут временем занятия не считается.
- Свои тексты, речь и чаты в журнал не попадают; удаление пилота удаляет и журнал.

## Достижения

Правила — `backend/app/achievements.py`, побайтно тот же файл, что `stamina/achievements.py`; совпадение
проверяет `tests/test_achievements.py`. Решение принимает сервер (`api_achievements.py`) по журналу занятий и таблицам прогресса.

| Метод | Назначение |
|---|---|
| `GET /api/achievements?lang=de` | весь список и участие в рейтинге; `lang` добавляет цели ещё не начатого языка |
| `POST /api/achievements/check` | только новое; сайт спрашивает раз в 30 секунд и при смене раздела |
| `POST /api/achievements` | обмен с приложением: присылает полученное, забирает общий список |
| `PUT /api/achievements/rating` | показывать меня в общем рейтинге; по умолчанию нет |
| `GET /api/achievements/data` | мои данные файлом JSON, без паролей и ключей |

- Полученное не отбирается, даже если условия изменятся.
- Присланное приложением хранится с источником `device`; увидев подтверждение у себя, сервер ставит `server`.
- Известна более ранняя дата — берётся она. Дата неизвестна — «получено раньше» (`source` с `-before`).
- `/api/v1/leaderboard` показывает только тех, кто включил участие.
- Удаление пилота стирает все его строки (`personal_data.py`): таблицы с `pilot_id` находятся по схеме.
- Мобильное приложение пока не показывает достижения; занятия из него учитываются через журнал.

## «Путь» в стандартной версии

Уроки A1–C2 собирает `backend/app/lesson_path.py` — тот же файл лежит в десктопе
(`stamina/languages/lesson_path.py`), правки вносить в оба. API — `backend/app/api_path.py`:

| Метод | Назначение |
|---|---|
| `GET /api/languages/{code}/path?level=A1` | уроки уровня со статусами |
| `GET …/path/{level}/{n}`, `…/{n}/card?key=` | урок и карточка |
| `POST …/path/{level}/{n}/result` | оценка речи или отметка «Знаю» / «Повторить» |

Прогресс — та же таблица `path_progress`, что у модуля. В обмене с десктопом английское слово
идёт под именем (`w:case`): номера у каждой базы свои. Экран — `frontend/src/languages/PathPage.tsx`.

Вкладка «Глаголы» — `backend/app/verb_deck.py` (`GET /api/english/verbs?view=…`, `POST /api/english/verbs/progress`):
порядок и статусы считает тот же `lesson_path.verb_deck`, прогресс времён общий с «Путём» (ключ `v:<глагол>`).
Раздел глагола хранит `verb_marks`, время возврата — `returned_at`; в обмене с десктопом это `marks` и `marks_back`.

## Тренажёры

Задания и проверку считает `backend/app/drills.py`, род слов — `backend/app/genders.json`, пары
звуков и фраз — `backend/app/contrasts.json`; файлы те же, что в десктопе (`stamina/languages/`), правки вносить в оба. API — `backend/app/api_drills.py`:

| Метод | Назначение |
|---|---|
| `GET /api/languages/{code}/drills?level=&lesson=` | какие тренажёры есть и сколько пройдено |
| `GET …/drills/{dictation\|shadow\|gender\|sounds\|meaning}?level=&lesson=` | задания захода; ответа в них нет |
| `POST …/drills/{имя}/answer` | проверка на сервере, прогресс, запись в журнал с `checked` |

Прогресс — в том же `path_progress`, ключи `de:d:…`, `de:a:…`, `de:s:…`, `de:m:…`, `de:v:…`; мобильный модуль их хранит, но не показывает.
Слова диктанта с ошибками встают в повторение на сегодня.

## Язык перевода карточек

Веб называет язык интерфейса cookie `st_ui_lang`, модуль — заголовком `X-UI-Lang`. Слой
`backend/app/localize.py` подставляет перевод в ответы `/api/english`, `/api/languages/<код>`,
`/api/typing-cards`. Загрузка ленивая: открытая карточка переводится целиком, в большом наборе — первые
60 слов, остальное клиент просит через `POST /api/localize`, когда строка показалась на экране.
Переведённое навсегда остаётся в таблице `translations` — общей для всех пилотов.
`TRANSLATE_OFFLINE=1` отключает сеть.

## Обновление сборки модуля

Собирается в New_MyLingoStar (`build-mobile-module.ps1`); одна и та же сборка кладётся в
`frontend/public/mobile-module` и в `stamina/mobile_module/bundle` десктопа.

## Проверка

`backend/tests/test_integration.py`, `backend/tests/test_path.py`, `backend/tests/test_drills.py`, `frontend/src/languages/PathPage.test.tsx`, `frontend/src/mobileModule/moduleBridge.test.tsx`.

## Модули «Радиорубки»

`/radio-module/` и `/player-module/` — сборки `radio/` и `mobile/` репозитория My_Lab_Star_GO
(`build-modules.sh <frontend/public>`). Окно — тот же `MobileModuleWidget`, связь — `useMediaBridge.ts`.
Узел карты десктопа: `media-radio`.

| Направление | Сообщение | Что происходит |
|---|---|---|
| модуль → веб | `ready` | веб отвечает `context` |
| модуль → веб | `playing` | радиорубка и второй модуль замолкают |
| радио → веб | `favs {favs}` | «Мои волны» сохраняются пилоту |
| веб → модуль | `context {skin, uiLang, callsign, favs}` | при открытии и при каждом изменении |
| веб → модуль | `pause` | заиграло другое |

Источник сообщений — `star-radio-module` и `star-player-module`, станция — как в `radio.json` десктопа.
Название трека модуль спрашивает у `/api/radio/nowplaying`. На https-странице доступны только https-волны.

«На телефон» (`PhoneDialog.tsx`) показывает QR-код страницы установки; коды — `phoneApps.json`,
тот же файл в десктопе — `stamina/mobile_module/phone_apps.json`.

## Читалка и очистка книги

`/courses-module/` — «Справочник по курсам», сборка `courses/` из My_Lab_Star_GO: теория курсов и статьи внутри, серверу запросов не шлёт. Данные собирает `tools/build_handbook.py` из My_Stamina.

`/reader-module/` — сборка `reader/` из My_Lab_Star_GO. Книги берёт из `/api/library`, `/api/texts`, `/api/catalog/gutenberg`.

| Направление | Сообщение | Что происходит |
|---|---|---|
| читалка → веб | `trim {id, text, title}` | сайт спрашивает ИИ пилота: ключи к нему есть только у сайта |
| веб → читалка | `trim-plan {id, items, by, agent}` | находки; без `items` читалка ищет сама |
| читалка → веб | `trim-skip {id}` | не ждать ИИ |

| Метод | Назначение |
|---|---|
| `POST /api/texts/trim-plan` | `{text или text_id, title, ai}` → `{items, by, agent, reason}`; `ai: false` — только признаки |
| `POST /api/texts/trim` | `{text_id, ranges, title}` → новая книга на полке; `{text, ranges}` → текст |

Правила — `backend/app/book_trim.py` и `.json`, копия десктопа (`backend/tools/sync_lounge.py --check`).
