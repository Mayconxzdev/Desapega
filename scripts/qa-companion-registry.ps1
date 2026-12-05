#Requires -Version 5.1
<#
.SYNOPSIS
  QA isolado do registro Native Messaging HKCU; destina-se a runner CI efêmero.
.NOTES
  NÃO execute no Windows de produção. Recusa sobrescrever host existente.
  Usa diretórios falsos/temporários, nunca acessa contas ou navegadores do vendedor.
#>
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$script=Join-Path $root 'releases\Desapega-Ativar-Companion.ps1'
$key='HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\br.com.desapega.companion'
if(Test-Path -LiteralPath $key){throw 'Recusado testar registro: chave do Companion já existente no usuário Windows.'}
$lab=Join-Path ([IO.Path]::GetTempPath()) ('desapega-native-registry-qa-'+[guid]::NewGuid().ToString('N'))
$appExe=Join-Path $lab 'app\desapega.exe'
$sidecar=Join-Path $lab 'app\sidecar'
$data=Join-Path $lab 'data'
$testId='abcdefghijklmnopabcdefghijklmnop'
try{
 New-Item -ItemType Directory -Force -Path (Join-Path $sidecar 'extensions\desapega-companion')|Out-Null
 foreach($f in @(
  $appExe,
  (Join-Path $sidecar 'node.exe'),
  (Join-Path $sidecar 'native-messaging-host.mjs'),
  (Join-Path $sidecar 'extensions\desapega-companion\manifest.json')
 )){New-Item -ItemType File -Force -Path $f|Out-Null}
 & $script -Action register -Browser Edge -ExtensionId $testId -AppExe $appExe -DataDir $data | Out-Null
 if(-not(Test-Path -LiteralPath $key)){throw 'Registro não foi criado'}
 $expectedManifest=Join-Path $data 'native-messaging\br.com.desapega.companion.edge.json'
 $actual=(Get-Item -LiteralPath $key).GetValue('')
 if($actual -cne $expectedManifest){throw 'Manifesto incorreto no valor padrão de HKCU'}
 $manifest=Get-Content -LiteralPath $expectedManifest -Raw -Encoding UTF8|ConvertFrom-Json
 if($manifest.name -cne 'br.com.desapega.companion' -or
    $manifest.type -cne 'stdio' -or
    $manifest.allowed_origins.Count -ne 1 -or
    $manifest.allowed_origins[0] -cne ('chrome-extension://'+$testId+'/')){
    throw 'Host/allowlist do manifesto não é restrito ao ID aprovado'
 }
 $launch=Join-Path $data 'native-messaging\desapega-native-host.cmd'
 if(-not(Test-Path -LiteralPath $launch)){throw 'Launcher binário ausente'}
 & $script -Action unregister -Browser Edge -AppExe $appExe -DataDir $data | Out-Null
 if((Test-Path -LiteralPath $key) -or (Test-Path -LiteralPath $expectedManifest)){
  throw 'Inscrição de teste não foi desfeita'
 }
 Write-Output '{"qa":"companion-native-hkcu","ok":true,"scope":"isolated-windows-user","commercialProof":false}'
}finally{
 if(Test-Path -LiteralPath $key){
  $value=(Get-Item -LiteralPath $key).GetValue('')
  if(-not $value -or [string]$value -like "$lab*"){
   Remove-Item -LiteralPath $key -Force -ErrorAction SilentlyContinue
  }
 }
 Remove-Item -LiteralPath $lab -Recurse -Force -ErrorAction SilentlyContinue
}
