#Requires -Version 5.1
<#
.SYNOPSIS
  Companion: prepara o host nativo para uma extensão MV3 instalada legitimamente.
.DESCRIPTION
  inspect: somente diagnóstico. register: requer ID real copiado de chrome://extensions,
  edge://extensions ou brave://extensions, e atualiza apenas chave HKCU específica.
  unregister: somente desfaz chave que aponte ao manifesto gerado por este programa.
  Não contorna login, permissões, CAPTCHA/2FA nem publica anúncios.
#>
[CmdletBinding(SupportsShouldProcess=$true)]
param(
 [ValidateSet('inspect','register','unregister')][string]$Action='inspect',
 [ValidateSet('Chrome','Edge','Brave')][string]$Browser='Chrome',
 [string]$ExtensionId='',
 [string]$AppExe='',
 [string]$DataDir=''
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$hostName='br.com.desapega.companion'
$registration='HKCU:\Software\'+(@{
 Chrome='Google\Chrome';Edge='Microsoft\Edge';Brave='BraveSoftware\Brave-Browser'
}[$Browser])+'\NativeMessagingHosts\'+$hostName
if(-not $DataDir){$DataDir=Join-Path $env:LOCALAPPDATA 'Desapega'}
$DataDir=[IO.Path]::GetFullPath($DataDir)
$managed=Join-Path $DataDir 'native-messaging'
$expectedManifest=Join-Path $managed ($hostName+'.'+$Browser.ToLowerInvariant()+'.json')
$launcher=Join-Path $managed 'desapega-native-host.cmd'
if($AppExe){
 if(-not(Test-Path -LiteralPath $AppExe -PathType Leaf)){throw 'Executável do aplicativo não encontrado.'}
 $exe=(Resolve-Path -LiteralPath $AppExe).Path
}else{
 $exe=$null
 foreach($candidate in @(
  (Join-Path $env:LOCALAPPDATA 'Programs\Desapega\desapega.exe'),
  (Join-Path $env:LOCALAPPDATA 'Desapega\desapega.exe'),
  (Join-Path $env:ProgramFiles 'Desapega\desapega.exe')
 )){
  if(Test-Path -LiteralPath $candidate -PathType Leaf){$exe=$candidate;break}
 }
}
$sidecar=$null
if($exe){
 $appDir=Split-Path -Parent $exe
 foreach($candidate in @((Join-Path $appDir 'sidecar'),(Join-Path $appDir 'resources\sidecar'))){
  if((Test-Path (Join-Path $candidate 'node.exe') -PathType Leaf) -and
     (Test-Path (Join-Path $candidate 'native-messaging-host.mjs') -PathType Leaf) -and
     (Test-Path (Join-Path $candidate 'extensions\desapega-companion\manifest.json') -PathType Leaf)){
     $sidecar=$candidate;break
  }
 }
}
$registered=$null
try{$registered=(Get-Item -LiteralPath $registration -ErrorAction Stop).GetValue('')}catch{}
$plannedId=if($ExtensionId -cmatch '^[a-p]{32}$'){$ExtensionId}else{''}
$registeredManifestExists=[bool]($registered -and (Test-Path -LiteralPath ([string]$registered) -PathType Leaf))
$registeredPath=if($registered){[IO.Path]::GetFullPath([string]$registered)}else{''}
$isManagedRegistration=$registeredPath.StartsWith(($managed.TrimEnd([IO.Path]::DirectorySeparatorChar)+[IO.Path]::DirectorySeparatorChar),[StringComparison]::OrdinalIgnoreCase)
$managedFileNames=@(($hostName+'.chromium.json'),($hostName+'.'+$Browser.ToLowerInvariant()+'.json'))
$staleManagedRegistration=[bool]($registered -and -not $registeredManifestExists -and $isManagedRegistration -and
 ([IO.Path]::GetFileName($registeredPath) -in $managedFileNames))
$report=[ordered]@{
 schema='desapega.companion-setup.v1';checkedAt=[DateTime]::UtcNow.ToString('o')
 mode=$Action;browser=$Browser;installedApp=[bool]$exe;sidecarIncluded=[bool]$sidecar
 extensionIdSupplied=[bool]$plannedId;registered=[bool]$registered;registeredManifestExists=$registeredManifestExists
 registeredManifest=if($registered){[IO.Path]::GetFileName([string]$registered)}else{$null}
 nativeHost=if($staleManagedRegistration){'stale_registry_missing_manifest'}else{'not_verified'};commercialProof=$false
 companionFolder=if($sidecar){Join-Path $sidecar 'extensions\desapega-companion'}else{$null}
}
if($Action -eq 'inspect'){
 $report.next=if(-not $sidecar){'Instale o NSIS verificado antes de ativar a extensão.'}
 elseif($staleManagedRegistration){'Registro antigo aponta para manifesto inexistente. Carregue a extensão e execute register com ID real para corrigir o registro deste navegador.'}
 elseif(-not $registered){'Carregue a extensão Companion no navegador e execute register com o ID real.'}
 else{'Abra a extensão na aba OLX/Marketplace e verifique heartbeat real no Desapega.'}
 Write-Output ($report|ConvertTo-Json -Compress)
 exit 0
}
if($Action -eq 'register'){
 if(-not $plannedId){throw 'ID inválido. Copie o ID de 32 letras a–p da extensão carregada pelo navegador. Não use ID fictício.'}
 if(-not $sidecar){throw 'NSIS/sidecar instalado não encontrado; execute inspect para diagnóstico.'}
 if($registered -and ([IO.Path]::GetFullPath([string]$registered) -ine $expectedManifest) -and -not $staleManagedRegistration){
  throw 'Já existe outro registro desta ponte. Não sobrescrever sem inspeção e autorização.'
 }
 $node=(Join-Path $sidecar 'node.exe')
 $nativeScript=(Join-Path $sidecar 'native-messaging-host.mjs')
 $expectedLauncherContent='@echo off'+"`r`n"+'"'+$node+'" "'+$nativeScript+'"'+"`r`n"
 if(Test-Path -LiteralPath $launcher -PathType Leaf){
  $existingCmd=[IO.File]::ReadAllText($launcher,[Text.ASCIIEncoding]::new())
  if($existingCmd -cne $expectedLauncherContent){
   throw 'O lançador do host existente é diferente do arquivo esperado. Não sobrescrever configuração desconhecida.'
  }
 }
 if(Test-Path -LiteralPath $expectedManifest -PathType Leaf){
  $old=Get-Content -LiteralPath $expectedManifest -Raw|ConvertFrom-Json
  if($old.name -cne $hostName -or $old.path -cne $launcher -or
     $old.type -cne 'stdio' -or $old.allowed_origins -notcontains ('chrome-extension://'+$plannedId+'/')){
   throw 'Manifesto já existente com ID/host diferente. Remova o registro antigo explicitamente.'
  }
 }
 if($PSCmdlet.ShouldProcess($registration,'Registrar host somente para o navegador e ID autorizados')){
  New-Item -ItemType Directory -Path $managed -Force|Out-Null
  if(-not (Test-Path -LiteralPath $launcher)){
   [IO.File]::WriteAllText($launcher,$expectedLauncherContent,[Text.ASCIIEncoding]::new())
  }
  $manifest=[ordered]@{
   name=$hostName
   description='Desapega Companion Native Messaging Host'
   path=$launcher
   type='stdio'
   allowed_origins=@('chrome-extension://'+$plannedId+'/')
  }
  if(-not(Test-Path -LiteralPath $expectedManifest)){
   [IO.File]::WriteAllText($expectedManifest,($manifest|ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
  }
  New-Item -Path $registration -Force|Out-Null
  Set-Item -Path $registration -Value $expectedManifest
  $report.registered=$true
  $report.nativeHost='registered_not_verified'
 }
 $report.next='Abra a extensão no navegador, visite uma aba legítima de OLX/Marketplace e confira o heartbeat no app.'
 Write-Output ($report|ConvertTo-Json -Compress)
 exit 0
}
if(-not $registered){$report.next='Nenhum registro para remover.';Write-Output ($report|ConvertTo-Json -Compress);exit 0}
if(([IO.Path]::GetFullPath([string]$registered)) -ine $expectedManifest -and -not $staleManagedRegistration){
 throw 'O registro pertence a outro caminho. Recusado remover configuração de terceiros.'
}
if($PSCmdlet.ShouldProcess($registration,'Remover somente esta inscrição do host')){
 Remove-Item -LiteralPath $registration -Force
 # Apenas o manifesto privado deste navegador pode ser apagado.
 # O lançador comum fica intacto quando outro navegador ainda depende dele.
 if(Test-Path -LiteralPath $expectedManifest -PathType Leaf){
  $old=Get-Content -LiteralPath $expectedManifest -Raw|ConvertFrom-Json
  if($old.name -ceq $hostName -and $old.path -ceq $launcher){
   Remove-Item -LiteralPath $expectedManifest -Force
  }
 }
 $report.registered=$false
}
$report.next='Registro deste navegador removido. Os demais navegadores não foram alterados.'
Write-Output ($report|ConvertTo-Json -Compress)
