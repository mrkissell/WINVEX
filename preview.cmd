@echo off
cd /d "%~dp0"
start "" /b python -c "import time,webbrowser; time.sleep(1); webbrowser.open('http://127.0.0.1:8080')"
python app.py --demo
pause
