$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "[HQ Work] Starting Python FastAPI engine on 127.0.0.1:8765..." -ForegroundColor Cyan
$backendProc = Start-Process -FilePath "python" -ArgumentList "main.py" -WorkingDirectory "$root\backend" -WindowStyle Hidden -PassThru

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
