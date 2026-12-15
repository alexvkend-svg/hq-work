import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { spawn } from 'node:child_process'

export interface CmdResult {
  code: number
  stdout: string
  stderr: string
}

function runCommand(cmd: string, args: string[], cwd: string, timeoutMs = 120000): Promise<CmdResult> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      windowsHide: true,
      shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // ignore
      }
      resolve({ code: -1, stdout, stderr: stderr || 'Command timed out' })
    }, timeoutMs)

    child.stdout?.on('data', (d) => (stdout += d.toString()))
    child.stderr?.on('data', (d) => (stderr += d.toString()))
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, stdout, stderr: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? -1, stdout: stdout.trim(), stderr: stderr.trim() })
    })
  })
}

export function findGitRepoRoot(): string | null {
  const candidates = [
    path.resolve(app.getAppPath(), '..'),
    path.resolve(app.getAppPath()),
    process.cwd(),
    path.resolve(process.cwd(), '..'),
  ]
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, '.git'))) {
      return dir
    }
  }
  return null
}

export function setupGitUpdater(
  getWin: () => BrowserWindow | null,
  terminateBackend: () => void,
  setQuitting: (q: boolean) => void,
) {
  let checking = false
  let updating = false
  let lastNotifiedKey = ''

  const sendProgress = (stage: string, detail = '') => {
    getWin()?.webContents.send('update:progress', { stage, detail })
  }

  const checkUpdates = async (manual = false) => {
    if (checking || updating) {
      return { ok: false, error: 'Проверка уже выполняется' }
    }
    const repoRoot = findGitRepoRoot()
    if (!repoRoot) {
      return { ok: false, error: 'Локальный Git-репозиторий не найден' }
    }

    checking = true
    try {
      const fetchRes = await runCommand('git', ['fetch', 'origin'], repoRoot, 25000)
      if (fetchRes.code !== 0) {
        return {
          ok: false,
          error: fetchRes.stderr || 'Не удалось связаться с GitHub (проверьте интернет)',
        }
      }

      const countRes = await runCommand(
        'git',
        ['rev-list', 'HEAD..origin/main', '--count'],
        repoRoot,
        10000,
      )
      if (countRes.code !== 0) {
        return { ok: false, error: countRes.stderr || 'Ветка origin/main не найдена' }
      }

      const count = parseInt(countRes.stdout, 10) || 0
      if (count > 0) {
        const logRes = await runCommand(
          'git',
          ['log', '-1', '--pretty=format:%an: %s', 'origin/main'],
          repoRoot,
          10000,
        )
        const summary = logRes.stdout || 'Новые изменения в репозитории'
        const notifyKey = `${count}:${summary}`
        if (manual || notifyKey !== lastNotifiedKey) {
          lastNotifiedKey = notifyKey
          getWin()?.webContents.send('update:available', {
            count,
            summary,
            branch: 'main',
          })
        }
        return { ok: true, available: true, count, summary }
      }

      lastNotifiedKey = ''
      return { ok: true, available: false, count: 0, summary: '' }
    } finally {
      checking = false
    }
  }

  ipcMain.handle('update:check', async () => checkUpdates(true))

  ipcMain.handle('update:apply', async () => {
    if (updating) return { ok: false, error: 'Обновление уже выполняется' }
    const repoRoot = findGitRepoRoot()
    if (!repoRoot) return { ok: false, error: 'Git-репозиторий не найден' }

    updating = true
    let stashed = false
    try {
      sendProgress('Скачивание изменений...')
      const headBefore = (await runCommand('git', ['rev-parse', 'HEAD'], repoRoot)).stdout

      const statusRes = await runCommand('git', ['status', '--porcelain'], repoRoot)
      if (statusRes.stdout.length > 0) {
        const stashRes = await runCommand(
          'git',
          ['stash', 'push', '-u', '-m', 'hq-work-auto-stash'],
          repoRoot,
        )
        if (stashRes.code === 0) stashed = true
      }

      const pullRes = await runCommand('git', ['pull', 'origin', 'main'], repoRoot, 60000)
      if (pullRes.code !== 0) {
        await runCommand('git', ['merge', '--abort'], repoRoot).catch(() => {})
        if (stashed) await runCommand('git', ['stash', 'pop'], repoRoot).catch(() => {})
        return {
          ok: false,
          error:
            pullRes.stderr.includes('CONFLICT') || pullRes.stdout.includes('CONFLICT')
              ? 'Конфликт при слиянии изменений с GitHub. Разрешите конфликт вручную.'
              : pullRes.stderr || 'Ошибка скачивания обновлений с GitHub',
        }
      }

      const headAfter = (await runCommand('git', ['rev-parse', 'HEAD'], repoRoot)).stdout
      const diffRes =
        headBefore && headAfter && headBefore !== headAfter
          ? await runCommand('git', ['diff', '--name-only', headBefore, headAfter], repoRoot)
          : { code: 0, stdout: '', stderr: '' }
      const changedFiles = diffRes.stdout.split(/\r?\n/).filter(Boolean)

      sendProgress('Проверка библиотек...')
      const frontendDir = path.join(repoRoot, 'frontend')
      const backendDir = path.join(repoRoot, 'backend')

      if (changedFiles.some((f) => f.endsWith('package.json'))) {
        const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
        const npmRes = await runCommand(npmCmd, ['install'], frontendDir, 180000)
        if (npmRes.code !== 0) {
          return { ok: false, error: `Ошибка npm install: ${npmRes.stderr.slice(0, 140)}` }
        }
      }

      if (changedFiles.some((f) => f.endsWith('requirements.txt'))) {
        const pipRes = await runCommand(
          'python',
          ['-m', 'pip', 'install', '-r', 'requirements.txt'],
          backendDir,
          240000,
        )
        if (pipRes.code !== 0) {
          return { ok: false, error: `Ошибка pip install: ${pipRes.stderr.slice(0, 140)}` }
        }
      }

      if (changedFiles.some((f) => f.startsWith('frontend/') || f === 'version.json')) {
        sendProgress('Пересборка интерфейса...')
        const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
        const buildRes = await runCommand(npmCmd, ['run', 'build'], frontendDir, 180000)
        if (buildRes.code !== 0) {
          return { ok: false, error: `Ошибка сборки интерфейса: ${buildRes.stderr.slice(0, 140)}` }
        }
      }

      if (stashed) {
        await runCommand('git', ['stash', 'pop'], repoRoot).catch(() => {})
      }

      sendProgress('Перезапуск HQ Work...')
      terminateBackend()
      setQuitting(true)
      setTimeout(() => {
        app.relaunch()
        app.exit(0)
      }, 450)

      return { ok: true, message: 'Обновление установлено, перезапуск...' }
    } finally {
      updating = false
    }
  })

  ipcMain.handle('update:push', async () => {
    if (updating) return { ok: false, error: 'Дождитесь завершения обновления' }
    const repoRoot = findGitRepoRoot()
    if (!repoRoot) return { ok: false, error: 'Git-репозиторий не найден' }

    const statusRes = await runCommand('git', ['status', '--porcelain'], repoRoot)
    if (!statusRes.stdout.trim()) {
      return { ok: false, error: 'Нет локальных изменений для отправки' }
    }

    const nameRes = await runCommand('git', ['config', 'user.name'], repoRoot)
    if (!nameRes.stdout) {
      await runCommand('git', ['config', 'user.name', 'HQ Work Developer'], repoRoot)
      await runCommand('git', ['config', 'user.email', 'dev@hqwork.local'], repoRoot)
    }

    // Auto-increment app version (+0.01) on push from UI
    let bumpedVersion = ''
    try {
      const bumpScript = path.join(repoRoot, 'scripts', 'bump-version.mjs')
      if (fs.existsSync(bumpScript)) {
        const bumpRes = await runCommand('node', [bumpScript], repoRoot, 10000)
        if (bumpRes.code === 0 && bumpRes.stdout) {
          bumpedVersion = bumpRes.stdout.trim()
        }
      }
    } catch {
      // ignore
    }

    const addRes = await runCommand('git', ['add', '.'], repoRoot)
    if (addRes.code !== 0) return { ok: false, error: addRes.stderr || 'Ошибка git add' }

    const commitMsg = bumpedVersion ? `${bumpedVersion}: Update from OBHOD Space` : 'Update from OBHOD Space'
    const commitRes = await runCommand(
      'git',
      ['commit', '-m', commitMsg],
      repoRoot,
    )
    if (commitRes.code !== 0 && !commitRes.stdout.includes('nothing to commit')) {
      return { ok: false, error: commitRes.stderr || 'Ошибка git commit' }
    }

    const pushRes = await runCommand('git', ['push', 'origin', 'main'], repoRoot, 45000)
    if (pushRes.code !== 0) {
      return {
        ok: false,
        error: pushRes.stderr.includes('rejected')
          ? 'На GitHub уже есть новые правки — сначала нажмите «Обновить»'
          : pushRes.stderr || 'Не удалось отправить изменения на GitHub',
      }
    }

    return { ok: true, message: 'Обновление отправлено на GitHub (main)' }
  })

  // Start background polling: 3.5s after boot + every 2 minutes
  setTimeout(() => {
    checkUpdates(false).catch(() => {})
  }, 3500)
  const interval = setInterval(() => {
    checkUpdates(false).catch(() => {})
  }, 120_000)

  return () => clearInterval(interval)
}
