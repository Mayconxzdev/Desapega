<#
.SYNOPSIS
  Gera um instalador candidato Windows x64 sem sobrescrever versões existentes.
#>
param(
  [switch]$SkipSidecarBuild,
  [string]$OutputPath
)
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host '=== 1/4 Compilando frontend React + Vite ===' -ForegroundColor Cyan
npm --prefix frontend run build
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar frontend.' }

Write-Host '=== 2/4 Empacotando sidecar Node.js ===' -ForegroundColor Cyan
if ($SkipSidecarBuild) {
  throw 'Nao e permitido pular o build do sidecar num pacote de producao: isso pode entregar frontend/backend antigos com EXE novo. Execute sem -SkipSidecarBuild.'
}
node scripts/build-sidecar.mjs
if ($LASTEXITCODE -ne 0) { throw 'Falha ao empacotar sidecar.' }

# Guardrail: a UI entregue pelo HTTP do sidecar precisa ser identica ao Vite mais novo.
$SourceDist = Join-Path $RootDir 'frontend\dist'
$PackagedDist = Join-Path $RootDir 'src-tauri\sidecar\frontend\dist'
if (-not (Test-Path -LiteralPath $PackagedDist -PathType Container)) { throw 'Frontend nao foi incorporado ao sidecar.' }
$SourceFiles = @(Get-ChildItem -LiteralPath $SourceDist -Recurse -File)
$PackedFiles = @(Get-ChildItem -LiteralPath $PackagedDist -Recurse -File)
if ($SourceFiles.Count -eq 0 -or $SourceFiles.Count -ne $PackedFiles.Count) { throw 'Sidecar contem frontend incompleto/desatualizado.' }
foreach ($SourceFile in $SourceFiles) {
  $Relative = $SourceFile.FullName.Substring($SourceDist.Length).TrimStart('\')
  $PackagedFile = Join-Path $PackagedDist $Relative
  if (-not (Test-Path -LiteralPath $PackagedFile -PathType Leaf)) { throw "Asset ausente no sidecar: $Relative" }
  $ExpectedHash = (Get-FileHash -LiteralPath $SourceFile.FullName -Algorithm SHA256).Hash
  $ActualHash = (Get-FileHash -LiteralPath $PackagedFile -Algorithm SHA256).Hash
  if ($ExpectedHash -ne $ActualHash) { throw "Frontend do sidecar divergente: $Relative" }
}
Write-Host "Frontend do sidecar verificado ($($SourceFiles.Count)/$($SourceFiles.Count) hashes)" -ForegroundColor Green

Write-Host '=== 3/4 Configurando ambiente MSVC, Windows SDK e NSIS ===' -ForegroundColor Cyan
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
$env:PATH = "$cargoBin;$env:PATH"
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path $vswhere)) { throw 'Visual Studio Build Tools com C++ precisa estar instalado.' }
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw 'Ferramentas MSVC x64 não encontradas.' }
$devshell = Join-Path $vs 'Common7\Tools\Microsoft.VisualStudio.DevShell.dll'
if (-not (Test-Path $devshell)) { throw 'Visual Studio DevShell não encontrado.' }
Import-Module $devshell
Enter-VsDevShell -VsInstallPath $vs -SkipAutomaticLocation -DevCmdArguments '-arch=x64 -host_arch=x64'
if (-not (Get-Command cl.exe -ErrorAction SilentlyContinue)) { throw 'MSVC não disponível.' }
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'

Write-Host '=== 4/4 Compilando Tauri v2 e instalador NSIS ===' -ForegroundColor Cyan
$buildPreference=$ErrorActionPreference
try {
  # Windows PowerShell 5.1 transforma stderr informativo de CLI nativa em NativeCommandError.
  # Apenas a chamada nativa usa Continue; o código de saída continua obrigatório.
  $ErrorActionPreference='Continue'
  npx tauri build --target x86_64-pc-windows-msvc
  $tauriExitCode=$LASTEXITCODE
} finally {
  $ErrorActionPreference=$buildPreference
}
if ($tauriExitCode -ne 0) { throw "Falha no build Tauri/NSIS (exit $tauriExitCode)." }

$ReleasesDir = Join-Path $RootDir 'releases'
New-Item -ItemType Directory -Force -Path $ReleasesDir | Out-Null

$TauriConfig = Get-Content -LiteralPath (Join-Path $RootDir 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json
$AppVersion = [string]$TauriConfig.version
if ([string]::IsNullOrWhiteSpace($AppVersion)) { throw 'Versão do aplicativo ausente em tauri.conf.json.' }

$NsisInstaller = $null
$NsisDirs = @(
  (Join-Path $RootDir 'src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis'),
  (Join-Path $RootDir 'src-tauri\target\release\bundle\nsis')
)
foreach ($NsisDir in $NsisDirs) {
  $ExpectedNsis = Join-Path $NsisDir "Desapega_${AppVersion}_x64-setup.exe"
  if (Test-Path -LiteralPath $ExpectedNsis -PathType Leaf) {
    $NsisInstaller = Get-Item -LiteralPath $ExpectedNsis
    break
  }
}
if (-not $NsisInstaller) {
  throw "Instalador NSIS da versão $AppVersion não encontrado após tauri build."
}
if ($NsisInstaller.VersionInfo.ProductVersion -ne $AppVersion) {
  throw "Versão interna NSIS inesperada: $($NsisInstaller.VersionInfo.ProductVersion); esperada $AppVersion."
}

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $suffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
  $OutputExe = Join-Path $ReleasesDir "Desapega-Setup-$stamp-$suffix-candidate.exe"
} else {
  $OutputExe = [System.IO.Path]::GetFullPath($OutputPath)
}
if (Test-Path -LiteralPath $OutputExe) { throw "Recusado sobrescrever artefato existente: $OutputExe" }
Copy-Item -LiteralPath $NsisInstaller.FullName -Destination $OutputExe
$sha256 = (Get-FileHash -LiteralPath $OutputExe -Algorithm SHA256).Hash
$signature = Get-AuthenticodeSignature -LiteralPath $OutputExe
Write-Host "Instalador candidato: $OutputExe" -ForegroundColor Green
Write-Host "SHA-256: $sha256"
Write-Host "Assinatura Authenticode: $($signature.Status)"
