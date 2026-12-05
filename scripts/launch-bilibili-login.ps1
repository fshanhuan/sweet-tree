param([Parameter(Mandatory=$true)][string]$LoginScript)
$ErrorActionPreference = 'Stop'
try {
  $loginPath = (Resolve-Path -LiteralPath $LoginScript).Path
  $loginProcess = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $loginPath + '"')) -WorkingDirectory (Split-Path -Parent (Split-Path -Parent $loginPath)) -WindowStyle Normal -PassThru
  $loginProcess.WaitForExit()
  exit $loginProcess.ExitCode
} catch {
  Write-Error 'Unable to launch the Bilibili login terminal'
  exit 1
}
