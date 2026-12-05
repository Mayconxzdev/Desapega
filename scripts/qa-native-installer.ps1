<#
.SYNOPSIS
  Proves the extracted NSIS package starts a real native Windows window and
  an isolated authenticated sidecar, without touching seller accounts.
.EXAMPLE
  .\scripts\qa-native-installer.ps1 -Installer .\releases\Desapega-candidate.exe
#>
param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [string]$SevenZip=(Join-Path $env:ProgramFiles '7-Zip\7z.exe'),
  [switch]$KeepExtracted,
  [string]$ReportPath
)
$ErrorActionPreference='Stop'
$sevenZipPath=(Resolve-Path -LiteralPath $SevenZip -ErrorAction Stop).Path
if(-not(Test-Path -LiteralPath $sevenZipPath -PathType Leaf)){throw '7-Zip executable is required for isolated verification.'}
$source=(Resolve-Path -LiteralPath $Installer).Path
$base=Join-Path ([IO.Path]::GetTempPath()) ('Desapega-Native-QA-'+[guid]::NewGuid().ToString('N'))
$profile=Join-Path $base 'profile'
$exe=Join-Path $base 'desapega.exe'
$port=4177
$originalLocal=$env:LOCALAPPDATA
$originalWeb=$env:WEBVIEW2_USER_DATA_FOLDER
$native=$null
$children=@()
$report=$null
try{
  if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){
    throw 'Port 4177 in use; close the existing app rather than altering its instance.'
  }
  New-Item -ItemType Directory -Path $base -Force|Out-Null
  & $sevenZipPath x -y "-o$base" $source | Select-Object -Last 5
  if($LASTEXITCODE -ne 0){throw 'NSIS extraction failed.'}
  foreach($file in @($exe,(Join-Path $base 'sidecar\node.exe'),(Join-Path $base 'sidecar\server.mjs'))){
    if(-not(Test-Path -LiteralPath $file -PathType Leaf)){throw "Package missing $file"}
  }
  New-Item -ItemType Directory -Path $profile -Force|Out-Null
  $env:LOCALAPPDATA=$profile
  $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $profile 'webview2'
  $native=Start-Process -FilePath $exe -WorkingDirectory $base -PassThru
  $env:LOCALAPPDATA=$originalLocal
  if($null -eq $originalWeb){Remove-Item Env:WEBVIEW2_USER_DATA_FOLDER -ErrorAction SilentlyContinue}
  else{$env:WEBVIEW2_USER_DATA_FOLDER=$originalWeb}
  $httpCode=$null
  for($attempt=0;$attempt -lt 70;$attempt++){
    try{
      $response=Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 1
      $httpCode=[int]$response.StatusCode
    }catch{
      if($_.Exception.Response){$httpCode=[int]$_.Exception.Response.StatusCode}
    }
    if($httpCode -eq 200 -or $httpCode -eq 401){break}
    if($native.HasExited){throw "Native app exited early with code $($native.ExitCode)."}
    Start-Sleep -Milliseconds 300
  }
  if($httpCode -ne 401 -and $httpCode -ne 200){throw "Sidecar not available, HTTP $httpCode."}
  Add-Type -AssemblyName UIAutomationClient
  $root=[System.Windows.Automation.AutomationElement]::RootElement
  $match=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$native.Id)
  $window=$null
  for($attempt=0;$attempt -lt 35;$attempt++){
    $found=$root.FindAll([System.Windows.Automation.TreeScope]::Children,$match)
    if($found.Count -ge 1){$window=$found.Item(0);break}
    Start-Sleep -Milliseconds 300
  }
  if(-not $window){throw 'Native application window not found.'}
  $elements=$null
  for($attempt=0;$attempt -lt 65;$attempt++){
    try{$elements=$window.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)}catch{}
    if($elements -and $elements.Count -ge 20 -and $window.Current.Name -match 'Desapega'){break}
    Start-Sleep -Milliseconds 300
  }
  if(-not $elements -or $elements.Count -lt 20 -or $window.Current.Name -notmatch 'Desapega'){
    throw "Native UI not ready: title=$($window.Current.Name), elements=$($elements.Count)."
  }
  $children=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$($native.Id)"|
    Where-Object {$_.Name -eq 'node.exe' -and $_.ExecutablePath -eq (Join-Path $base 'sidecar\node.exe')})
  if($children.Count -ne 1){throw "Expected exactly one owned Node sidecar; found $($children.Count)."}
  if(-not(Test-Path (Join-Path $profile 'Desapega\desapega.sqlite'))){throw 'Isolated data was not created.'}
  $parentProcess=Get-Process -Id $native.Id
  $childProcess=Get-Process -Id $children[0].ProcessId
  $report=[ordered]@{
    result='pass'
    checkedAt=[DateTime]::UtcNow.ToString('o')
    nativeWindow=$true
    title=$window.Current.Name
    uiElements=$elements.Count
    ownSidecar=$true
    authEnforced=($httpCode -eq 401)
    databaseIsolated=$true
    processMemoryMiB=[math]::Round(($parentProcess.WorkingSet64+$childProcess.WorkingSet64)/1MB,1)
    packageSha256=(Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
    signature=(Get-AuthenticodeSignature -LiteralPath $source).Status.ToString()
    version=$parentProcess.MainModule.FileVersionInfo.ProductVersion
    commercialProof=$false
  }
  $json=$report|ConvertTo-Json -Compress
  if($ReportPath){
    $full=[IO.Path]::GetFullPath($ReportPath)
    if(Test-Path -LiteralPath $full){throw 'Report path already exists.'}
    [IO.File]::WriteAllText($full,$json,[Text.UTF8Encoding]::new($false))
  }
  $json
}finally{
  $env:LOCALAPPDATA=$originalLocal
  if($null -eq $originalWeb){Remove-Item Env:WEBVIEW2_USER_DATA_FOLDER -ErrorAction SilentlyContinue}
  else{$env:WEBVIEW2_USER_DATA_FOLDER=$originalWeb}
  if($native){
    try{
      if(-not $native.HasExited){[void]$native.CloseMainWindow();[void]$native.WaitForExit(3000)}
      if(-not $native.HasExited){
        & taskkill.exe /F /T /PID $native.Id | Out-Null
      }
    }catch{try{Stop-Process -Id $native.Id -Force -ErrorAction SilentlyContinue}catch{}}
  }
  foreach($child in $children){
    $candidate=Get-CimInstance Win32_Process -Filter "ProcessId=$($child.ProcessId)" -ErrorAction SilentlyContinue
    if($candidate -and $candidate.ExecutablePath -eq (Join-Path $base 'sidecar\node.exe')){
      Stop-Process -Id $child.ProcessId -Force -ErrorAction SilentlyContinue
    }
  }
  if($KeepExtracted){Write-Output "QA_EXTRACT=$base"}
  else{Remove-Item -LiteralPath $base -Recurse -Force -ErrorAction SilentlyContinue}
}
