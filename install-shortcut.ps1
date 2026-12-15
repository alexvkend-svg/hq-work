$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$desktop = [Environment]::GetFolderPath("Desktop")

# Remove legacy HQ Work shortcuts on Desktop if present
Get-ChildItem -Path $desktop -Filter "HQ Work*.lnk" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

$vbsPath = Join-Path $root "OBHOD Space.vbs"
$iconPath = Join-Path $root "assets\icon.ico"
$shortcutPath = Join-Path $desktop "OBHOD Space.lnk"

$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($shortcutPath)
$sc.TargetPath = "wscript.exe"
$sc.Arguments = """$vbsPath"""
$sc.WorkingDirectory = $root
$sc.Description = "OBHOD Space by OBHOD STUDIO"
if (Test-Path $iconPath) {
    $sc.IconLocation = "$iconPath,0"
}
$sc.Save()

$startMenu = [Environment]::GetFolderPath("Programs")
$smShortcutPath = Join-Path $startMenu "OBHOD Space.lnk"
$sc2 = $wsh.CreateShortcut($smShortcutPath)
$sc2.TargetPath = "wscript.exe"
$sc2.Arguments = """$vbsPath"""
$sc2.WorkingDirectory = $root
$sc2.Description = "OBHOD Space by OBHOD STUDIO"
if (Test-Path $iconPath) {
    $sc2.IconLocation = "$iconPath,0"
}
$sc2.Save()

Write-Output "Shortcut created: $shortcutPath -> $vbsPath (Icon: $iconPath)"
Write-Output "Start Menu shortcut created: $smShortcutPath"
