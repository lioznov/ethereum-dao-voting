@echo off
cd /d "%~dp0"
if not exist node_modules\web3 (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
echo Open http://127.0.0.1:8080/ in your MetaMask browser after compilation.
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
