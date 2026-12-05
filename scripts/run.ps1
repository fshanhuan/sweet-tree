param([switch]$Generate, [switch]$Refresh)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$storedKey = [Environment]::GetEnvironmentVariable('DEEPSEEK_API_KEY', 'User')
if ($storedKey) { $env:DEEPSEEK_API_KEY = $storedKey }
Remove-Variable storedKey
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) { $nodePath = $nodeCommand.Source }
elseif (Test-Path -LiteralPath '.runtime\runtime.json') {
  $nodePath = (Get-Content -LiteralPath '.runtime\runtime.json' -Raw | ConvertFrom-Json).nodePath
} else { throw '找不到 Node.js。请先安装 Node.js 24 或更新版本。' }
if (-not (Test-Path -LiteralPath $nodePath)) { throw 'Node.js 路径已失效，请重新安装 Node.js 24 或更新版本。' }
if ($Generate) {
  if ($Refresh) { & $nodePath --experimental-strip-types src/main.ts generate --refresh }
  else { & $nodePath --experimental-strip-types src/main.ts generate }
} else {
  try { $existing = Invoke-RestMethod -Uri 'http://127.0.0.1:4783/api/state' -TimeoutSec 2; if ($existing.PSObject.Properties.Name -contains 'keyConfigured') { exit 0 } } catch {}
  & $nodePath --experimental-strip-types src/server.ts
}
exit $LASTEXITCODE
