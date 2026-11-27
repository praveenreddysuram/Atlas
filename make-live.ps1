$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$envFile = Join-Path $PSScriptRoot '.env'
$toolsDir = Join-Path $PSScriptRoot '.tools'
$cloudflared = Join-Path $toolsDir 'cloudflared.exe'
$log = Join-Path $PSScriptRoot 'cloudflared.log'
$errLog = Join-Path $PSScriptRoot 'cloudflared.log.err'
$urlFile = Join-Path $PSScriptRoot 'public-url.txt'

if (-not (Test-Path $envFile)) {
  throw '.env is missing. Copy .env.example to .env first.'
}

$envContent = Get-Content $envFile -Raw
if ($envContent -match 'JWT_SECRET=(dev-only-change-me|replace-with-a-long-random-string)') {
  $bytes = [byte[]](1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 })
  $secret = [Convert]::ToBase64String($bytes)
  $envContent = $envContent -replace 'JWT_SECRET=.*', "JWT_SECRET=$secret"
  Set-Content -Path $envFile -Value $envContent -Encoding utf8
  Write-Host 'Generated a new JWT_SECRET in .env'
}

$webPort = 5173
if ($envContent -match 'WEB_PORT=(\d+)') { $webPort = [int]$Matches[1] }

Write-Host 'Starting frontend + backend with Docker Compose...'
docker compose up -d --build

New-Item -ItemType Directory -Force $toolsDir | Out-Null

if (-not (Test-Path $cloudflared)) {
  Write-Host 'Downloading cloudflared...'
  Invoke-WebRequest `
    -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' `
    -OutFile $cloudflared
}

Remove-Item -Force -ErrorAction SilentlyContinue $log, $errLog, $urlFile

Write-Host 'Opening public HTTPS tunnel...'
Start-Process `
  -FilePath $cloudflared `
  -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://localhost:$webPort") `
  -RedirectStandardOutput $log `
  -RedirectStandardError $errLog `
  -WindowStyle Hidden |
  Out-Null

$deadline = (Get-Date).AddSeconds(90)
$publicUrl = $null

while ((Get-Date) -lt $deadline -and -not $publicUrl) {
  foreach ($file in @($log, $errLog)) {
    if (Test-Path $file) {
      $match = Select-String -Path $file -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' |
        Select-Object -Last 1
      if ($match) {
        $publicUrl = $match.Matches[0].Value
        break
      }
    }
  }
  Start-Sleep -Milliseconds 500
}

if (-not $publicUrl) {
  throw 'Tunnel started but no public URL was found. Check cloudflared.log and cloudflared.log.err.'
}

Set-Content -Path $urlFile -Value $publicUrl -Encoding utf8
Write-Host ''
Write-Host "UI is live at: $publicUrl"
Write-Host "URL also saved to: $urlFile"
