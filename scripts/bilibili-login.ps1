$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$Host.UI.RawUI.WindowTitle = 'Daily Curator - Bilibili Login'
$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCommand) { $nodePath = $nodeCommand.Source }
else { $nodePath = (Get-Content -LiteralPath '.runtime\runtime.json' -Raw -Encoding UTF8 | ConvertFrom-Json).nodePath }
& $nodePath scripts/bilibili-login.mjs
$authExitCode = $LASTEXITCODE
if ($authExitCode -eq 0) { Start-Sleep -Seconds 2 }
else { Read-Host 'Login not completed. Press Enter to close, then retry from the web page' }
exit $authExitCode
