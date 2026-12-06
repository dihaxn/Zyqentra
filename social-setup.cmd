@echo off
rem Creates deploy\publishing.env (if missing) and opens the two files where the social tokens go.
rem You paste the tokens yourself; nothing is sent anywhere.
cd /d "%~dp0"
if not exist deploy\publishing.env (
  copy deploy\publishing.env.example deploy\publishing.env >nul
  echo Created deploy\publishing.env
)
start "" notepad "%~dp0deploy\publishing.env"
start "" notepad "%~dp0deploy\.env"
echo Two Notepad windows opened: publishing.env (posting) and .env (reading insights).
echo Paste each value right after the = sign, with no spaces and no quotes, then press Ctrl+S.
pause
