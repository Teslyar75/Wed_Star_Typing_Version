# HANDOFF — зеркало отсека «Иностранные языки»
Ветка: `agent/orion/web-foreign-languages`. PR (draft, не сливать): https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/47
Обновлено: 2026-12-03 ~21:05 (Europe/Kiev).

Читать по порядку: `docs/web/FOREIGN_LANGUAGES_SPEC.md` → `docs/web/PROMPT_RULES.md` → `docs/web/LANGUAGE_CONTENT_ADAPTER.md` → `docs/web/FOREIGN_LANGUAGES_PARITY.md`.

## Правила
- Десктоп (My_Stamina, Python/Tk, `_desktop_ref/`) — единственный источник истины. Ничего не выдумывать.
- Базу слов/предложений в веб не копировать — только адаптер (`ContentSource`).
- Один шаг ТЗ = один коммит + сразу `git push origin agent/orion/web-foreign-languages`. Не мерджить.
- Код десктопа: скопировать `stamina/languages` и `stamina/english` из `D:\Star_Typing` в `_desktop_ref/` (в git не входит).

## Статус шагов
| Шаг | Статус | Коммит |
|---|---|---|
| ТЗ + архитектура адаптера + правила | готово | 36bff2b, 3045646 |
| S0 аудит PARITY.md | готово, таблица НЕ верифицирована (есть ошибки; сетка десктопа = 5 карточек en/de/fr/it/es) | f6d74ae |
| SA ContentSource (режим local) | готово | f53957f |
| FIX тесты SA (изоляция + Protocol) | готово, pytest зелёный | 37d0767 |
| S1 сетка + шапка + вкладки | частично: `4efa45e` запушен; `npx tsc --noEmit` красный — `LangCode` включает `"en"`, страницы book/log/settings/grammar принимают только `"de"\|"es"\|"fr"\|"it"`. По десктопу клик по en должен открывать родной отсек английского, а не эти страницы. auto закоммитил с красным tsc; nemotron-3-ultra-550b таймаут без правок; deepseek-v4.1-flash-free в работе. | 4efa45e |
| S2–S11 | не начаты | — |

## Как продолжить
1. Довести S1: исправить tsc (en не передавать в страницы DE/FR/IT/ES; клик по EN → существующий английский отсек), `npx tsc --noEmit && npx vitest run`, коммит `feat(languages): S1 ...`, сразу push.
2. Дальше S2 (ОБЗОР) и т.д. по SPEC. Данные только через адаптер.
3. Модели: `freellmapi/auto` и `freellmapi/nemotron-3-ultra-550b` отвечают; `opencode/deepseek-v4.1-flash-free` часто молчит; `big-pickle` зависает. Запуск только в обычной консоли (`opencode run -m … --auto "…"`), не из скрытого процесса (иначе `uv_spawn`). Таймаут ≤ 20 мин. Не запускать два драйвера сразу.
4. Worktree: `D:\tmp\stw-languages`. Драйвер: `D:\tmp\stw-lang-logs\driver2.ps1`.
