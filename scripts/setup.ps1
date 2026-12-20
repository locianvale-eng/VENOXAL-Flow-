# Venoxal Flow one-click setup for Windows (setup.bat and start.bat run this).
#   -Start   just start the app
# Everything it installs is free and goes inside this folder (.venoxal-tools\),
# so it needs no administrator rights and changes nothing else on the computer.
param([switch]$Start)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # makes downloads much faster
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$NodeMajor = 22
$Tools = Join-Path $Root '.venoxal-tools'
$NodeDir = Join-Path $Tools 'node'

function Say($msg) { Write-Host "`n== $msg" }
function Die($msg) { Write-Host "`nSetup stopped: $msg" -ForegroundColor Red; Read-Host 'Press Enter to close'; exit 1 }

function Test-Node {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $cmd) { return $false }
  try { $major = [int](& node -p "process.versions.node.split('.')[0]") } catch { return $false }
  return $major -ge $NodeMajor
}

function Install-Node {
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $base = "https://nodejs.org/dist/latest-v$NodeMajor.x"
  New-Item -ItemType Directory -Force -Path $Tools | Out-Null
  try { $sums = (Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt").Content } catch { Die 'could not reach nodejs.org. Check the internet and try again.' }
  if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
  $m = [regex]::Match($sums, "([0-9a-f]{64})\s+(node-v[0-9.]+-win-$arch\.zip)")
  if (-not $m.Success) { Die "no Node.js download found for win-$arch" }
  $file = $m.Groups[2].Value
  $zip = Join-Path $Tools $file
  Write-Host "  Downloading $file (free, about 35 MB, once)..."
  try { Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile $zip } catch { Die 'Node.js download failed' }
  if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $m.Groups[1].Value) { Die 'the Node.js download is damaged; run setup again' }
  $tmp = Join-Path $Tools 'node-unzip'
  if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
  Expand-Archive -Path $zip -DestinationPath $tmp -Force
  if (Test-Path $NodeDir) { Remove-Item -Recurse -Force $NodeDir }
  Move-Item (Get-ChildItem $tmp | Select-Object -First 1).FullName $NodeDir
  Remove-Item -Recurse -Force $tmp, $zip
}

Say 'Venoxal Flow setup'
# A Node.js that setup downloaded earlier comes first.
if (Test-Path (Join-Path $NodeDir 'node.exe')) { $env:Path = "$NodeDir;$env:Path" }
if (-not (Test-Node)) {
  Say "Installing Node.js $NodeMajor (inside this folder)"
  Install-Node
  $env:Path = "$NodeDir;$env:Path"
  if (-not (Test-Node)) { Die 'Node.js did not install correctly' }
}
Write-Host "  [ok] Node.js $(& node -v)"

$tsx = Join-Path $Root 'node_modules\tsx\dist\cli.mjs'
if (-not $Start -or -not (Test-Path $tsx)) {
  Say "Installing the app's packages (first time takes a few minutes)"
  & npm.cmd install --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tsx)) { Die 'npm install failed. Check the internet and run setup again.' }
}

$setupArgs = @()
if ($Start) { $setupArgs += '--start' }
& node $tsx (Join-Path $Root 'scripts\setup.ts') @setupArgs
if ($LASTEXITCODE -ne 0) { Read-Host 'Press Enter to close' }
