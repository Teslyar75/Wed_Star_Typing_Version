# HANDOFF — зеркало отсека «Иностранные языки»
Ветка: `agent/orion/web-foreign-languages`. PR (draft, не сливать): https://github.com/Teslyar75/Wed_Star_Typing_Version/pull/47
Обновлено: 2026-12-03 ~21:37 (Europe/Kiev).

Читать по порядку: `docs/web/FOREIGN_LANGUAGES_SPEC.md` → `docs/web/PROMPT_RULES.md` → `docs/web/LANGUAGE_CONTENT_ADAPTER.md` → `docs/web/FOREIGN_LANGUAGES_PARITY.md`.

## Правила
- Десктоп (My_Stamina, Python/Tk, `_desktop_ref/`) — единственный источник истины. Ничего не выдумывать.
- **Общая база живёт локально у Сергея и пушится только в My_Stamina. В Wed_Star_Typing_Version базу не пушить ни в каком виде** (ни JSON, ни SQLite, ни выгрузки). Веб читает данные через адаптер `ContentSource` (сейчас режим `local`).
- **Хостинг (VPS) отложен. Этап 2 адаптера (`stamina-content`) не начинать**, пока не будет отдельного решения Сергея.
- Один шаг ТЗ = один коммит + сразу `git push origin agent/orion/web-foreign-languages`. Не мерджить PR #47.
- Код десктопа для чтения: скопировать `stamina/languages` и `stamina/english` из `D:\Star_Typing` в `_desktop_ref/` (в git не входит).

## Статус шагов
| Шаг | Статус | Коммит |
|---|---|---|
| ТЗ + архитектура адаптера + правила | готово | 36bff2b, 3045646; правило про базу: ea59336 |
| S0 аудит PARITY.md | готово, таблица НЕ верифицирована | f6d74ae |
| SA ContentSource (режим local) | готово | f53957f |
| FIX тесты SA | готово, pytest зелёный | 37d0767 |
| S1 сетка + шапка + вкладки | частично: `4efa45e`. tsc всё ещё красный (LangCode включает en; book/log/settings/grammar — нет). Клик по EN ещё не открывает родной отсек английского. Прогоны 10 мин: freellmapi/auto — таймаут без правок; freellmapi/nemotron-3-ultra-550b — таймаут, только чтение screen.py, без коммита. gate: tsc=2, vitest=0. | 4efa45e |
| S2–S11 | не начаты (ждём зелёный S1) | — |
| Этап 2 адаптера | не начинать (ждём хостинг) | — |

## Как продолжить
1. Довести S1 узким промптом (или дольше, чем 10 мин — модели не успевают написать код): tsc зелёный; клик по EN → проп `onOpenEnglish` / `setTab("english")` из App.tsx; не передавать `"en"` в страницы DE/FR/IT/ES; `npx tsc --noEmit && npx vitest run`; коммит + push.
2. Затем S2 и далее по SPEC, по одному шагу. Базу в веб-репо не коммитить.
3. Worktree: `D:\tmp\stw-languages`.
