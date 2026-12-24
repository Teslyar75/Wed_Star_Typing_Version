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

Задания и проверку считает `backend/app/drills.py`, род слов — `backend/app/genders.json`; оба файла
те же, что в десктопе (`stamina/languages/`), правки вносить в оба. API — `backend/app/api_drills.py`:

| Метод | Назначение |
|---|---|
| `GET /api/languages/{code}/drills?level=&lesson=` | какие тренажёры есть и сколько пройдено |
| `GET …/drills/{dictation\|gender}?level=&lesson=` | задания захода; ответа по роду в них нет |
| `POST …/drills/{имя}/answer` | проверка на сервере, прогресс, запись в журнал с `checked` |

Прогресс — в том же `path_progress`, ключи `de:d:…` и `de:a:…`; мобильный модуль их хранит, но не показывает.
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
