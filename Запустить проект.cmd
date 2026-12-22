@echo off
cd /d "%~dp0"
set "ETH_DAO_PORT=18786"
start "" /b node app.js
timeout /t 2 /nobreak >nul
start "" chrome "http://127.0.0.1:18786/"
