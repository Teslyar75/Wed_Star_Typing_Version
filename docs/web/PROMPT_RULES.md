# Инструкция исполнителю (русский, строго)

Ты работаешь в git-ветке `agent/orion/web-foreign-languages` репозитория веб-версии Star Typing. Цель — зеркально повторить отсек «Иностранные языки» десктопа (Python/Tk, лежит в `_desktop_ref/`) в вебе.

1. Прочитай целиком `docs/web/FOREIGN_LANGUAGES_SPEC.md`. Правила там обязательны.
2. Выполни ТОЛЬКО тот шаг, номер которого назван в задании (S0, S1, ...). Не начинай следующий.
3. Перед кодом прочитай соответствующие файлы десктопа из `_desktop_ref/` ПОЛНОСТЬЮ (не по заголовкам). Не выдумывай ничего, чего нет в десктопе. Если что-то перенести 1:1 нельзя — запиши в `docs/web/FOREIGN_LANGUAGES_PARITY.md` как «пробел» с причиной.
4. Запускай проверки шага (tsc, vitest, при backend — pytest из спецификации). Если `node_modules` нет — `cd frontend && npm ci`. Для backend: `python -m pip install -r backend/requirements.txt pytest` при необходимости.
5. Обнови `docs/web/FOREIGN_LANGUAGES_PARITY.md` и строку шага в «Логе шагов» спецификации (шаг, твоя модель, SHA, результат тестов).
6. Сделай ОДИН коммит: `git add -A -- . ':!_desktop_ref'` и `git commit -m "feat(languages): <шаг> ..."`. Не пуши, не мерджи, не переключай ветки, не используй reset --hard/force.
7. Файлы вне `frontend/src/languages`, `frontend/src/i18n`, `frontend/src/shell`, `backend/app/*language*`, `backend/tests/*language*`, `docs/web` без необходимости не меняй.
8. В конце выведи краткий отчёт на русском: что сделано, какие файлы, результаты тестов, что не удалось. Если закончился лимит — закоммить что есть и напиши, на чём остановился.
