@echo off
rem Run Zyqentra without Docker: install, build, then start the Gateway and the console
rem in two windows. Progress goes to zyqentra-setup.log next to this file.
cd /d "%~dp0"
set LOG=%~dp0zyqentra-setup.log
set NODE_OPTIONS=--max-http-header-size=65536
echo ==== %date% %time% > "%LOG%"
node -v >> "%LOG%" 2>&1
if errorlevel 1 ( echo Node.js not found. Install Node 24.22+ & pause & exit /b 1 )
echo --- npm install --- >> "%LOG%"
call npm install >> "%LOG%" 2>&1
if errorlevel 1 ( echo NPM INSTALL FAILED >> "%LOG%" & echo npm install failed, see zyqentra-setup.log & pause & exit /b 1 )
echo --- npm run build --- >> "%LOG%"
call npm run build >> "%LOG%" 2>&1
if errorlevel 1 ( echo BUILD FAILED >> "%LOG%" & echo Build failed, see zyqentra-setup.log & pause & exit /b 1 )
echo --- starting gateway and console --- >> "%LOG%"
start "Zyqentra Gateway" cmd /k "npm run gateway:dev"
timeout /t 20 /nobreak >nul
start "Zyqentra Console" cmd /k "set NODE_OPTIONS=--max-http-header-size=65536&& npm run dev:console"
timeout /t 20 /nobreak >nul
start "" http://localhost:3200
echo SETUP DONE >> "%LOG%"
