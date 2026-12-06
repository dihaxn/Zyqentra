@echo off
rem One-time TikTok sign-in: opens TikTok, you click Allow, the tokens are saved to the env files.
cd /d "%~dp0"
node scripts\tiktok-auth.mjs connect
if errorlevel 1 ( pause & exit /b 1 )
docker compose -f deploy\docker-compose.yml up -d
pause
