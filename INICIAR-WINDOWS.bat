@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 ou superior nao encontrado. Instale a versao LTS e abra novamente.
  pause
  exit /b 1
)
start "Desapega Hybrid" cmd /k "node src/server.js"
timeout /t 2 >nul
start "" "http://127.0.0.1:4177"
