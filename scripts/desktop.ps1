$project = Split-Path -Parent $PSScriptRoot
$address = 'http://127.0.0.1:5174'
function Test-AtlasReady {
  try { return (Invoke-RestMethod 'http://127.0.0.1:3002/api/health' -TimeoutSec 1).service -eq 'atlas-ai-api' -and (Invoke-WebRequest $address -UseBasicParsing -TimeoutSec 1).StatusCode -eq 200 } catch { return $false }
}
if (-not (Test-AtlasReady)) {
  $launcher = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'scripts/local.mjs' -WorkingDirectory $project -PassThru -WindowStyle Hidden
  for ($attempt=0; $attempt -lt 60; $attempt++) {
    if (Test-AtlasReady) { break }
    if ($launcher.HasExited) { throw 'Atlas startup failed. Run npm start in the project folder for details.' }
    Start-Sleep -Milliseconds 500
  }
}
if (-not (Test-AtlasReady)) { throw 'Atlas did not become ready.' }
$edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
if (Test-Path $edge) { Start-Process -FilePath $edge -ArgumentList "--app=$address" } else { Start-Process $address }
