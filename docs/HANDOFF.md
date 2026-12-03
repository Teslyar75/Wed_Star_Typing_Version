# HANDOFF — зеркало отсека «Иностранные языки» (ветка agent/orion/web-foreign-languages, PR #47 draft)

Обновлено: 2026-12-03 ~19:55 (Киев). Читай по порядку: docs/web/FOREIGN_LANGUAGES_SPEC.md → docs/web/PROMPT_RULES.md → docs/web/LANGUAGE_CONTENT_ADAPTER.md → docs/web/FOREIGN_LANGUAGES_PARITY.md.

## Правила
- Десктоп (My_Stamina, Python/Tk) — единственный источник истины. Ничего не выдумывать.
- Базу слов/предложений в веб не копировать — только адаптер (ContentSource).
- Один шаг ТЗ = один коммит + сразу push. Не мерджить.
- Код десктопа для чтения: скопировать stamina/languages и stamina/english из D:\Star_Typing в _desktop_ref/ (в git не входит, в .git/info/exclude).

## Статус шагов
| Шаг | Статус | Коммит |
|---|---|---|
| ТЗ + адаптер-док + правила | готово | 36bff2b, 3045646 |
| S0 аудит (PARITY.md) | готово, НЕ верифицирован (в таблице есть ошибки: напр. сетка десктопа = 5 карточек en/de/fr/it/es) | f6d74ae |
| SA ContentSource (local) | коммит есть; 3 теста падали (изоляция тестов + isinstance Protocol) — шаг FIX в работе | f53957f |
| FIX тесты SA | в работе (nemotron-3-ultra-550b) | — |
| S1..S11 | не начаты | — |

## Как продолжить
Модели: freellmapi/nemotron-3-ultra-550b (работает), freellmapi/auto (работает), opencode/deepseek-v4.1-flash-free; big-pickle и gpt-oss-120b не годятся (зависание / лимит контекста). Запуск: `opencode run -m <модель> --auto "Read docs/web/PROMPT_RULES.md and follow it exactly. Your assigned step: S1."` из корня worktree, ТОЛЬКО в консольной сессии (из скрытого процесса bash модели падает uv_spawn). Таймаут прогона ≤ 25 мин. Проверка: frontend `npx tsc --noEmit && npx vitest run`; backend `python -m pytest -q tests/test_content_source.py tests/test_language_learning.py tests/test_language_settings.py`.
Не запускать два драйвера одновременно (уже было).
