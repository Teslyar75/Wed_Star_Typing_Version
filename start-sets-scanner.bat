@echo off
setlocal EnableDelayedExpansion
REM Пробный экран: слева слова набора, справа сканер. Основной сайт не пересобирается.
cd /d "%~dp0"
set "DOCKER_EXE=%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
set "STAMINA_REPO_HOST=D:\Star_Typing"
set "STAMINA_REPO_ROOT=/stamina-src"
set "MODELS_DIR=D:/Star_Typing/models"

docker info >nul 2>&1
if not errorlevel 1 goto docker_ok
if not exist "%DOCKER_EXE%" goto no_docker
start "" "%DOCKER_EXE%"
echo Жду Docker...
set /a _n=0
:wait_docker
ping -n 6 127.0.0.1 >nul
docker info >nul 2>&1
if not errorlevel 1 goto docker_ok
set /a _n+=1
if !_n! GEQ 36 goto docker_fail
goto wait_docker

:no_docker
echo Docker Desktop не найден.
pause
exit /b 1

:docker_fail
echo Docker не поднялся. Откройте Docker Desktop и запустите ярлык ещё раз.
pause
exit /b 1

:docker_ok
docker compose up -d --no-build postgres backend frontend caddy

netstat -ano | findstr /R /C:":5174 .*LISTENING" >nul
if not errorlevel 1 goto open_browser
start "Star Typing Sets" cmd /k "cd /d "%~dp0frontend" && set VITE_API_TARGET=http://127.0.0.1&& npm run dev -- --port 5174 --strictPort --host 127.0.0.1"
ping -n 5 127.0.0.1 >nul

:open_browser
start "" "http://127.0.0.1:5174/?zone=languages&en=sets&crew=0"
endlocal
