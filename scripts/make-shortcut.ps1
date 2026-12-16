# Creates a desktop shortcut that starts the built app with no terminal window.
# It runs the last build in out/: after changing code, run `npm run build` again.
$ErrorActionPreference = 'Stop'
$app = Split-Path $PSScriptRoot -Parent
$electron = Join-Path $app 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { throw "Electron not found at $electron. Run npm install first." }
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $desktop 'Interview Copilot.lnk'
$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($lnk)
$s.TargetPath = $electron
$s.Arguments = "`"$app`""
$s.WorkingDirectory = $app
$s.IconLocation = (Join-Path $app 'resources\icon.ico')
$s.Description = 'Interview Copilot'
$s.Save()
Write-Output "Shortcut created: $lnk"
