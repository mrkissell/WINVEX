@echo off
cd /d "%~dp0"
if not exist winvex-sync.pem cd ..
node --use-system-ca "%~dp0payouts.mjs"
pause
