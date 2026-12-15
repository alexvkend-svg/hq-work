import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const versionPath = path.join(repoRoot, 'version.json')
const pkgPath = path.join(repoRoot, 'frontend', 'package.json')

let current = 1.0
if (fs.existsSync(versionPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(versionPath, 'utf-8'))
    const parsed = parseFloat(String(raw.version || '1.00'))
    if (Number.isFinite(parsed) && parsed >= 1.0) {
      current = parsed
    }
  } catch {
    current = 1.0
  }
}

const nextCents = Math.round(current * 100) + 1
const nextVersion = (nextCents / 100).toFixed(2)
const payload = {
  version: nextVersion,
  updatedAt: new Date().toISOString(),
}

fs.writeFileSync(versionPath, JSON.stringify(payload, null, 2) + '\n', 'utf-8')

if (fs.existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))
    pkg.appVersion = nextVersion
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8')
  } catch {
    // ignore
  }
}

console.log(`v${nextVersion}`)
