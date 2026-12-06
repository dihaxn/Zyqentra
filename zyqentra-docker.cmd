@echo off
rem Start Zyqentra (OpenClaw Gateway + console) in Docker Desktop and open the console.
rem Progress goes to zyqentra-docker.log next to this file.
setlocal
cd /d "%~dp0"
set LOG=%~dp0zyqentra-docker.log
echo ==== %date% %time% > "%LOG%"

where docker >nul 2>&1
if errorlevel 1 (
  echo Docker Desktop is not installed: https://www.docker.com/products/docker-desktop/ >> "%LOG%"
  echo Docker Desktop is not installed. Get it from https://www.docker.com/products/docker-desktop/
  pause & exit /b 1
)

docker info >nul 2>&1
if errorlevel 1 (
  echo Starting Docker Desktop... >> "%LOG%"
  echo Starting Docker Desktop...
  if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
  for /l %%i in (1,1,60) do (
    timeout /t 5 /nobreak >nul
    docker info >nul 2>&1 && goto docker_ready
  )
  echo Docker Desktop did not start within 5 minutes. >> "%LOG%"
  echo Docker Desktop did not start. Open it, wait until it says "Engine running", then run this again.
  pause & exit /b 1
)
:docker_ready
echo Docker is running. >> "%LOG%"

if not exist deploy\.env (
  echo deploy\.env is missing: copy .env.example to deploy\.env and fill it in. >> "%LOG%"
  echo deploy\.env is missing: copy .env.example to deploy\.env and fill it in.
  pause & exit /b 1
)

schtasks /query /tn "Zyqentra auto-deploy" >nul 2>&1
if not errorlevel 1 (
  echo Note: auto-deploy is ON, so within a few minutes this PC goes back to the newest version on GitHub.
  echo To keep running the files in this folder instead, turn it off first with auto-deploy.cmd.
)

echo Building and starting (the first build downloads images and takes several minutes)...
echo --- docker compose up --- >> "%LOG%"
docker compose --progress plain -f deploy\docker-compose.yml up -d --build >> "%LOG%" 2>&1
if errorlevel 1 (
  echo DOCKER COMPOSE FAILED >> "%LOG%"
  echo Docker compose failed. See zyqentra-docker.log
  pause & exit /b 1
)

echo Waiting for the console... >> "%LOG%"
for /l %%i in (1,1,60) do (
  powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 http://127.0.0.1:3200/login; exit 0 } catch { exit 1 }" >nul 2>&1 && goto console_ready
  timeout /t 5 /nobreak >nul
)
echo The console did not answer yet; check: docker compose -f deploy\docker-compose.yml logs >> "%LOG%"
goto end
:console_ready
echo ZYQENTRA RUNNING >> "%LOG%"
start "" http://127.0.0.1:3200
:end
echo Done. Console: http://127.0.0.1:3200  (the agents need about a minute after start)
endlocal
