import { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { spawn, execSync, ChildProcess } from 'node:child_process'
import http from 'node:http'
import { setupGitUpdater } from './updater'

function getExpectedEngineVersion(): string {
  const candidates = [
    path.resolve(app.getAppPath(), '..', 'version.json'),
    path.resolve(process.cwd(), '..', 'version.json'),
    path.resolve(process.cwd(), 'version.json'),
    path.resolve(process.resourcesPath || '', 'version.json'),
  ]
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'))
        if (parsed?.version) return String(parsed.version).trim()
      }
    } catch {
      // try next
    }
  }
  return '1.10'
}

function probeHttp200(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.setTimeout(800, () => {
      req.destroy()
      resolve(false)
    })
  })
}

let win: BrowserWindow | null = null
let tray: Tray | null = null
let pyProc: ChildProcess | null = null
let quitting = false
let lastBackendError = ''

const getIcon = () => {
  const candidates = [
    path.join(__dirname, '../assets/icon.ico'),
    path.join(__dirname, '../assets/icon.png'),
    path.join(app.getAppPath(), 'assets', 'icon.ico'),
    path.join(app.getAppPath(), 'assets', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.ico'),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return nativeImage.createFromPath(p)
  }
  return nativeImage.createEmpty()
}

function checkBackendHealth(): Promise<{ alive: boolean; version?: string }> {
  return new Promise((resolve) => {
    const req = http.get('http://127.0.0.1:8765/health', (res) => {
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
    req.setTimeout(800, () => {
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

function resolvePythonCommand(backendDir: string): { cmd: string; prefixArgs: string[] } {
  const rootDir = path.dirname(backendDir)
  const venvCandidates = [
    path.join(rootDir, 'venv', 'Scripts', 'python.exe'),
    path.join(rootDir, '.venv', 'Scripts', 'python.exe'),
    path.join(backendDir, 'venv', 'Scripts', 'python.exe'),
    path.join(backendDir, '.venv', 'Scripts', 'python.exe'),
  ]
  for (const cand of venvCandidates) {
    if (fs.existsSync(cand)) return { cmd: cand, prefixArgs: [] }
  }
  if (process.platform === 'win32') {
    for (const exe of ['python', 'py']) {
      try {
        execSync(`${exe} --version`, { windowsHide: true, stdio: 'ignore', timeout: 2500 })
        return { cmd: exe, prefixArgs: exe === 'py' ? ['-3'] : [] }
      } catch {
        // try next
      }
    }
  }
  return { cmd: 'python', prefixArgs: [] }
}

function notifyBackendError(msg: string) {
  lastBackendError = msg
  if (win && !win.isDestroyed()) {
    win.webContents.send('backend:error', msg)
  }
}

async function ensurePythonBackend() {
  lastBackendError = ''
  const expectedVersion = getExpectedEngineVersion()
  const health = await checkBackendHealth()
  if (health.alive && health.version === expectedVersion) {
    // Also verify new routers (e.g. AI Carousels) are mounted on the running backend
    const carouselsOk = await probeHttp200('http://127.0.0.1:8765/api/carousels/state')
    if (carouselsOk) return
  }

  if (health.alive) {
    killStalePort8765()
    await new Promise((r) => setTimeout(r, 450))
  } else {
    killStalePort8765()
  }

  const candidates = [
    path.resolve(app.getAppPath(), '..', 'backend', 'main.py'),
    path.resolve(process.cwd(), '..', 'backend', 'main.py'),
    path.resolve(process.cwd(), 'backend', 'main.py'),
    path.resolve(process.resourcesPath || '', 'backend', 'main.py'),
  ]
  const scriptPath = candidates.find((p) => fs.existsSync(p))
  if (!scriptPath) {
    notifyBackendError('Не найден backend/main.py для запуска локального движка.')
    return
  }

  const backendDir = path.dirname(scriptPath)
  const { cmd, prefixArgs } = resolvePythonCommand(backendDir)
  let stderrTail = ''
  let exitedEarly = false

  pyProc = spawn(cmd, [...prefixArgs, scriptPath], {
    cwd: backendDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  })

  pyProc.stderr?.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-1500)
  })
  pyProc.on('error', (err) => {
    exitedEarly = true
    notifyBackendError(`Ошибка запуска Python (${cmd}): ${err.message}`)
  })
  pyProc.on('exit', (code) => {
    if (!quitting && code !== 0 && code !== null) {
      exitedEarly = true
      const lines = stderrTail.trim().split(/\r?\n/).slice(-3).join(' | ')
      notifyBackendError(`Python-бэкенд завершился (код ${code}): ${lines || 'неизвестная ошибка'}`)
    }
  })

  // Poll http://127.0.0.1:8765/health every 500ms up to 15s until 200 OK
  for (let i = 0; i < 30; i++) {
    if (exitedEarly) break
    const h = await checkBackendHealth()
    if (h.alive) return
    await new Promise((r) => setTimeout(r, 500))
  }

  // Auto-install missing Python dependencies once if ModuleNotFoundError occurred
  const reqFile = path.join(backendDir, 'requirements.txt')
  if (
    exitedEarly &&
    (stderrTail.includes('ModuleNotFoundError') || stderrTail.includes('No module named')) &&
    fs.existsSync(reqFile)
  ) {
    try {
      execSync(`"${cmd}" ${prefixArgs.join(' ')} -m pip install -r "${reqFile}"`, {
        cwd: backendDir,
        windowsHide: true,
        stdio: 'ignore',
        timeout: 180000,
      })
      lastBackendError = ''
      exitedEarly = false
      stderrTail = ''
      pyProc = spawn(cmd, [...prefixArgs, scriptPath], {
        cwd: backendDir,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      })
      for (let i = 0; i < 30; i++) {
        const h = await checkBackendHealth()
        if (h.alive) return
        await new Promise((r) => setTimeout(r, 500))
      }
    } catch {
      // fall through to error notification
    }
  }

  if (!exitedEarly && !lastBackendError) {
    const lines = stderrTail.trim().split(/\r?\n/).slice(-2).join(' | ')
    notifyBackendError(
      lines
        ? `Бэкенд 127.0.0.1:8765 не ответил: ${lines}`
        : 'Бэкенд 127.0.0.1:8765 не ответил за 15 сек.',
    )
  }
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
    title: 'OBHOD Space',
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
      webviewTag: true,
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
  tray.setToolTip('OBHOD Space')
  const menu = Menu.buildFromTemplate([
    { label: 'Открыть OBHOD Space', click: () => win?.show() },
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

ipcMain.handle('backend:last-error', () => lastBackendError)

ipcMain.handle('shell:open', (_e, url: string) => {
  if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
    shell.openExternal(url)
  }
})
