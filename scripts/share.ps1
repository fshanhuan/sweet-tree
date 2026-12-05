param([switch]$Stop)
$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$nodeCommand=Get-Command node -ErrorAction SilentlyContinue
if($nodeCommand){$nodeExecutable=$nodeCommand.Source}
elseif(Test-Path -LiteralPath '.runtime/runtime.json'){$nodeExecutable=(Get-Content -LiteralPath '.runtime/runtime.json' -Raw | ConvertFrom-Json).nodePath}
else{throw 'Node.js runtime missing; please start the main webpage first.'}
if(-not(Test-Path -LiteralPath $nodeExecutable)){throw 'Node.js runtime path is no longer valid.'}
$cloudflaredExecutable=Join-Path $projectRoot '.runtime\cloudflared.exe'
function Stop-OwnedProcess([string]$PidFile,[string]$ExpectedCommand) {
  if(Test-Path -LiteralPath $PidFile){
    $ownedProcessId=[int](Get-Content -LiteralPath $PidFile -Raw)
    $ownedProcess=Get-CimInstance Win32_Process -Filter "ProcessId=$ownedProcessId" -ErrorAction SilentlyContinue
    if($ownedProcess -and $ownedProcess.CommandLine -like "*$ExpectedCommand*"){Stop-Process -Id $ownedProcessId -ErrorAction Stop}
  }
}
if($Stop){
  & $nodeExecutable --experimental-strip-types src/share-cli.ts --close
  if($LASTEXITCODE -ne 0){throw '关闭分享配置失败'}
  Stop-OwnedProcess '.runtime/share-tunnel.pid' $cloudflaredExecutable
  Write-Host '已关闭网页分享，本机网页不受影响。'
  exit 0
}
if(-not(Test-Path -LiteralPath $cloudflaredExecutable)){throw '缺少官方 cloudflared.exe，请按 docs/MOBILE-SHARING.md 安装。'}
try{$localState=Invoke-RestMethod -Uri 'http://127.0.0.1:4783/api/state' -TimeoutSec 3}catch{throw '请先启动「启动网页.cmd」，等本机网页可用后再启动分享。'}
if(-not($localState.PSObject.Properties.Name -contains 'digest')){throw '4783端口不是枝间阅读服务'}
& $nodeExecutable --experimental-strip-types src/share-cli.ts --init
if($LASTEXITCODE -ne 0){throw '初始化分享配置失败'}
try{$gateway=Invoke-WebRequest -Uri 'http://127.0.0.1:4784/' -TimeoutSec 2}catch{$gateway=$null}
if(-not $gateway){
  $gatewayProcess=Start-Process -FilePath $nodeExecutable -ArgumentList '--experimental-strip-types','src/share-server.ts' -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot '.runtime\share-out.log') -RedirectStandardError (Join-Path $projectRoot '.runtime\share-err.log') -PassThru
  $gatewayProcess.Id | Set-Content -LiteralPath '.runtime/share-server.pid'
}elseif($gateway.Content -notmatch '打开枝间'){throw '4784端口不是枝间分享入口，请检查占用'}
$existingTunnel=$null
if(Test-Path -LiteralPath '.runtime/share-tunnel.pid'){
  $existingTunnelId=[int](Get-Content -LiteralPath '.runtime/share-tunnel.pid' -Raw)
  $existingTunnel=Get-CimInstance Win32_Process -Filter "ProcessId=$existingTunnelId" -ErrorAction SilentlyContinue
  if($existingTunnel -and $existingTunnel.CommandLine -notlike "*$cloudflaredExecutable*"){throw '分享进程编号已被其他程序复用，请检查后重试'}
}
if(-not $existingTunnel){
  $tunnelProcess=Start-Process -FilePath $cloudflaredExecutable -ArgumentList 'tunnel','--no-autoupdate','--url','http://127.0.0.1:4784','--http-host-header','127.0.0.1:4784','--protocol','http2' -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot '.runtime\share-tunnel-out.log') -RedirectStandardError (Join-Path $projectRoot '.runtime\share-tunnel-err.log') -PassThru
  $tunnelProcess.Id | Set-Content -LiteralPath '.runtime/share-tunnel.pid'
}
Write-Host '正在生成 HTTPS 分享地址……'
$shareOrigin=$null
for($attempt=0;$attempt -lt 60;$attempt++){
  if(Test-Path -LiteralPath '.runtime/share-tunnel-err.log'){
    $tunnelLog=Get-Content -LiteralPath '.runtime/share-tunnel-err.log' -Raw
    $originMatch=[regex]::Match($tunnelLog,'https://[a-z0-9-]+\.trycloudflare\.com')
    if($originMatch.Success -and $tunnelLog -match 'Registered tunnel connection'){$shareOrigin=$originMatch.Value;break}
  }
  Start-Sleep -Seconds 1
}
if(-not $shareOrigin){throw '隧道尚未连通。请查看 .runtime/share-tunnel-err.log；尚未生成可用分享链接。'}
$privateLink=& $nodeExecutable --experimental-strip-types src/share-cli.ts --origin $shareOrigin
if($LASTEXITCODE -ne 0){throw '保存分享地址失败'}
Write-Host "`n手机打开这个完整链接（请勿公开）：`n$privateLink`n"
Write-Host '当前为临时地址，隧道重启后会改变；电脑和网页服务需持续运行。'
Start-Process -FilePath (Join-Path $projectRoot '.runtime\手机访问.html')
