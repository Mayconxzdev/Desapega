<#
.SYNOPSIS
  Verifica um instalador candidato Desapega sem instalar no perfil do vendedor.
#>
param(
  [Parameter(Mandatory=$true)][string]$Installer,
  [string]$SevenZip = (Join-Path $env:ProgramFiles '7-Zip\7z.exe'),
  [string]$ReportPath
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$exe=(Resolve-Path -LiteralPath $Installer).Path
$source=(Resolve-Path -LiteralPath (Join-Path $root 'src-tauri\sidecar')).Path
if(-not (Test-Path -LiteralPath $SevenZip -PathType Leaf)){throw '7-Zip nao encontrado.'}
if(-not (Test-Path -LiteralPath (Join-Path $source 'server.mjs') -PathType Leaf)){throw 'Sidecar de referencia nao encontrado.'}
$extract=Join-Path ([IO.Path]::GetTempPath()) ('desapega-v1-installer-check-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $extract | Out-Null
try {
  & $SevenZip x -y "-o$extract" $exe | Select-Object -Last 10
  if($LASTEXITCODE -ne 0){throw 'Falha na extracao NSIS.'}
  $bundle=Get-ChildItem -LiteralPath $extract -Recurse -Filter server.mjs |
    Where-Object {Test-Path -LiteralPath (Join-Path $_.DirectoryName 'node.exe') -PathType Leaf} |
    Select-Object -First 1
  if(-not $bundle){throw 'Sidecar ausente no instalador.'}
  $essential=@(
    'server.mjs',
    'node.exe',
    'native-messaging-host.mjs',
    'extensions\desapega-companion\manifest.json',
    'extensions\desapega-companion\background.js',
    'extensions\desapega-companion\content.js',
    'extensions\desapega-companion\popup.html',
    'frontend\dist\index.html'
  )
  foreach($relative in $essential){
    $expected=Join-Path $source $relative
    $installedFile=Join-Path $bundle.DirectoryName $relative
    if(-not(Test-Path -LiteralPath $expected -PathType Leaf)){throw "Recurso obrigatório ausente da origem: $relative"}
    if(-not(Test-Path -LiteralPath $installedFile -PathType Leaf)){throw "Instalador não contém recurso obrigatório: $relative"}
  }
  # Empacotar extensão não equivale a instalá-la no navegador do usuário.
  # O handshake no PC de casa continua exigindo verificação independente.
  $files=@(Get-ChildItem -LiteralPath $source -Recurse -File)
  $mismatches=@(foreach($f in $files){
    $relative=$f.FullName.Substring($source.Length+1)
    $target=Join-Path $bundle.DirectoryName $relative
    if(-not(Test-Path -LiteralPath $target -PathType Leaf)){$relative;continue}
    if((Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash){$relative}
  })
  if($mismatches.Count -gt 0){$mismatches|Select-Object -First 10;throw 'Conteudo do instalador diverge do sidecar.'}
  Write-Output "HASH_MATCH=$($files.Count)/$($files.Count)"
  Push-Location $root
  try{
    $previousPreference=$ErrorActionPreference
    try {
      $ErrorActionPreference='Continue'
      node scripts/smoke-v1-consolidation.mjs $bundle.DirectoryName
      $smokeExitCode=$LASTEXITCODE
    } finally { $ErrorActionPreference=$previousPreference }
    if($smokeExitCode -ne 0){throw "Smoke do pacote extraido falhou (exit $smokeExitCode)."}
    $savedNativeRoot=$env:DESAPEGA_NATIVE_TEST_SIDECAR
    try{
      $env:DESAPEGA_NATIVE_TEST_SIDECAR=$bundle.DirectoryName
      $previousPreference=$ErrorActionPreference
      try {
        $ErrorActionPreference='Continue'
        node --test tests/companion-native-launcher.test.js
        $hostTestExitCode=$LASTEXITCODE
      } finally { $ErrorActionPreference=$previousPreference }
      if($hostTestExitCode -ne 0){throw "Host Native Messaging empacotado falhou no protocolo binário (exit $hostTestExitCode)."}
    }finally{
      if($null -eq $savedNativeRoot){Remove-Item Env:DESAPEGA_NATIVE_TEST_SIDECAR -ErrorAction SilentlyContinue}
      else{$env:DESAPEGA_NATIVE_TEST_SIDECAR=$savedNativeRoot}
    }
  }finally{Pop-Location}
  $item=Get-Item -LiteralPath $exe
  $report=[PSCustomObject]@{
    Installer=$item.FullName
    Bytes=$item.Length
    Sha256=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash
    Signature=(Get-AuthenticodeSignature -LiteralPath $exe).Status.ToString()
    MatchingSidecarFiles=$files.Count
    CompanionFilesIncluded=$true
    NativeMessagingHostIncluded=$true
    CommercialProof=$false
  }
  $json=$report|ConvertTo-Json
  if($ReportPath){
    $full=[IO.Path]::GetFullPath($ReportPath)
    if(Test-Path -LiteralPath $full){throw 'Report path already exists.'}
    [IO.File]::WriteAllText($full,$json,[Text.UTF8Encoding]::new($false))
  }
  $json
}finally{
  Remove-Item -LiteralPath $extract -Recurse -Force
}
