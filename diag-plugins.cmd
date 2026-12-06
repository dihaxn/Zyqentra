@echo off
cd /d "%~dp0"
set OPENCLAW_HOME=%~dp0.openclaw-dev
set OPENCLAW_STATE_DIR=%~dp0.openclaw-dev\.openclaw
for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="OPENCLAW_GATEWAY_TOKEN" set OPENCLAW_GATEWAY_TOKEN=%%b
(node node_modules\openclaw\openclaw.mjs plugins list --verbose & echo ===INSPECT=== & node node_modules\openclaw\openclaw.mjs plugins inspect workboard & echo ===DOCTOR=== & node node_modules\openclaw\openclaw.mjs plugins doctor) > diag-plugins.log 2>&1
echo DIAG DONE >> diag-plugins.log
