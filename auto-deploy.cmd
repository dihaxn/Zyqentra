@echo off
rem Auto-deploy: keeps Zyqentra on this PC on the newest version of main from GitHub.
rem Double-click for a menu, or pass: install, uninstall, status, now.
rem The work is done by scripts\auto-deploy.ps1; see docs\DEPLOYMENT.md.
setlocal
cd /d "%~dp0"
set ACTION=%~1
if not "%ACTION%"=="" goto run

echo.
echo   Zyqentra auto-deploy
echo   --------------------
echo   1. Turn ON   (this PC updates itself after every push to GitHub)
echo   2. Turn OFF
echo   3. Show status
echo   4. Update now
echo.
set CHOICE=
set /p CHOICE=Type a number and press Enter:
if "%CHOICE%"=="1" set ACTION=install
if "%CHOICE%"=="2" set ACTION=uninstall
if "%CHOICE%"=="3" set ACTION=status
if "%CHOICE%"=="4" set ACTION=now
if "%ACTION%"=="" (
  echo Nothing chosen.
  pause & exit /b 1
)
echo.

:run
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\auto-deploy.ps1" %ACTION%
set RESULT=%errorlevel%
echo.
if "%~1"=="" pause
endlocal & exit /b %RESULT%
