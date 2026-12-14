$project = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('DesktopDirectory')
$linkPath = Join-Path $desktop 'Atlas AI Assistant.lnk'
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($linkPath)
$link.TargetPath = (Get-Command powershell.exe).Source
$link.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $project 'scripts/desktop.ps1') + '"'
$link.WorkingDirectory = $project
$link.Description = 'Open the local Atlas AI Assistant'
$link.WindowStyle = 7
$link.Save()
Write-Output $linkPath
