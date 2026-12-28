@echo off
cd /d "%~dp0"
if not exist node_modules\web3 (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd test
if errorlevel 1 goto failed
pause
exit /b 0
:failed
pause
exit /b 1
