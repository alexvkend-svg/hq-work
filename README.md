# HQ Work — Commercial Windows Desktop Workspace

Минималистичное десктопное приложение для Windows в обсидиановой палитре (`#09090B`) с бесконечным Node-холстом, процедурной ASCII-анимацией по краям, пружинной физикой (`framer-motion`), морф-кнопками и процедурным Web Audio саунд-дизайном.

## Структура проекта
```text
hq-os/
├── backend/                  # Локальный Python-движок (FastAPI + WebSocket + SQLite)
│   ├── core/
│   │   ├── auth.py           # Мульти-юзер авторизация (Supabase Auth / локальный кэш + лицензии)
│   │   └── database.py       # SQLite хранилище (%LOCALAPPDATA%\HQWork\hq_work.db)
│   ├── modules/
│   │   ├── tracker.py        # Windows API трекинг активных окон + AFK + Weekly Review
│   │   ├── radar.py          # Радар заказов СНГ (KZ, RU, BY, UA + Telegram)
│   │   └── tiktok_warmer.py  # TikTok Warmer Pro (CDP + Playwright без захвата мыши)
│   ├── main.py               # FastAPI + WebSocket сервер (127.0.0.1:8765)
│   └── requirements.txt
├── frontend/                 # Electron + React + TypeScript + Tailwind + Framer Motion
│   ├── electron/             # main.ts (автозапуск Python-движка, трей), preload.ts
│   └── src/
│       ├── components/       # NodeCanvas, AsciiEdgeEffect, MorphButton, CommandPalette, AuthOnboarding
│       ├── components/nodes/ # TrackerNodeCard, WeeklyNodeCard, RadarNodeCard, WarmerNodeCard, CustomNodeCard
│       ├── services/         # api.ts (REST + WS), sound.ts (Web Audio API)
│       └── utils/            # exportWeeklyPng.ts (9:16 PNG генератор)
├── start.bat                 # Запуск в один клик (Windows CMD)
└── start.ps1                 # Запуск в один клик (PowerShell)
```

## Быстрый старт

### 1. Установка зависимостей
```powershell
cd backend
pip install -r requirements.txt

cd ..\frontend
npm install
```

### 2. Запуск в один клик
Запустите `start.bat` (или `./start.ps1`).

### 3. Сборка `.exe` установщика
```powershell
cd frontend
npm run build:exe
```
Готовый установщик появится в `frontend/release/`.
