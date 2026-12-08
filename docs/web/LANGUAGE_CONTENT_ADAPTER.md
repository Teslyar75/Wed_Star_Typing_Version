# Архитектура: общая база языков и адаптер для клиентов

Статус: проект (2026-12-03). Решение Сергея: **одна общая база карточек и предложений живёт в десктопном репозитории `Teslyar75/My_Stamina`. Веб и мобильный клиент её не копируют, а получают данные через адаптер (API-слой).**

## 1. Принципы
1. Источник истины контента — `My_Stamina` (десктоп). Копий базы в веб-репозитории нет и не будет (нельзя коммитить `vocab_*.json`, `*.sqlite`, выгрузки карточек и предложений).
2. Три клиента на одной базе: **десктоп** (личное использование, свои агенты), **веб** (публичное общение с администрацией), **мобильный** (изучение языков, группы, преподаватели).
3. UI отсека «Иностранные языки» в вебе зеркалит десктоп (ТЗ — `FOREIGN_LANGUAGES_SPEC.md`), но данные берёт только через адаптер.
4. Контент (общий, только чтение) и прогресс пилота (личный, запись) — разные сервисы и разные данные. Прогресс в контентный сервис не попадает.

## 2. Что есть сейчас (факты)
**Где лежит база в десктопе (`My_Stamina`):**
- `stamina/languages/plugins/{de,fr,it,es}/vocab_{a1,a2,b1,b2,c1,c2}.json` — по уровню CEFR, формат `{"words":[…]}`; слово: `slug, lemma, pos, language, cefr_level, frequency_rank, frequency_band, gender, translations{ru,en,…}, german/spanish (морфология), examples[{id,text,translation,source,cefr_level,word_slugs}], tags, source, verified`.
- Объём (посчитано по файлам): **DE 18 457 слов / 49 957 предложений; ES 18 725 / 46 009; FR 19 044 / 58 192; IT 16 378 / 35 934; итого ≈ 72 600 слов и ≈ 190 000 предложений**, ≈ 130 МБ JSON (самые большие файлы — C2, до 15 МБ).
- Дополнительная база Kaikki: `data/vocab_sources/kaikki/vocab.sqlite` (в git не входит), читается `stamina/languages/core/sqlite_vocab.py`; кураторские JSON приоритетнее при совпадении slug.
- Грамматика: `plugins/*/grammar_engine.py` + данные грамматики (`grammar/`, источники `sources/` — в основном DE).
- Английский живёт отдельно (`stamina/english/…`, плюс CEFR-наборы, уже vendored в веб как `backend/app/data/english`).
- Прогресс пилота: `<pilot_dir>/lang_<code>.json` (`core/progress.py`: cards, words, xp.by_day, best_streak, settings, attempts).
- Движок: `core/` (scheduler SM-2, practice, review, warehouse, reading, access, hooks).

**Как веб получает данные сегодня:** бэкенд веба (`backend/app/api_language_learning.py`, `api_languages.py`) импортирует пакет `stamina` из соседнего клона десктопа в том же процессе (`settings.repo_root()`, `STAMINA_REPO_ROOT`, в Docker — mount `/stamina-src`). Фронтенд (`frontend/src/languages/api.ts`) ходит только на `/api/languages/...` своего бэкенда. То есть **база не скопирована**, но связь «процесс-в-процесс» работает только когда рядом лежит клон десктопа — публичный хостинг и мобильный клиент так не обслужить. Адаптер закрывает этот пробел.

## 3. Целевая схема
```
 Desktop (Tk) ─────────── читает файлы/LocalSource напрямую
 Web (React) ──► Web backend (BFF + аккаунты + прогресс) ──► ContentSource ─┐
 Mobile ───────► API (тот же BFF, JWT) ───────────────────► ContentSource ─┤
                                                                            ▼
                                   LocalStaminaSource (stamina в процессе)  — этап 1
                                   HttpContentSource ─► stamina-content API — этап 2
                                                         (read-only, из релиза My_Stamina)
```
- **BFF** — существующий бэкенд веба: единственная точка для веб- и мобильного клиентов; хранит прогресс/аккаунты (изоляция по пилоту, как сейчас). Браузер никогда не обращается к контентному сервису напрямую и не получает его секреты.
- **stamina-content** — маленький read-only сервис (FastAPI + SQLite), собирается из `My_Stamina`; живёт в репо десктопа (`services/content/`), без записи. Скрипт сборки `tools/build_content_db.py` превращает `vocab_*.json` (+Kaikki) в один `content-<версия>.sqlite` (таблицы words, examples, grammar_*, FTS для поиска).

**Где хостится.** Этап 1: нигде — режим `local` (текущий импорт `stamina`). Этап 2: контейнер `stamina-content` на любом недорогом хостинге (VPS / Fly.io / Render; ориентир 1 ГБ диска, 512 МБ ОЗУ; SQLite ≈ 100–150 МБ) за CDN (Cloudflare, бесплатный план), потому что ответы GET неизменяемы в рамках версии. Домашний ПК Сергея хостом быть не может (не всегда включён). Артефакт `content-<версия>.sqlite.zst` публикуется как asset GitHub Release в `My_Stamina`; сервис забирает его при старте/по сигналу.

## 4. API контента (`/content/v1`, только GET, публичный контент)
Общее: курсорная пагинация (`limit` ≤ 100, `cursor`), фильтры в query, ответ с `ETag`.

| Метод | Путь | Что отдаёт |
|---|---|---|
| GET | `/content/v1/manifest` | `content_version`, `schema`, список языков, размеры, дата сборки, лицензии |
| GET | `/content/v1/languages` | языки: `code, name_target, name_native, flag, levels[], has_grammar, counts{words,sentences}` |
| GET | `/content/v1/languages/{lang}` | один язык + `sets[]` (колоды/наборы: `id, level, band, size, short_code`) |
| GET | `/content/v1/languages/{lang}/decks` | колоды/уроки; `?level=A1` |
| GET | `/content/v1/languages/{lang}/decks/{deck_id}/cards` | карточки колоды порциями (`PORTION` как в десктопе), `cursor, limit` |
| GET | `/content/v1/languages/{lang}/cards` | поиск/список: `?q=&level=&pos=&band=&cursor=&limit=` |
| GET | `/content/v1/languages/{lang}/cards/{slug}` | карточка целиком (морфология, переводы, примеры, теги, источник) |
| GET | `/content/v1/languages/{lang}/cards/{slug}/sentences` | предложения слова, `cursor, limit` |
| GET | `/content/v1/languages/{lang}/sentences` | предложения с пагинацией: `?level=&q=&cursor=&limit=` |
| GET | `/content/v1/languages/{lang}/grammar/levels` · `/lessons` · `/lessons/{id}` · `/tables` | грамматика (чтение) |
| POST | `/content/v1/languages/{lang}/grammar/check` | проверка ответа (без состояния, ничего не пишет) |

Формат ответов:
```json
{ "data": [ … ], "meta": { "content_version": "2026.12.0", "total": 541, "next_cursor": "eyJvIjo1MH0", "limit": 50 } }
```
Ошибка: `{"error": {"code": "not_found", "message": "…"}}` (коды машинные, строки переводит клиент, как в вебе сейчас). Перевод слова — словарь `translations{код: [..]}`; клиент выбирает `gloss_lang` с фолбэком ru → en (логика `glosses()` из десктопа).

**Прогресс — не в контентном сервисе.** Остаётся в BFF (`/api/v1/progress/{lang}`): `GET` (состояние), `POST /events` (попытки, оценки SM-2, XP; идемпотентно по `event_id`), `GET/PUT /settings`. Десктоп сохраняет прогресс локально (`lang_<code>.json`); общий формат событий — основа для будущей синхронизации (группы и преподаватели мобильного клиента читают прогресс через BFF с проверкой роли). Существующие маршруты веба `/api/languages/{code}/…` (sets, practice, review, warehouse, grammar, reading, progress, settings, word-of-day) остаются публичным контрактом клиентов и маппятся на ContentSource внутри BFF.

## 5. Авторизация
- Контент: только чтение. Контентный сервис принимает `Authorization: Bearer <service-token>` (токен хранит BFF) либо работает в приватной сети; публичных записей нет, админ-изменения базы — только через релиз `My_Stamina`.
- Веб: cookie-сессия пилота (уже есть). Мобильный: короткоживущий JWT от BFF (refresh), роли `pilot | teacher | admin`; преподаватель видит прогресс своей группы (уже есть `teacher_access`).
- Лимиты запросов по клиенту (`X-Client-Id`), защита от массового выкачивания базы (лимит страниц/минуту, максимум `limit=100`).

## 6. Версионирование
- Версия API — в пути (`/content/v1`); ломающие изменения → `/v2`, старый живёт ≥ 6 месяцев.
- Версия контента — `content_version` (`YYYY.MM.N`) в manifest, в `meta` каждого ответа и в `ETag`; релиз неизменяем.
- Схема `schema` (число) в manifest: клиент сверяет и показывает «обновите приложение», если схема новее.

## 7. Кэш
- Сервис/CDN: `Cache-Control: public, max-age=3600` для списков, `immutable` для адресов с `?v=<content_version>`; `ETag`/`If-None-Match` → 304.
- BFF: LRU в памяти (слова/колоды) + дисковый кэш по `content_version`; при смене версии сброс.
- Веб-клиент: страницы (порции) в памяти + HTTP-кэш браузера; **никаких словарей в бандле фронтенда**.
- Мобильный: офлайн-пакеты по колоде/уровню (`/decks/{id}/cards` целиком, с ETag), прогресс очередью событий.

## 8. Адаптер в бэкенде веба
Модуль `backend/app/content_source.py`:
- `class ContentSource(Protocol)`: `manifest()`, `languages()`, `language(code)`, `decks(code, level)`, `cards(code, deck_id, cursor, limit)`, `card(code, slug)`, `search(code, q, filters, cursor, limit)`, `sentences(code, …)`, `grammar_*()`.
- `LocalStaminaSource` — текущее поведение: обёртка над `plugin.load_vocab()` из импортированного `stamina` (без изменений результатов).
- `HttpContentSource` — `httpx`-клиент к `CONTENT_API_URL` (+ `CONTENT_API_TOKEN`), таймаут, 2 повтора, кэш по ETag, пагинация курсором.
- Выбор: `CONTENT_SOURCE=local|http` (по умолчанию `local`). `api_language_learning.py` обращается к источнику, а не напрямую к `_vocab()`.
- Контрактные тесты: один набор тестов прогоняется на обеих реализациях.

## 9. Этапы
1. **Адаптер, режим local** (веб): интерфейс `ContentSource` + `LocalStaminaSource`, рефакторинг `api_language_learning.py`; поведение и тесты не меняются.
2. **stamina-content** в `My_Stamina`: `tools/build_content_db.py`, сервис `services/content/` по разделу 4, тесты контракта.
3. **HttpContentSource** в вебе + `CONTENT_SOURCE=http` в docker-compose; прогон контрактных тестов на обоих режимах.
4. Хостинг и CDN, токены, мониторинг версии контента.
5. Мобильный клиент и группы/преподаватели через BFF; события прогресса, синхронизация.

## 10. Открытые вопросы (нужны решения Сергея)
- Хостинг контентного сервиса (провайдер, бюджет) — пока работает режим `local`.
- Лицензии: Kaikki — CC BY-SA 4.0, Tatoeba — CC BY: при публичной раздаче нужны атрибуция и «share-alike» (поле `source` у слов/предложений уже есть; вывод атрибуции в UI не предусмотрен десктопом — решить отдельно).
- Связь аккаунтов десктоп↔веб (ограничение из `CURSOR_HANDOFF.md`: профили не мигрировать и не удалять) — синхронизация прогресса пока вне объёма.
