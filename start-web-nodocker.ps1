# Star Typing Web — запуск без Docker: локальные uvicorn + Vite.
# Existing Docker shortcut (start-web-8080.cmd) is not touched.

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$Repo     = Split-Path -Parent $MyInvocation.MyCommand.Path
$Backend  = Join-Path $Repo "backend"
$Frontend = Join-Path $Repo "frontend"
$ApiUrl   = "http://127.0.0.1:8000/api/health"
$SiteUrl  = "http://127.0.0.1:5174/"

# The web API can read the desktop pilot directory in read-only mode (profile
# import by name + PIN). The SQLite database remains backend/star_typing_web.db.
$env:DESKTOP_DATA_DIR  = Join-Path $env:APPDATA "Stamina"
$env:STAMINA_REPO_ROOT = "D:\Star_Typing"
$env:VOSK_MODEL_DIR    = "D:\Star_Typing\models\vosk-model-small-en-us-0.15"
$env:ORION_OPENCODE_RUNTIME = Join-Path $Repo ".runtime\opencode_bridge.json"
$env:ORION_OPENCODE_URL     = "http://127.0.0.1:8765"
$env:FREELLMAPI_API_KEY     = [Environment]::GetEnvironmentVariable("FREELLMAPI_API_KEY", "User")

Set-Location $Repo
Write-Host "=== Star Typing Web (без Docker) ===" -ForegroundColor Cyan

function Start-Llm {
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:31415/v1/models" -TimeoutSec 2 -Headers @{ Authorization = "Bearer $env:FREELLMAPI_API_KEY" }
        if ($r.StatusCode -eq 200) { return }
    } catch {}
    $llmExe = Join-Path $env:LOCALAPPDATA "Programs\freellmapi-desktop\FreeLLMAPI.exe"
    if (Test-Path $llmExe) {
        Write-Host "Запускаю шлюз моделей FreeLLMAPI..." -ForegroundColor Green
        Start-Process $llmExe
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep -Seconds 1
            try {
                $r = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:31415/v1/models" -TimeoutSec 2 -Headers @{ Authorization = "Bearer $env:FREELLMAPI_API_KEY" }
                if ($r.StatusCode -eq 200) { return }
            } catch {}
        }
    }
    Write-Host "FreeLLMAPI не запустился — 'Орион' ответит только подсказками." -ForegroundColor Yellow
}

function Start-Bridge {
    $port = 0
    if (Test-Path $env:ORION_OPENCODE_RUNTIME) {
        try { $port = [int](Get-Content $env:ORION_OPENCODE_RUNTIME -Raw | ConvertFrom-Json).port } catch {}
    }
    if ($port -gt 0) {
        try {
            $h = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2
            if ($h.StatusCode -eq 200) { return }
        } catch {}
    }
    $python = Join-Path $Backend ".venv\Scripts\python.exe"
    if (-not (Test-Path $python)) { return }
    New-Item -ItemType Directory -Force -Path (Join-Path $Repo ".runtime") | Out-Null
    Write-Host "Запускаю мост OpenCode для 'Ориона'..." -ForegroundColor Green
    Start-Process -FilePath $python -ArgumentList @("tools\opencode_bridge.py") -WorkingDirectory $Repo -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $Repo ".runtime\bridge_out.log") -RedirectStandardError (Join-Path $Repo ".runtime\bridge_err.log") | Out-Null
}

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
    Write-Host "Запускаю интерфейс на 127.0.0.1:5174..." -ForegroundColor Green
    Start-Process -FilePath "npm.cmd" -ArgumentList @("run", "dev", "--", "--host", "127.0.0.1", "--port", "5174", "--strictPort") -WorkingDirectory $Frontend -WindowStyle Normal
}

Start-Llm
Start-Bridge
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
