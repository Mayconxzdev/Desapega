<#
.SYNOPSIS
  Gera o instalador Windows (releases/Desapega-Setup.exe) do Desapega Hybrid.
#>
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host '=== 1/4 Compilando frontend React + Vite ===' -ForegroundColor Cyan
npm --prefix frontend run build
if ($LASTEXITCODE -ne 0) { throw 'Falha ao compilar frontend.' }

Write-Host '=== 2/4 Empacotando sidecar Node.js ===' -ForegroundColor Cyan
node scripts/build-sidecar.mjs
if ($LASTEXITCODE -ne 0) { throw 'Falha ao empacotar sidecar.' }

Write-Host '=== 3/4 Configurando ambiente MSVC, Windows SDK e NSIS ===' -ForegroundColor Cyan
$MsvcBin = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64'
$MsvcLib = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\lib\x64'
$MsvcInc = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Tools\MSVC\14.44.35207\include'

$WinSdkVer = '10.0.26100.0'
$WinSdkBin = "C:\Program Files (x86)\Windows Kits\10\bin\$WinSdkVer\x64"
$WinSdkLibUm = "C:\Program Files (x86)\Windows Kits\10\Lib\$WinSdkVer\um\x64"
$WinSdkLibUcrt = "C:\Program Files (x86)\Windows Kits\10\Lib\$WinSdkVer\ucrt\x64"
$WinSdkInc = "C:\Program Files (x86)\Windows Kits\10\Include\$WinSdkVer"
$NsisBin = 'C:\Program Files (x86)\NSIS'

$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'
$env:PATH = "$MsvcBin;$WinSdkBin;$NsisBin;$env:PATH"
$env:LIB = "$MsvcLib;$WinSdkLibUm;$WinSdkLibUcrt;$env:LIB"
$env:INCLUDE = "$MsvcInc;$WinSdkInc\ucrt;$WinSdkInc\um;$WinSdkInc\shared;$env:INCLUDE"

Write-Host '=== 4/4 Compilando Tauri v2 e instalador NSIS ===' -ForegroundColor Cyan
npx tauri build --target x86_64-pc-windows-msvc
if ($LASTEXITCODE -ne 0) { throw 'Falha no build Tauri/NSIS.' }

$ReleasesDir = Join-Path $RootDir 'releases'
New-Item -ItemType Directory -Force -Path $ReleasesDir | Out-Null

$NsisInstaller = Get-ChildItem -Path (Join-Path $RootDir 'src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis') -Filter '*-setup.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $NsisInstaller) {
  $NsisInstaller = Get-ChildItem -Path (Join-Path $RootDir 'src-tauri\target\release\bundle\nsis') -Filter '*-setup.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
}
if (-not $NsisInstaller) {
  throw 'Instalador NSIS não encontrado após tauri build.'
}

$OutputExe = Join-Path $ReleasesDir 'Desapega-Setup.exe'
Copy-Item -Path $NsisInstaller.FullName -Destination $OutputExe -Force
Write-Host "Instalador gerado com sucesso: $OutputExe" -ForegroundColor Green
