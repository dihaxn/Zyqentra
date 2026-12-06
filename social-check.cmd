@echo off
rem Tests the Facebook, Instagram and TikTok connections. Never prints a token.
cd /d "%~dp0"
node scripts\social-check.mjs
pause
