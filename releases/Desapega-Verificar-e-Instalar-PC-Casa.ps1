#Requires -Version 5.1
<#
  Desapega — verificação pré-instalação e instalação assistida para Windows x64.
  -Mode inspect não instala nem altera dados. -Mode install abre NSIS normalmente.
  Nunca desativa antivírus, SmartScreen, firewall, DNS, verificação de login ou permissões.
#>
[CmdletBinding()]
param(
 [ValidateSet('inspect','install','postinstall')][string]$Mode='inspect',
 [string]$Installer='', [string]$Manifest='', [string]$ReportPath='',
 [switch]$AllowExistingDataUpgrade,[switch]$LaunchAfterInstall,[switch]$SkipNetwork
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
function IsFile([string]$p){return [bool]($p -and (Test-Path -LiteralPath $p -PathType Leaf))}
function DnsOk([string]$name){
 try{return @([Net.Dns]::GetHostAddresses($name)|Where-Object {$_.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork}).Count -gt 0}
 catch{return $false}
}
function PortUsed {
 $tcp=New-Object Net.Sockets.TcpClient
 try{$async=$tcp.BeginConnect('127.0.0.1',4177,$null,$null)
  if(-not $async.AsyncWaitHandle.WaitOne(250)){return $false}
  try{$tcp.EndConnect($async);return $true}catch{return $false}
 }catch{return $false}finally{$tcp.Close()}
}
function FindInstalled {
 $candidates=@(
  (Join-Path $env:LOCALAPPDATA 'Programs\Desapega\desapega.exe'),
  (Join-Path $env:LOCALAPPDATA 'Desapega\desapega.exe'),
  (Join-Path $env:ProgramFiles 'Desapega\desapega.exe')
 )
 foreach($f in $candidates){if(IsFile $f){return $f}}
 foreach($reg in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')){
  foreach($item in @(Get-ItemProperty $reg -ErrorAction SilentlyContinue)){
   if($item.DisplayName -match '^Desapega(?:\s|$)' -and $item.InstallLocation){
    $f=Join-Path ([string]$item.InstallLocation) 'desapega.exe'
    if(IsFile $f){return $f}
   }
  }
 }
 return $null
}
function VerifiedInstaller {
 $mf=$Manifest
 if(-not $mf){
  $found=@(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.manifest.json' -File -ErrorAction SilentlyContinue)
  if($found.Count -ne 1){throw "Informe -Manifest. Foram encontrados $($found.Count) manifestos."}
  $mf=$found[0].FullName
 }
 $mfile=(Resolve-Path -LiteralPath $mf).Path
 $m=Get-Content -LiteralPath $mfile -Encoding UTF8 -Raw|ConvertFrom-Json
 if($m.schema -notin @('desapega.technical-candidate.v1','desapega.ci-candidate.v1') -or $m.app -ne 'Desapega' -or
   $m.architecture -ne 'windows-x64' -or $m.commercialProof -ne $false -or $m.autonomyA4 -ne $false){
  throw 'Manifesto técnico incompatível.'
 }
 if($m.installer -notmatch '^Desapega-[A-Za-z0-9_.-]+-candidate\.exe$'){throw 'Nome de instalador inválido.'}
 $candidate=$Installer
 if(-not $candidate){$candidate=Join-Path (Split-Path $mfile -Parent) ([string]$m.installer)}
 $exe=(Resolve-Path -LiteralPath $candidate).Path
 if((Split-Path $exe -Leaf) -cne [string]$m.installer){throw 'Installer e manifesto não correspondem.'}
 $hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
 $size=(Get-Item -LiteralPath $exe).Length
 if($hash -cne ([string]$m.sha256).ToUpperInvariant() -or $size -ne [long]$m.installerBytes){
  throw 'SHA-256/tamanho diferentes do manifesto. INSTALAÇÃO BLOQUEADA.'
 }
 $signature=(Get-AuthenticodeSignature -LiteralPath $exe).Status.ToString()
 if($signature -ne $m.authenticode -or $signature -notin @('Valid','NotSigned')){
  throw 'Assinatura inconsistente com manifesto. INSTALAÇÃO BLOQUEADA.'
 }
 return [pscustomobject]@{Exe=$exe;Hash=$hash;Signature=$signature;Metadata=$m}
}
$package=VerifiedInstaller
if([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or -not [Environment]::Is64BitOperatingSystem){
 throw 'Sistema operacional Windows x64 é necessário.'
}
$os=Get-CimInstance Win32_OperatingSystem
$memory=[math]::Round([double]$os.TotalVisibleMemorySize/1048576,1)
$drive=(Get-Item $env:LOCALAPPDATA).PSDrive
$free=[math]::Round($drive.Free/1GB,1)
if($free -lt 2){throw 'Menos de 2 GiB de espaço livre no disco. INSTALAÇÃO BLOQUEADA.'}
$webview=$null
foreach($key in @(
 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
 'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
 'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}')){
 try{$v=(Get-ItemProperty -LiteralPath $key -ErrorAction Stop).pv
  if($v -and $v -ne '0.0.0.0'){$webview=[string]$v;break}
 }catch{}
}
$pfx86=[Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
$browsers=@()
foreach($item in @(
 @{n='Edge';p=(Join-Path $pfx86 'Microsoft\Edge\Application\msedge.exe')},
 @{n='Edge';p=(Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')},
 @{n='Chrome';p=(Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe')},
 @{n='Chrome';p=(Join-Path $pfx86 'Google\Chrome\Application\chrome.exe')},
 @{n='Brave';p=(Join-Path $env:ProgramFiles 'BraveSoftware\Brave-Browser\Application\brave.exe')},
 @{n='Brave';p=(Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\Application\brave.exe')}
)){
 if((IsFile $item.p) -and ($browsers -notcontains $item.n)){$browsers+= $item.n}
}
$dns=@{}
if(-not $SkipNetwork){
 foreach($hostname in @('www.olx.com.br','www.facebook.com','web.whatsapp.com','openrouter.ai')){
  $dns[$hostname]=DnsOk $hostname
 }
}
$installed=FindInstalled
$dataPresent=IsFile (Join-Path $env:LOCALAPPDATA 'Desapega\desapega.sqlite')
$portBusy=PortUsed
$warnings=@()
if($memory -lt 4){$warnings+='RAM abaixo de 4 GiB: desempenho não homologado.'}
if(-not $webview){$warnings+='WebView2 não detectado: use preparação guiada.'}
if($browsers.Count -eq 0){$warnings+='Navegador não detectado: prepare Edge/Chrome/Brave no app.'}
if($portBusy){$warnings+='Porta 4177 em uso: feche a instância anterior antes de instalar.'}
foreach($hostname in $dns.Keys){if(-not $dns[$hostname]){$warnings+="Falha DNS: $hostname"}}
if($dataPresent){$warnings+='Banco existente: faça backup pelo próprio Desapega antes de upgrade.'}
if($package.Signature -eq 'NotSigned'){$warnings+='Assinatura ausente: NÃO desative Windows SmartScreen ou antivírus.'}
if($Mode -eq 'install'){
 if($dataPresent -and -not $AllowExistingDataUpgrade){
  throw 'Dados existentes detectados. Faça backup no aplicativo e confirme com -AllowExistingDataUpgrade.'
 }
 if($portBusy){throw 'Porta 4177 em uso: feche o Desapega antes da instalação.'}
 Write-Host 'SHA-256 validado. Abrindo o instalador com confirmação normal do Windows...' -ForegroundColor Green
 $proc=Start-Process -FilePath $package.Exe -Wait -PassThru
 if($proc.ExitCode -ne 0){throw "Instalação retornou código $($proc.ExitCode)."}
 $installed=FindInstalled
 if(-not $installed){throw 'Instalação concluída, mas executável ainda não encontrado. Confira manualmente.'}
 if($LaunchAfterInstall){Start-Process -FilePath $installed|Out-Null}
}
if($Mode -eq 'postinstall' -and -not $installed){throw 'Desapega não encontrado neste Windows.'}
$result=[ordered]@{
 schema='desapega.home-preflight.v1';checkedAt=[DateTime]::UtcNow.ToString('o');mode=$Mode
 version=[string]$package.Metadata.version;sourceCommit=[string]$package.Metadata.gitCommit
 sha256=$package.Hash;hashVerified=$true;authenticode=$package.Signature
 windowsX64=$true;memoryGiB=$memory;freeDiskGiB=$free
 webview2Detected=[bool]$webview;browsers=$browsers;platformDns=$dns;port4177InUse=$portBusy
 existingData=$dataPresent;appInstalled=[bool]$installed;warnings=$warnings
 credentialsTouched=$false;commercialProof=$false
}
if(-not $ReportPath){
 $folder=Join-Path ([IO.Path]::GetTempPath()) 'Desapega-Home-Preflight'
 New-Item -ItemType Directory -Force -Path $folder|Out-Null
 $ReportPath=Join-Path $folder ('check-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.json')
}
$file=[IO.Path]::GetFullPath($ReportPath)
[IO.File]::WriteAllText($file,($result|ConvertTo-Json -Depth 6),[Text.UTF8Encoding]::new($false))
Write-Host "SHA-256 verificado: $($package.Hash). Assinatura: $($package.Signature)" -ForegroundColor Green
Write-Host "Relatório sem credenciais: $file"
foreach($warning in $warnings){Write-Warning $warning}
Write-Output ($result|ConvertTo-Json -Depth 6 -Compress)
