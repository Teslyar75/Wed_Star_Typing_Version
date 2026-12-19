# Star Typing Web — запуск master (5 языков + словарь урока) на http://localhost:8080
# Стек проекта web_star_typing. Стек stw-vim (порт 80) не трогается.
$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$Url  = "http://localhost:8080"
Set-Location $Repo
Write-Host "=== Star Typing Web (master, порт 8080) ===" -ForegroundColor Cyan

# 1. Ветка master (без потери локальных изменений)
$branch = (git branch --show-current).Trim()
if ($branch -ne "master") {
    $dirty = git status --porcelain --untracked-files=no
    if ($dirty) {
        Write-Host "ВНИМАНИЕ: текущая ветка '$branch' с незакоммиченными изменениями. Переключение на master пропущено." -ForegroundColor Yellow
    } else {
        Write-Host "Переключаю '$branch' -> master..."
        git checkout master 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) { Write-Host "Не удалось переключиться на master. Продолжаю на '$branch'." -ForegroundColor Yellow }
    }
}
Write-Host ("Ветка: " + (git branch --show-current).Trim() + "  " + (git log -1 --oneline))

# 2. Docker
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker не запущен — стартую Docker Desktop..."
    $dd = "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
    if (Test-Path $dd) { Start-Process $dd }
    $ok = $false
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep 5; docker info *> $null; if ($LASTEXITCODE -eq 0) { $ok = $true; break } }
    if (-not $ok) { Write-Host "Docker не поднялся. Откройте Docker Desktop и запустите ярлык снова." -ForegroundColor Red; Read-Host "Enter — закрыть"; exit 1 }
}
Write-Host "Docker готов."

# 3. Переменные стека (только для этого процесса)
$env:WEB_PORT = "8080"
$env:WEB_HTTPS_PORT = "8443"
$env:STAMINA_REPO_HOST = "D:/Star_Typing"
$env:MODELS_DIR = "D:/Star_Typing/models"
$env:DESKTOP_DATA_HOST = "C:/Users/mi/AppData/Roaming/Stamina"

Write-Host "Поднимаю контейнеры web_star_typing..."
docker compose up -d 2>&1 | ForEach-Object { "$_" }
if ($LASTEXITCODE -ne 0) { Write-Host "docker compose up завершился с ошибкой." -ForegroundColor Red; Read-Host "Enter — закрыть"; exit 1 }

# 4. Ждём health и ответ сайта
$healthy = $false
for ($i = 0; $i -lt 60; $i++) {
    $st = docker compose ps --format "{{.Service}}={{.Health}}" 2>$null
    $code = 0
    try { $code = (Invoke-WebRequest -UseBasicParsing "$Url/api/health" -TimeoutSec 5).StatusCode } catch { $code = 0 }
    if ($code -eq 200) { $healthy = $true; break }
    Start-Sleep 3
}
docker compose ps --format "table {{.Name}}\t{{.Status}}\t{{.Ports}}"
if ($healthy) { Write-Host "Сайт отвечает: $Url" -ForegroundColor Green } else { Write-Host "Сайт пока не ответил, открываю браузер всё равно." -ForegroundColor Yellow }

# 5. Браузер
Start-Process $Url
Start-Sleep 4