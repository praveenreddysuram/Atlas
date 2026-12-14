$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$localDir = Join-Path $projectRoot '.tools/local-ai'
New-Item -ItemType Directory -Force (Join-Path $localDir 'models') | Out-Null
function Download-Verified($Url, $Destination, $ExpectedHash) {
  if ((Test-Path -LiteralPath $Destination) -and ((Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash.ToLower() -eq $ExpectedHash)) { return }
  $partial = "$Destination.partial"
  & curl.exe --fail --location --retry 2 --output $partial $Url
  if ($LASTEXITCODE -ne 0) { throw 'Download failed. Run setup again to retry.' }
  if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash.ToLower() -ne $ExpectedHash) { throw 'Download checksum mismatch.' }
  Move-Item -LiteralPath $partial -Destination $Destination -Force
}
$archive = Join-Path $localDir 'llama.zip'
Download-Verified 'https://github.com/ggml-org/llama.cpp/releases/download/b12977/llama-b12977-bin-win-cpu-x64.zip' $archive '1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8'
Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $localDir 'runtime') -Force
Download-Verified 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf' (Join-Path $localDir 'models/qwen2.5-1.5b-instruct-q4_k_m.gguf') '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e'
Write-Host 'Atlas local model is ready. Run npm start from the project root.'
