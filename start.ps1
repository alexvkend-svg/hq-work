$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$pyCmd = "python"
foreach ($cand in @(
    "$root\venv\Scripts\python.exe",
    "$root\.venv\Scripts\python.exe",
    "$root\backend\venv\Scripts\python.exe"
)) {
    if (Test-Path $cand) { $pyCmd = $cand; break }
}

Write-Host "[HQ Work] Starting Python FastAPI engine on 127.0.0.1:8765..." -ForegroundColor Cyan
$backendProc = Start-Process -FilePath $pyCmd -ArgumentList "main.py" -WorkingDirectory "$root\backend" -WindowStyle Hidden -PassThru

try {
    Start-Sleep -Seconds 2
    Write-Host "[HQ Work] Starting Electron + Vite frontend..." -ForegroundColor Cyan
    Set-Location "$root\frontend"
    npm run dev
} finally {
    if ($backendProc -and -not $backendProc.HasExited) {
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
