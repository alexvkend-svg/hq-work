import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { spawn, execSync, ChildProcess } from 'node:child_process'
import http from 'node:http'
import { setupGitUpdater } from './updater'

const EXPECTED_ENGINE_VERSION = '2.4.0'

let win: BrowserWindow | null = null
let tray: Tray | null = null
let pyProc: ChildProcess | null = null
let quitting = false

const getIcon = () => {
  const ico = path.join(app.getAppPath(), 'build', 'icon.ico')
  const png = path.join(app.getAppPath(), 'build', 'icon.png')
  if (fs.existsSync(png)) return nativeImage.createFromPath(png)
  if (fs.existsSync(ico)) return nativeImage.createFromPath(ico)
  return nativeImage.createEmpty()
}

function checkBackendHealth(): Promise<{ alive: boolean; version?: string }> {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8765/api/health', (res) => {
      let body = ''
      res.on('data', (chunk) => (body += chunk))
      res.on('end', () => {
        try {
          const parsed = JSON.parse(body)
          resolve({ alive: res.statusCode === 200, version: parsed.version })
        } catch {
          resolve({ alive: res.statusCode === 200 })
        }
      })
    })
    req.on('error', () => resolve({ alive: false }))
    req.setTimeout(900, () => {
      req.destroy()
      resolve({ alive: false })
    })
  })
}

function killStalePort8765() {
  if (process.platform !== 'win32') return
  try {
    execSync(
      'powershell -NoProfile -Command "$c = Get-NetTCPConnection -LocalPort 8765 -ErrorAction SilentlyContinue; if ($c) { $c | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }"',
      { windowsHide: true, timeout: 4000 },
    )
  } catch {
    // ignore
  }
}

async function ensurePythonBackend() {
  const health = await checkBackendHealth()
  if (health.alive && health.version === EXPECTED_ENGINE_VERSION) return

  if (health.alive && health.version !== EXPECTED_ENGINE_VERSION) {
    killStalePort8765()
    await new Promise((r) => setTimeout(r, 400))
  }

  const candidates = [
    path.resolve(app.getAppPath(), '..', 'backend', 'main.py'),
    path.resolve(process.resourcesPath || '', 'backend', 'main.py'),
  ]
  const scriptPath = candidates.find((p) => fs.existsSync(p))
  if (!scriptPath) return

  pyProc = spawn('python', [scriptPath], {
    cwd: path.dirname(scriptPath),
    stdio: 'ignore',
    windowsHide: true,
  })
}

function terminateBackend() {
  if (pyProc && pyProc.pid && !pyProc.killed) {
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /PID ${pyProc.pid} /T /F`, { windowsHide: true, stdio: 'ignore' })
      } else {
        pyProc.kill('SIGTERM')
      }
    } catch {
      try {
        pyProc.kill()
      } catch {
        // ignore
      }
    }
    pyProc = null
  }
}

if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#09090B',
    title: 'HQ Work',
    icon: getIcon(),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#09090B',
      symbolColor: '#A1A1AA',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'))
  }

  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win?.hide()
    }
  })
}

function createTray() {
  tray = new Tray(getIcon())
  tray.setToolTip('HQ Work')
  const menu = Menu.buildFromTemplate([
    { label: 'Открыть HQ Work', click: () => win?.show() },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        quitting = true
        terminateBackend()
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
  tray.on('double-click', () => win?.show())
}

app.whenReady().then(async () => {
  await ensurePythonBackend()
  createWindow()
  createTray()
  setupGitUpdater(
    () => win,
    terminateBackend,
    (q) => {
      quitting = q
    },
  )
})

app.on('before-quit', () => {
  quitting = true
  terminateBackend()
})

app.on('will-quit', () => {
  terminateBackend()
})

ipcMain.handle('shell:open', (_e, url: string) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url)
  }
})
