# Star Typing Web — остановить локальные uvicorn/Vite и освободить порты 8000/5173.
# Запуск: stop-web-nodocker.cmd. Для проверки без остановки: -WhatIf.

param([switch]$WhatIf)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$ports = @(8000, 5173)
Write-Host "=== Star Typing Web — остановка ===" -ForegroundColor Cyan

function Stop-PortOwner([int]$Port) {
    $connections = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
    if ($connections.Count -eq 0) {
        Write-Host "Порт ${Port}: сервера нет." -ForegroundColor DarkGray
        return
    }

    foreach ($connection in $connections) {
        $processId = [int]$connection.OwningProcess
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId" -ErrorAction SilentlyContinue
        if (-not $process) {
            Write-Host "Порт ${Port}: PID $processId не найден в системе." -ForegroundColor Yellow
            continue
        }

        $commandLine = [string]$process.CommandLine
        $looksOurs = ($process.Name -in @("python.exe", "pythonw.exe", "node.exe", "npm.cmd", "cmd.exe")) -and
                     ($commandLine -match "uvicorn|vite|npm|web_star_typing|app\.main:app")

        if (-not $looksOurs) {
            Write-Host "Порт ${Port}: PID $processId ($($process.Name)) не похож на наш сервер — пропускаю." -ForegroundColor Yellow
            Write-Host "  $commandLine" -ForegroundColor DarkGray
            continue
        }

        Write-Host "Порт ${Port}: остановка PID $processId ($($process.Name))..." -ForegroundColor Green
        if ($WhatIf) {
            Write-Host "  WHATIF: taskkill /PID $processId /T /F" -ForegroundColor DarkGray
        } else {
            & taskkill.exe /PID $processId /T /F 2>&1 | Out-Null
        }
    }
}

foreach ($port in $ports) {
    Stop-PortOwner -Port $port
}

if ($WhatIf) {
    Write-Host "Проверка завершена: ничего не остановлено." -ForegroundColor Cyan
    exit 0
}

$busy = @()
for ($i = 0; $i -lt 10; $i++) {
    $busy = @($ports | ForEach-Object { Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue })
    if ($busy.Count -eq 0) { break }
    Start-Sleep -Seconds 1
}

if ($busy.Count -gt 0) {
    Write-Host "Порты всё ещё заняты — проверь диспетчер задач." -ForegroundColor Red
    $busy | Select-Object LocalPort, OwningProcess | Format-Table -AutoSize
    exit 1
}

Write-Host "Готово: порты 8000 и 5173 свободны." -ForegroundColor Green
