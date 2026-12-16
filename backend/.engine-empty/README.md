# Заглушка для STAMINA_REPO_HOST

Здесь нет движка языков. Если веб запущен без соседнего десктопного клона
(папка `stamina/languages/core`), раздел «Иностранные языки» отвечает 503
(`engine_unavailable`), а остальной сайт работает как обычно.

Чтобы включить языки, укажите путь к десктопному репозиторию:

```bash
STAMINA_REPO_HOST=/path/to/My_Stamina ./start.sh
```

или в `docker-compose.yml` замените `${STAMINA_REPO_HOST:-./backend/.engine-empty}`.
Скрипты `start.sh` и `start-star-typing-web.bat` находят соседний клон сами:
`../My_Stamina`, `..`, `../My_New_Stamina` — где есть `stamina/languages/core`.
