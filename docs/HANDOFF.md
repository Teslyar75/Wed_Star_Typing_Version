### Итог 06.12: выделение студентов и свайп в списки "Сделано/Не сделано" + удаление студентов

Цель пилота: возможность выделять студентов, отправлять свайпами в списки "Сделано/Не сделано" и удалять студентов из списков.

Сделано:
- **Бэкенд** (worktree `D:\tmp\.wt\st-web-marks`, ветка `agent/pickle/word-marks`): 
  - Добавлено поле `status` в `practice_tasks`, создана таблица `practice_task_students`
  - Эндпоинты API: `GET /api/practice/tasks/{task_id}/students`, `POST /api/practice/tasks/{task_id}/update-students`, `DELETE /api/practice/tasks/{task_id}/students/{pilot_id}`
- **Фронтенд** (ветка `agent/pickle/quick-sort`):
  - Компонент `StudentSelector.tsx` — чекбоксы с возможностью удаления студента свайпом влево
  - Компонент `SwipeStudentList.tsx` — свайп-контролл для перемещения в списки "Сделано/Не сделано"
  - Компонент `SwipeGrammarLesson.tsx` — свайп для уроков грамматики
  - Экран `GrammarScreen.tsx` — интегрирован свайп в список уроков
- **Удаление студентов**: добавлена кнопка удаления в компоненте студента, эндпоинт `DELETE /api/practice/tasks/{task_id}/students/{pilot_id}` удаляет студента из списка задачи

### Изменения в базе данных
1. Поле `status TEXT DEFAULT 'not_done'` добавлено в `practice_tasks`
2. Создана таблица `practice_task_students`:
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `task_id INTEGER NOT NULL` (ссылка на practice_tasks)
   - `pilot_id INTEGER NOT NULL` (ссылка на pilots)
   - `status TEXT DEFAULT 'not_done'`
   - `UNIQUE(task_id, pilot_id)`

### API эндпоинты

1. **GET /api/practice/tasks/{task_id}/students**
   - Возвращает список всех студентов с их статусами для задачи
   - Формат: `{"students": [{"pilot_id": N, "callsign": "XXX", "status": "done|not_done", "is_creator": true|false}]}`

2. **POST /api/practice/tasks/{task_id}/update-students**
   - Обновляет статусы выделенных студентов
   - Тело: `{"selected_ids": [1, 2, 3], "new_status": "done"}`

3. **DELETE /api/practice/tasks/{task_id}/students/{pilot_id}**
   - Удаляет студента из списка задачи
   - Параметр пути: `pilot_id` — ID студента для удаления

### Фронтенд компоненты

1. **StudentSelector.tsx** — показывает студентов с чекбоксами и кнопкой удаления
   - Тапает на нике → переключает галочку ✓
   - Свайп влево на элементе → вызывает удаление студента

2. **SwipeStudentList.tsx** — свайп-контролл для отправки в списки "Сделано/Не сделано"
   - Свайп вправо → "Сделано"
   - Свайп влево → "Не сделано"

3. **SwipeGrammarLesson.tsx** — свайп для уроков грамматики
   - Свайп вправо → "Знаю"
   - Свайп влево → "Не знаю"

4. **GrammarScreen.tsx** — обновлен с интеграцией свайпа уроков

### Как использовать после перезапуска:

1. **Практика**: Откройте задачу
   - Видите чекбоксы рядом с никами студентов
   - Тапайте на нике → галочка appears/disappears
   - Свайп влево на строке студента → студент удаляется из списка задачи
   - Свайп вправо/влево на выделенных студентах → отправка в списки "Сделано/Не сделано"

2. **Грамматика**: В списке уроков
   - Свайп вправо → урок помечается как "Знаю"
   - Свайп влево → урок помечается как "Не знаю"

---
**Проект обновлен и готов к тестированию!**
Добавлен файл `.env` с настройками EXPO_PUBLIC_API_URL для подключения мобильного приложения к бэкенду.