@echo off
rem Gets a fresh TikTok access token (they last about a day) and restarts Zyqentra so it is used.
cd /d "%~dp0"
node scripts\tiktok-auth.mjs refresh
if errorlevel 1 exit /b 1
docker compose -f deploy\docker-compose.yml up -d
