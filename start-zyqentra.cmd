@echo off
cd /d "%~dp0"
set LOG=%~dp0zyqentra-setup.log
echo ==== %date% %time% > "%LOG%"
where node >> "%LOG%" 2>&1
node -v >> "%LOG%" 2>&1
if errorlevel 1 ( echo Node.js not found >> "%LOG%" & echo Node.js not found. Install Node 24.22+ & pause & exit /b 1 )
echo --- npm install --- >> "%LOG%"
call npm install >> "%LOG%" 2>&1
if errorlevel 1 ( echo NPM INSTALL FAILED >> "%LOG%" & pause & exit /b 1 )
echo --- npm run build --- >> "%LOG%"
call npm run build >> "%LOG%" 2>&1
if errorlevel 1 ( echo BUILD FAILED >> "%LOG%" & pause & exit /b 1 )
echo --- starting gateway and console --- >> "%LOG%"
start "Zyqentra Gateway" cmd /k "npm run gateway:dev"
timeout /t 15 /nobreak >nul
start "Zyqentra Console" cmd /k "npm run dev:console"
timeout /t 20 /nobreak >nul
start "" http://localhost:3200
echo SETUP DONE >> "%LOG%"
