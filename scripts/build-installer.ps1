﻿<#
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
