@echo off
title HQ Work Launcher
cd /d "%~dp0"

set "PY_CMD=python"
if exist "%~dp0venv\Scripts\python.exe" set "PY_CMD=%~dp0venv\Scripts\python.exe"
if exist "%~dp0.venv\Scripts\python.exe" set "PY_CMD=%~dp0.venv\Scripts\python.exe"
if exist "%~dp0backend\venv\Scripts\python.exe" set "PY_CMD=%~dp0backend\venv\Scripts\python.exe"

echo [HQ Work] Starting Python Local Engine (port 8765)...
start "HQ Work Engine" /min cmd /c "cd /d %~dp0backend && "%PY_CMD%" main.py"

timeout /t 2 /nobreak > nul

echo [HQ Work] Starting Electron + Vite Desktop App...
cd /d "%~dp0frontend"
npm run dev
