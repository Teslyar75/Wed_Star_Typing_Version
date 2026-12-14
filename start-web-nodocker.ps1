# Star Typing Web — запуск без Docker: локальные uvicorn + Vite.
# Existing Docker shortcut (start-web-8080.cmd) is not touched.

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Repo     = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend  = Join-Path $Repo "backend"
$Frontend = Join-Path $Repo "frontend"
$ApiUrl   = "http://127.0.0.1:8000/api/health"
$SiteUrl  = "http://127.0.0.1:5173/"

# The web API can read the desktop pilot directory in read-only mode (profile
# import by name + PIN). The SQLite database remains backend/star_typing_web.db.
$env:DESKTOP_DATA_DIR  = Join-Path $env:APPDATA "Stamina"
$env:STAMINA_REPO_ROOT = "D:\Star_Typing"

Set-Location $Repo
Write-Host "=== Star Typing Web (без Docker) ===" -ForegroundColor Cyan

function Test-Url([string]$Url) {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2
        return $r.StatusCode -eq 200
    } catch {
        return $false
    }
}

function Start-Api {
    $python = Join-Path $Backend ".venv\Scripts\python.exe"
    if (-not (Test-Path $python)) {
        Write-Host "Нет backend\.venv — создаю и ставлю зависимости..." -ForegroundColor Yellow
        & python -m venv (Join-Path $Backend ".venv")
        $python = Join-Path $Backend ".venv\Scripts\python.exe"
        & $python -m pip install -r (Join-Path $Backend "requirements.txt")
    }
    Write-Host "Запускаю API на 127.0.0.1:8000..." -ForegroundColor Green
    Start-Process -FilePath $python -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000") -WorkingDirectory $Backend -WindowStyle Normal
}

function Start-Ui {
    if (-not (Test-Path (Join-Path $Frontend "node_modules"))) {
        Write-Host "Нет frontend\node_modules — выполняю npm install..." -ForegroundColor Yellow
        & npm.cmd install --prefix $Frontend
    }
    Write-Host "Запускаю интерфейс на 127.0.0.1:5173..." -ForegroundColor Green
    Start-Process -FilePath "npm.cmd" -ArgumentList @("run", "dev", "--", "--host", "127.0.0.1") -WorkingDirectory $Frontend -WindowStyle Normal
}

if (Test-Url $ApiUrl) { Write-Host "API уже запущен — не дублирую." } else { Start-Api }
if (Test-Url $SiteUrl) { Write-Host "Интерфейс уже запущен — не дублирую." } else { Start-Ui }

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    if ((Test-Url $ApiUrl) -and (Test-Url $SiteUrl)) { $ready = $true; break }
    Start-Sleep -Seconds 1
}

if ($ready) {
    Write-Host "Готово: $SiteUrl (API: $ApiUrl)" -ForegroundColor Green
} else {
    Write-Host "Сервисы ещё не ответили — смотри открытые окна API/UI." -ForegroundColor Yellow
}
Start-Process $SiteUrl
