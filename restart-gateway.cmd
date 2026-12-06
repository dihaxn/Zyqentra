@echo off
cd /d "%~dp0"
start "Zyqentra Gateway" cmd /k "npm run gateway:dev"
