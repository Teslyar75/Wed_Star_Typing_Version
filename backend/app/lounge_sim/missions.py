"""Каталоги миссий для терминальных тренажёров (Linux, PowerShell, Docker).

Извлечены 1:1 из десктопных stamina/lounge/*_trainer.py без зависимости от tkinter.
"""

from __future__ import annotations

_t = lambda s: s  # noqa: E731

LINUX_MISSIONS = [
    {
        "id": "mission_1",
        "title": "Миссия 1: Первые шаги в Bash",
        "subtitle": "pwd, whoami, id — узнай, где ты и кто ты",
        "desc": "Linux-терминал (Bash) — основной интерфейс сервера. "
                "pwd показывает текущую директорию, whoami — пользователя, "
                "id — uid и группы (по ним видно, есть ли права на sudo и docker).",
        "hint": "Задание: выполни `pwd`, `whoami` и `id`",
        "expected": ["pwd", "whoami", "id"],
        "check": lambda sim, out: "uid=" in out,
        "xp": 50,
    },
    {
        "id": "mission_2",
        "title": "Миссия 2: Файлы и каталоги",
        "subtitle": "ls, cd, cat — навигация и чтение",
        "desc": "ls -la показывает права, владельца, размер и дату. "
                "cd меняет директорию, cat выводит содержимое файла.",
        "hint": "Задание: перейди в /var/log и прочитай syslog: `cd /var/log && cat syslog`",
        "expected": ["cd /var/log && cat syslog"],
        "check": lambda sim, out: "Module boot ok" in out or "boot" in out.lower(),
        "xp": 50,
    },
    {
        "id": "mission_3",
        "title": "Миссия 3: Поиск и фильтрация",
        "subtitle": "find, grep — ищи файлы и строки",
        "desc": "find ищет файлы по имени, размеру, дате. grep ищет текст внутри файлов. "
                "Ключ -i делает поиск нечувствительным к регистру.",
        "hint": "Задание: найди ошибки в syslog: `grep -i error /var/log/syslog`",
        "expected": ["grep -i error /var/log/syslog"],
        "check": lambda sim, out: "error" in out.lower(),
        "xp": 40,
    },
    {
        "id": "mission_4",
        "title": "Миссия 4: Процессы",
        "subtitle": "ps, kill — управление процессами",
        "desc": "ps aux показывает все процессы с PID, CPU, памятью. "
                "kill -9 PID принудительно завершает процесс (по умолчанию -15 — вежливо).",
        "hint": "Задание: посмотри процессы: `ps aux`",
        "expected": ["ps aux"],
        "check": lambda sim, out: "PID" in out,
        "xp": 40,
    },
    {
        "id": "mission_5",
        "title": "Миссия 5: Сеть",
        "subtitle": "ss, ping, curl — проверка связи",
        "desc": "ss -tulpn показывает слушающие порты. ping проверяет доступность хоста. "
                "curl делает HTTP-запросы и показывает код ответа.",
        "hint": "Задание: проверь, кто слушает порт 8080: `ss -tulpn`",
        "expected": ["ss -tulpn"],
        "check": lambda sim, out: "8080" in out,
        "xp": 50,
    },
    {
        "id": "mission_6",
        "title": "Миссия 6: Службы systemd",
        "subtitle": "systemctl — управление сервисами",
        "desc": "systemctl status показывает состояние службы. "
                "start/stop/restart управляют запуском, enable — автозапуском.",
        "hint": "Задание: проверь статус orion: `systemctl status orion`",
        "expected": ["systemctl status orion"],
        "check": lambda sim, out: "active" in out.lower() or "running" in out.lower(),
        "xp": 50,
    },
    {
        "id": "mission_7",
        "title": "Миссия 7: Права доступа",
        "subtitle": "chmod, chown, ls -la — кто может читать файл",
        "desc": "У файла три тройки прав: владелец, группа, остальные. "
                "chmod 640 даёт владельцу rw, группе r, остальным ничего; "
                "chown orion:ship меняет владельца и группу.",
        "hint": "Задание: закрой журнал от посторонних: `chmod 640 /var/log/syslog`, "
                "затем проверь права `ls -la /var/log/syslog`",
        "expected": ["chmod 640 /var/log/syslog", "ls -la /var/log/syslog"],
        "check": lambda sim, out: "-rw-r-----" in out,
        "xp": 50,
    },
    {
        "id": "mission_8",
        "title": "Миссия 8: Архивы и место на диске",
        "subtitle": "tar, df, du — упаковать и проверить",
        "desc": "tar -czf архив.tar.gz папка — создать gzip-архив. "
                "df -h показывает место на дисках, du -sh — размер каталога.",
        "hint": "Задание: собери журналы в архив `tar -czf /tmp/logs.tar.gz /var/log`, "
                "затем посмотри место: `df -h`",
        "expected": ["tar -czf /tmp/logs.tar.gz /var/log", "df -h"],
        "check": lambda sim, out: "Filesystem" in out and any(
            call.startswith("tar -czf /tmp/logs.tar.gz") for call in sim.calls),
        "xp": 50,
    },
    {
        "id": "mission_9",
        "title": "Миссия 9: Конвейеры",
        "subtitle": "| и wc — посчитать, а не листать глазами",
        "desc": "Символ | отдаёт вывод левой команды на вход правой. "
                "grep | wc -l считает строки, grep | sort -u убирает повторы.",
        "hint": "Задание: посчитай ошибки одной строкой: "
                "`grep -i error /var/log/syslog | wc -l`",
        "expected": ["grep -i error /var/log/syslog | wc -l"],
        "check": lambda sim, out: out.strip().isdigit(),
        "xp": 50,
    },
    {
        "id": "mission_10",
        "title": "Миссия 10: Планировщик cron",
        "subtitle": "crontab — задания по расписанию",
        "desc": "Пять полей cron: минута, час, день, месяц, день недели. "
                "Строка `0 3 * * * /usr/local/bin/backup.sh` — каждый день в 03:00.",
        "hint": "Задание: поставь ночной бэкап "
                "`echo \"0 3 * * * /usr/local/bin/backup.sh\" | crontab -`, "
                "затем проверь список `crontab -l`",
        "expected": ['echo "0 3 * * * /usr/local/bin/backup.sh" | crontab -', "crontab -l"],
        "check": lambda sim, out: "backup.sh" in out,
        "xp": 50,
    },
    {
        "id": "mission_11",
        "title": "Миссия 11: Журнал службы",
        "subtitle": "journalctl — что было и почему упало",
        "desc": "journalctl -u <служба> показывает журнал именно этой службы. "
                "-n 20 — последние двадцать строк, --no-pager — без просмотрщика.",
        "hint": "Задание: посмотри журнал orion: `journalctl -u orion -n 20 --no-pager`",
        "expected": ["journalctl -u orion -n 20 --no-pager"],
        "check": lambda sim, out: "orion" in out,
        "xp": 40,
    },
    {
        "id": "mission_12",
        "title": "Миссия 12: Удалённый узел",
        "subtitle": "ssh — одна команда на соседней машине",
        "desc": "ssh orion@10.0.0.5 входит на удалённую машину. "
                "Команда после адреса выполняется там и сразу возвращает вывод.",
        "hint": "Задание: узнай uptime соседнего узла: `ssh orion@10.0.0.5 uptime`",
        "expected": ["ssh orion@10.0.0.5 uptime"],
        "check": lambda sim, out: "up " in out and "10.0.0.5" in out,
        "xp": 40,
    },
    {
        "id": "sandbox",
        "title": "Свободный полёт",
        "subtitle": "Попробуй любые команды из учебника",
        "desc": "Все миссии освоены. Включи режим песочницы (галочка ниже) "
                "и экспериментируй свободно — миссии не проверяются.",
        "hint": "Задание: включи галочку «Песочница · без миссий» "
                "и попробуй `ls -la /var/log | head -n 3`",
        "expected": [],
        "check": lambda sim, out: True,
        "xp": 30,
    },
]

POWERSHELL_MISSIONS = [
    {
        "id": "mission_1",
        "title": "Миссия 1: Первые команды",
        "subtitle": "Get-Process — первые шаги в Windows-терминале",
        "desc": "PowerShell — командный терминал Windows: команды пишутся "
                "глаголом и существительным. Get-Process — «получить процессы».",
        "hint": "Задание: выполни `Get-Process` и посмотри, что запущено",
        "expected": ["Get-Process"],
        "check": lambda sim, out: "pwsh" in out,
        "xp": 50,
    },
    {
        "id": "mission_2",
        "title": "Миссия 2: Службы и их состояние",
        "subtitle": "Get-Service — видит статус служб",
        "desc": "Службы Windows читаются через Get-Service: имя, статус, тип запуска. "
                "Running — работает, Stopped — стоит.",
        "hint": "Задание: `Get-Service` покажет службы и их состояние",
        "expected": ["Get-Service"],
        "check": lambda sim, out: "Status" in out,
        "xp": 50,
    },
    {
        "id": "mission_3",
        "title": "Миссия 3: Файлы и содержимое",
        "subtitle": "Get-Content и Get-ChildItem",
        "desc": "Работа с файлами: Get-Content читает строки, Get-ChildItem — каталог. "
                "-Tail 10 оставляет только последние десять строк.",
        "hint": "Задание: `Get-Content -Path C:\\ship\\app.log -Tail 10`",
        "expected": ["Get-Content -Path C:\\ship\\app.log -Tail 10"],
        "check": lambda sim, out: "app started" in out,
        "xp": 40,
    },
    {
        "id": "mission_4",
        "title": "Миссия 4: Сеть и доступность",
        "subtitle": "Test-NetConnection — проверка TCP-порта",
        "desc": "Test-NetConnection с именем и портом отвечает, доступен ли сервис. "
                "TcpTestSucceeded = True — порт открыт.",
        "hint": "Задание: `Test-NetConnection -ComputerName localhost -Port 8080`",
        "expected": ["Test-NetConnection -ComputerName localhost -Port 8080"],
        "check": lambda sim, out: "TcpTestSucceeded" in out,
        "xp": 50,
    },
    {
        "id": "mission_5",
        "title": "Миссия 5: Команды и справка",
        "subtitle": "Get-Command — каталог команд",
        "desc": "Get-Command выводит каталог команд и их типы: Cmdlet, Function, Alias. "
                "Справка по одной: Get-Help <имя>.",
        "hint": "Задание: `Get-Command` покажет команды и их типы",
        "expected": ["Get-Command"],
        "check": lambda sim, out: "CommandType" in out,
        "xp": 30,
    },
    {
        "id": "mission_6",
        "title": "Миссия 6: Остановка и перезапуск",
        "subtitle": "Stop-Process — завершение процесса",
        "desc": "Управление процессами идёт глаголами Stop-*, Start-*, Restart-*. "
                "Команда находит процесс по имени, а не по номеру.",
        "hint": "Задание: `Stop-Process -Name pwsh`",
        "expected": ["Stop-Process -Name pwsh"],
        "check": lambda sim, out: any(
            call.lower().startswith("stop-process") for call in sim.calls),
        "xp": 40,
    },
    {
        "id": "mission_7",
        "title": "Миссия 7: Модули и версии",
        "subtitle": "Get-Module, Get-PSVersion — окружение",
        "desc": "Get-Module -ListAvailable показывает установленные модули. "
                "Get-PSVersion — версия PowerShell и .NET.",
        "hint": "Задание: проверь версию: `Get-PSVersion`",
        "expected": ["Get-PSVersion"],
        "check": lambda sim, out: "PSVersion" in out,
        "xp": 30,
    },
    {
        "id": "mission_8",
        "title": "Миссия 8: Конвейер",
        "subtitle": "| передаёт объекты, Sort-Object наводит порядок",
        "desc": "Символ | передаёт результат команды дальше по цепочке. "
                "Sort-Object сортирует, Select-Object оставляет нужное.",
        "hint": "Задание: найди самого тяжёлого по CPU: "
                "`Get-Process | Sort-Object CPU -Descending | Select-Object -First 3`",
        "expected": ["Get-Process | Sort-Object CPU -Descending | Select-Object -First 3"],
        "check": lambda sim, out: "docker" in out and "|" in sim.calls[-1],
        "xp": 60,
    },
    {
        "id": "mission_9",
        "title": "Миссия 9: Фильтр по свойству",
        "subtitle": "Where-Object — «только работающие»",
        "desc": "Where-Object оставляет объекты, у которых свойство совпало. "
                "Сравнения: -eq, -ne, -gt, -lt, -like.",
        "hint": "Задание: оставь только работающие службы: "
                "`Get-Service | Where-Object Status -eq Running`",
        "expected": ["Get-Service | Where-Object Status -eq Running"],
        "check": lambda sim, out: "Running" in out and "Stopped" not in out,
        "xp": 50,
    },
    {
        "id": "mission_10",
        "title": "Миссия 10: Подсчёт объектов",
        "subtitle": "Measure-Object — Count, Sum, Average",
        "desc": "Measure-Object считает объекты и суммирует свойства: "
                "Count, Sum, Average, Maximum, Minimum.",
        "hint": "Задание: посчитай суммарный CPU: "
                "`Get-Process | Measure-Object -Property CPU -Sum`",
        "expected": ["Get-Process | Measure-Object -Property CPU -Sum"],
        "check": lambda sim, out: "Sum" in out and "Count" in out,
        "xp": 40,
    },
    {
        "id": "mission_11",
        "title": "Миссия 11: Файлы с фильтром",
        "subtitle": "Get-ChildItem -Filter — отбор по маске",
        "desc": "Get-ChildItem перечисляет файлы. -Filter отбирает по маске "
                "на стороне файловой системы, -Recurse смотрит вглубь.",
        "hint": "Задание: покажи только журналы: "
                "`Get-ChildItem C:\\ship -Filter *.log`",
        "expected": ["Get-ChildItem C:\\ship -Filter *.log"],
        "check": lambda sim, out: "app.log" in out,
        "xp": 40,
    },
    {
        "id": "mission_12",
        "title": "Миссия 12: Объекты в JSON",
        "subtitle": "ConvertTo-Json — данные для скриптов и API",
        "desc": "ConvertTo-Json превращает объекты в текст JSON, "
                "ConvertFrom-Json делает обратное. -Depth ограничивает вложенность.",
        "hint": "Задание: выгрузи службы в JSON: `Get-Service | ConvertTo-Json -Depth 2`",
        "expected": ["Get-Service | ConvertTo-Json -Depth 2"],
        "check": lambda sim, out: '"Name"' in out and '"Status"' in out,
        "xp": 50,
    },
    {
        "id": "mission_13",
        "title": "Миссия 13: Кто занял порт",
        "subtitle": "Get-NetTCPConnection — владелец соединения",
        "desc": "Get-NetTCPConnection показывает соединения и OwningProcess — "
                "PID того, кто слушает порт. Дальше его видно в Get-Process -Id.",
        "hint": "Задание: найди владельца порта 8080: "
                "`Get-NetTCPConnection -LocalPort 8080`",
        "expected": ["Get-NetTCPConnection -LocalPort 8080"],
        "check": lambda sim, out: "OwningProcess" in out,
        "xp": 40,
    },
    {
        "id": "sandbox",
        "title": "Свободный полёт",
        "subtitle": "Попробуй любые команды из учебника",
        "desc": "Все миссии освоены. Включи режим песочницы (галочка ниже) "
                "и экспериментируй свободно — миссии не проверяются.",
        "hint": "Задание: включи галочку «Песочница · без миссий» "
                "и попробуй `Get-Process | Where-Object { $_.CPU -gt 0.1 }`",
        "expected": [],
        "check": lambda sim, out: True,
        "xp": 30,
    },
]

DOCKER_MISSIONS = [
    {
        "id": "mission_1",
        "title": _t("Миссия 1: Первые шаги"),
        "subtitle": _t("Запусти контейнер и проверь, что он работает"),
        "desc": _t("Docker — это платформа для запуска приложений в изолированных контейнерах.\n"
                   "Первая команда — `docker run`. Флаг `-d` запускает в фоне (detached)."),
        "hint": _t("Задание: запусти контейнер ship/radio в фоне командой `docker run -d ship/radio`"),
        "expected": ["docker run -d ship/radio"],
        # Имя контейнера генерируется (ship_<id>), а образ называется ship/radio:
        # прежняя проверка «ship_radio в containers» и «image == radio» не срабатывала
        # никогда — первая миссия была непроходимой.
        "check": lambda sim, out: any(c.image.name == "ship/radio" for c in sim.containers.values()),
        "xp": 50,
    },
    {
        "id": "mission_2",
        "title": _t("Миссия 2: Порты и имена"),
        "subtitle": _t("Опубликуй порт и задай имя контейнеру"),
        "desc": _t("Флаг `-p HOST:CONTAINER` пробрасывает порт с хоста в контейнер.\n"
                   "Флаг `--name` задаёт понятное имя вместо случайного ID."),
        "hint": _t("Задание: запусти ship/orion на порту 9000 с именем my_orion: `docker run -d -p 9000:9000 --name my_orion ship/orion`"),
        "expected": ["docker run -d -p 9000:9000 --name my_orion ship/orion"],
        "check": lambda sim, out: any(c.name == "my_orion" and any(p.host_port == 9000 for p in c.ports) for c in sim.containers.values()),
        "xp": 50,
    },
    {
        "id": "mission_3",
        "title": _t("Миссия 3: Список контейнеров"),
        "subtitle": _t("Посмотри, какие контейнеры запущены"),
        "desc": _t("Команда `docker ps` показывает запущенные контейнеры.\n"
                   "Флаг `-a` (или `--all`) показывает все, включая остановленные."),
        "hint": _t("Задание: выполни `docker ps` и проверь, что my_orion в списке"),
        "expected": ["docker ps"],
        "check": lambda sim, out: "my_orion" in out,
        "xp": 30,
    },
    {
        "id": "mission_4",
        "title": _t("Миссия 4: Логи контейнера"),
        "subtitle": _t("Посмотри вывод работы контейнера"),
        "desc": _t("Команда `docker logs <container>` показывает stdout/stderr контейнера.\n"
                   "Можно использовать имя или ID контейнера."),
        "hint": _t("Задание: посмотри логи my_orion командой `docker logs my_orion`"),
        "expected": ["docker logs my_orion"],
        "check": lambda sim, out: "Module ready" in out or "Agent" in out,
        "xp": 30,
    },
    {
        "id": "mission_5",
        "title": _t("Миссия 5: Остановка и удаление"),
        "subtitle": _t("Останови контейнер и удали его"),
        "desc": _t("`docker stop <container>` — мягкая остановка (SIGTERM, затем SIGKILL).\n"
                   "`docker rm <container>` — удаляет остановленный контейнер.\n"
                   "Флаг `-f` (force) позволяет удалить запущенный контейнер сразу."),
        "hint": _t("Задание: останови my_orion (`docker stop my_orion`), затем удали (`docker rm my_orion`)"),
        "expected": ["docker stop my_orion", "docker rm my_orion"],
        "check": lambda sim, out: not any(c.name == "my_orion" for c in sim.containers.values()),
        "xp": 50,
    },
    {
        "id": "mission_6",
        "title": _t("Миссия 6: Образы и тома"),
        "subtitle": _t("Посмотри локальные образы и создай том для данных"),
        "desc": _t("`docker images` — список локальных образов.\n"
                   "`docker volume create <name>` — создаёт именованный том для персистентных данных.\n"
                   "Тома выживают после удаления контейнеров."),
        "hint": _t("Задание: выполни `docker images`, затем создай том `docker volume create ship_data`"),
        "expected": ["docker images", "docker volume create ship_data"],
        "check": lambda sim, out: "ship_data" in sim.volumes,
        "xp": 40,
    },
    {
        "id": "mission_7",
        "title": _t("Миссия 7: Сети и Docker Compose"),
        "subtitle": _t("Создай сеть и запусти стек через compose"),
        "desc": _t("`docker network create <name>` — создаёт пользовательскую сеть.\n"
                   "`docker compose up -d` — запускает сервисы из compose.yml в фоне.\n"
                   "Сервисы в одной сети видят друг друга по имени сервиса."),
        "hint": _t("Задание: создай сеть `docker network create shipnet`, затем `docker compose up -d orion lab base`"),
        "expected": ["docker network create shipnet", "docker compose up -d orion lab base"],
        "check": lambda sim, out: "shipnet" in sim.networks and len([c for c in sim.containers.values() if c.name.startswith("compose_")]) >= 3,
        "xp": 60,
    },
    {
        "id": "mission_8",
        "title": _t("Миссия 8: Очистка и приведение в порядок"),
        "subtitle": _t("Удали всё лишнее одной командой"),
        "desc": _t("`docker system prune` — удаляет остановленные контейнеры, неиспользуемые образы, тома и сети.\n"
                   "Флаг `-a` удаляет также неиспользуемые образы (не только dangling).\n"
                   "`--volumes` удаляет неиспользуемые тома."),
        "hint": _t("Задание: выполни `docker system prune` для очистки"),
        "expected": ["docker system prune"],
        "check": lambda sim, out: "Deleted" in out or "reclaimed" in out,
        "xp": 50,
    },
    {
        "id": "mission_9",
        "title": "Миссия 9: Данные в томе",
        "subtitle": "Том переживает контейнер",
        "desc": "`docker volume create <name>` создаёт том, `-v имя:/путь` монтирует его внутрь.\n"
                "Данные в томе останутся, даже если контейнер удалить.",
        "hint": "Задание: создай том `docker volume create radio_data`, затем запусти "
                "`docker run -d -v radio_data:/data --name radio_store ship/radio`",
        "expected": ["docker volume create radio_data",
                     "docker run -d -v radio_data:/data --name radio_store ship/radio"],
        "check": lambda sim, out: any(
            c.name == "radio_store"
            and any(vm.source == "radio_data" and vm.target == "/data" for vm in c.volumes)
            for c in sim.containers.values()
        ),
        "xp": 50,
    },
    {
        "id": "mission_10",
        "title": "Миссия 10: Переменные окружения",
        "subtitle": "-e передаёт настройку внутрь контейнера",
        "desc": "Флаг `-e KEY=VALUE` задаёт переменную окружения контейнера.\n"
                "Так приложение узнаёт режим работы, уровень логов и адреса баз.",
        "hint": "Задание: запусти `docker run -d -e LOG_LEVEL=debug --name radio_fm ship/radio`",
        "expected": ["docker run -d -e LOG_LEVEL=debug --name radio_fm ship/radio"],
        "check": lambda sim, out: any(
            c.name == "radio_fm" and c.env.get("LOG_LEVEL") == "debug"
            for c in sim.containers.values()
        ),
        "xp": 40,
    },
    {
        "id": "mission_11",
        "title": "Миссия 11: Порт и диагностика",
        "subtitle": "docker port — куда ведёт проброс",
        "desc": "`docker port <container>` показывает, какой порт хоста смотрит внутрь.\n"
                "Если снаружи «не открывается», сначала проверяют именно это.",
        "hint": "Задание: запусти `docker run -d -p 8090:8080 --name radio_web ship/radio`, "
                "затем `docker port radio_web`",
        "expected": ["docker run -d -p 8090:8080 --name radio_web ship/radio",
                     "docker port radio_web"],
        "check": lambda sim, out: "8090" in out,
        "xp": 40,
    },
    {
        "id": "mission_12",
        "title": "Миссия 12: Сборка образа",
        "subtitle": "docker build -t имя:тег .",
        "desc": "`docker build -t ship/app:1.0 .` собирает образ из Dockerfile в текущем каталоге.\n"
                "Тег — это версия: без него образ получит latest.",
        "hint": "Задание: собери образ `docker build -t ship/app:1.0 .`",
        "expected": ["docker build -t ship/app:1.0 ."],
        "check": lambda sim, out: "Successfully tagged" in out,
        "xp": 50,
    },
    {
        "id": "mission_13",
        "title": "Миссия 13: Свернуть проект",
        "subtitle": "docker compose ps и down",
        "desc": "`docker compose ps` показывает состояние сервисов проекта.\n"
                "`docker compose down` останавливает и удаляет их — стенд остаётся чистым.",
        "hint": "Задание: посмотри `docker compose ps`, затем сверни проект: `docker compose down`",
        "expected": ["docker compose ps", "docker compose down"],
        "check": lambda sim, out: not any(c.name.startswith("compose_") for c in sim.containers.values()),
        "xp": 50,
    },
    {
        "id": "sandbox",
        "title": "Свободный полёт",
        "subtitle": "Попробуй любые команды из учебника",
        "desc": "Все миссии освоены. Включи режим песочницы (галочка ниже) "
                "и экспериментируй свободно — миссии не проверяются.",
        "hint": "Задание: включи галочку «Песочница · без миссий» "
                "и попробуй `docker run -d ship/lab`, затем `docker ps`",
        "expected": [],
        "check": lambda sim, out: True,
        "xp": 30,
    },
]

MISSIONS_BY_KIND = {
    "linux": LINUX_MISSIONS,
    "powershell": POWERSHELL_MISSIONS,
    "docker": DOCKER_MISSIONS,
}
