@echo off
title HQ Work Launcher
cd /d "%~dp0"

echo [HQ Work] Starting Python Local Engine (port 8765)...
start "HQ Work Engine" /min cmd /c "cd /d %~dp0backend && python main.py"

timeout /t 2 /nobreak > nul

echo [HQ Work] Starting Electron + Vite Desktop App...
cd /d "%~dp0frontend"
npm run dev
