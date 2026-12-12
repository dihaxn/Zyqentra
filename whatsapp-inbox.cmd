@echo off
rem Connects the WhatsApp business number to the Zyqentra Inbox. No secret is ever shown.
rem Before the first run: copy the Meta App secret (app "Ceylolabs", App settings, Basic, Show).
rem   whatsapp-inbox.cmd                 connect, keep the current reply mode
rem   whatsapp-inbox.cmd --mode assisted connect and let short, safe replies send themselves
rem   whatsapp-inbox.cmd --check         only report
rem   whatsapp-inbox.cmd --mode assisted --lead-bot
rem                                      also ask new chats the ZyoraERP lead questions, day and night
rem   whatsapp-inbox.cmd --lead-bot-off  stop the lead questions
setlocal
cd /d "%~dp0"
node scripts\whatsapp-inbox.mjs %*
if errorlevel 1 (
  echo.
  echo Something above needs attention. Nothing secret was shown.
  pause & exit /b 1
)
echo %* | find "--check" >nul
if errorlevel 1 (
  echo Restarting the console with the new settings...
  docker compose -f deploy\docker-compose.yml up -d console
)
echo.
echo Now send "Hi" to +94 75 189 7004 from another phone and open http://127.0.0.1:3200/inbox
pause
