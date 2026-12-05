#Requires -Version 5.1
[CmdletBinding()]
param(
  [ValidateSet('help', 'menu', 'all', 'diagnose')]
  [string]$Mode = 'help',
  [switch]$AllowLegacyHeavyInstall,
  [switch]$SkipWingetInstall,
  [switch]$SkipOllamaStart,
  [string]$DefaultOllamaModel = 'qwen3.5:2b-q4_K_M'
)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

# Este helper é anterior à distribuição leve cloud-first. Por padrão ele apenas orienta.
if ($Mode -eq 'help') {
  Write-Host 'PREPARADOR LEGADO: não é necessário para o Desapega V1.' -ForegroundColor Yellow
  Write-Host 'Use o instalador Windows e o assistente A-G; não instale Ollama ou Stagehand por padrão.'
  Write-Host 'Kit atual: releases/Desapega-Verificar-e-Instalar-PC-Casa.ps1 + EXE + manifesto SHA256.'
  return
}
if ($Mode -in @('menu','all') -and -not $AllowLegacyHeavyInstall) {
  throw 'Instalação pesada legada só com opção explícita -AllowLegacyHeavyInstall; na V1 use o instalador NSIS.'
}

$dataDir = Join-Path $env:LOCALAPPDATA 'Desapega'
$helpersRoot = Join-Path $env:LOCALAPPDATA 'Desapega-Build-Helpers'
$repoRoot = Split-Path $PSScriptRoot -Parent
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null

$report = [ordered]@{
  timestamp = (Get-Date).ToString('o')
  machine = $env:COMPUTERNAME
  mode = $Mode
  steps = [ordered]@{}
}

function Test-CommandExists($name) {
  return [bool](Get-Command $name -ErrorAction SilentlyContinue)
}

function Find-FirstPath($candidates) {
  foreach ($p in $candidates) {
    if ($p -and (Test-Path $p)) { return $p }
  }
  return $null
}

function Read-YesNo($prompt, $defaultYes = $true) {
  $suffix = if ($defaultYes) { '[S/n]' } else { '[s/N]' }
  $ans = Read-Host "$prompt $suffix"
  if ([string]::IsNullOrWhiteSpace($ans)) { return $defaultYes }
  return $ans.Trim().ToLower().StartsWith('s') -or $ans.Trim().ToLower().StartsWith('y')
}

$hasWinget = Test-CommandExists 'winget'

function Step-WebView2([bool]$allowInstall) {
  Write-Host "[WebView2] Verificando Microsoft Edge WebView2 Runtime..." -ForegroundColor Yellow
  $wv2Keys = @(
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'HKCU:\Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  )
  $wv2Ver = $null
  foreach ($k in $wv2Keys) {
    if (Test-Path $k) {
      $pv = (Get-ItemProperty -Path $k -ErrorAction SilentlyContinue).pv
      if ($pv -and $pv -ne '0.0.0.0') { $wv2Ver = $pv; break }
    }
  }
  if ($wv2Ver) {
    Write-Host "  OK: WebView2 instalado ($wv2Ver)." -ForegroundColor Green
    $report.steps.webview2 = @{ status = 'ok'; version = $wv2Ver }
  } elseif ($allowInstall -and $hasWinget -and -not $SkipWingetInstall) {
    Write-Host "  Instalando WebView2 via winget oficial..." -ForegroundColor Cyan
    winget install --id Microsoft.EdgeWebView2Runtime --silent --accept-package-agreements --accept-source-agreements
    $report.steps.webview2 = @{ status = 'installed_via_winget' }
  } else {
    Write-Host "  AVISO: WebView2 ausente." -ForegroundColor DarkYellow
    $report.steps.webview2 = @{ status = 'missing' }
  }
}

function Step-Browsers([bool]$allowInstall, [bool]$installSecondOfficial) {
  Write-Host "[Navegadores] Verificando Chrome, Edge e Playwright Chromium..." -ForegroundColor Yellow
  $chromeCandidates = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  $edgeCandidates = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  )
  $chromePath = Find-FirstPath $chromeCandidates
  $edgePath = Find-FirstPath $edgeCandidates

  if ($allowInstall -and $hasWinget -and -not $SkipWingetInstall) {
    if (-not $chromePath) {
      Write-Host "  Instalando Google Chrome via winget oficial..." -ForegroundColor Cyan
      winget install --id Google.Chrome --silent --accept-package-agreements --accept-source-agreements
      $chromePath = Find-FirstPath $chromeCandidates
    }
    if (-not $edgePath -and ($installSecondOfficial -or -not $chromePath)) {
      Write-Host "  Instalando Microsoft Edge via winget oficial..." -ForegroundColor Cyan
      winget install --id Microsoft.Edge --silent --accept-package-agreements --accept-source-agreements
      $edgePath = Find-FirstPath $edgeCandidates
    }
  }

  $pwRoot = Join-Path $env:LOCALAPPDATA 'ms-playwright'
  $pwChromium = $null
  if (Test-Path $pwRoot) {
    $pwChromium = Get-ChildItem -Path $pwRoot -Recurse -Filter 'chrome.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
  }
  if ($allowInstall -and -not $pwChromium) {
    $sidecarNode = Join-Path $dataDir 'sidecar\node.exe'
    $sidecarCli = Join-Path $dataDir 'sidecar\node_modules\playwright\cli.js'
    $localCli = Join-Path $repoRoot 'node_modules\playwright\cli.js'
    if ((Test-Path $sidecarNode) -and (Test-Path $sidecarCli)) {
      & $sidecarNode $sidecarCli install chromium
    } elseif ((Test-CommandExists 'node') -and (Test-Path $localCli)) {
      & node $localCli install chromium
    } elseif (Test-CommandExists 'npx') {
      & npx --yes playwright install chromium
    }
    if (Test-Path $pwRoot) {
      $pwChromium = Get-ChildItem -Path $pwRoot -Recurse -Filter 'chrome.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
    }
  }

  Write-Host ("  Google Chrome:       " + ($(if ($chromePath) { $chromePath } else { 'nao instalado' }))) -ForegroundColor Gray
  Write-Host ("  Microsoft Edge:      " + ($(if ($edgePath) { $edgePath } else { 'nao instalado' }))) -ForegroundColor Gray
  Write-Host ("  Playwright Chromium: " + ($(if ($pwChromium) { $pwChromium } else { 'pendente (sera baixado na Etapa B)' }))) -ForegroundColor Gray

  $report.steps.browsers = @{
    chrome = $chromePath
    edge = $edgePath
    playwrightChromium = $pwChromium
  }
}

function Step-LocalAI([bool]$allowInstall, [bool]$pullModel) {
  Write-Host "[IA Local] Verificando Ollama e modelos compactos..." -ForegroundColor Yellow
  $ollamaExe = (Get-Command ollama -ErrorAction SilentlyContinue).Source
  if (-not $ollamaExe) {
    $ollamaExe = Find-FirstPath @(
      (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'),
      (Join-Path $env:ProgramFiles 'Ollama\ollama.exe')
    )
  }
  if ($allowInstall -and -not $ollamaExe -and $hasWinget -and -not $SkipWingetInstall) {
    Write-Host "  Instalando Ollama oficial via winget..." -ForegroundColor Cyan
    winget install --id Ollama.Ollama --silent --accept-package-agreements --accept-source-agreements
    $ollamaExe = Find-FirstPath @(
      (Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'),
      (Join-Path $env:ProgramFiles 'Ollama\ollama.exe')
    )
  }

  $ollamaRunning = [bool](Get-Process ollama -ErrorAction SilentlyContinue)
  if ($ollamaExe -and -not $ollamaRunning -and -not $SkipOllamaStart) {
    Write-Host "  Iniciando servico Ollama local em segundo plano..." -ForegroundColor Cyan
    Start-Process -FilePath $ollamaExe -ArgumentList 'serve' -WindowStyle Hidden
    Start-Sleep -Seconds 2
    $ollamaRunning = [bool](Get-Process ollama -ErrorAction SilentlyContinue)
  }

  $models = @()
  if ($ollamaExe -and $ollamaRunning) {
    $listOut = & $ollamaExe list 2>$null
    if ($listOut) {
      $models = ($listOut | Select-Object -Skip 1 | ForEach-Object { ($_ -split '\s+')[0] } | Where-Object { $_ })
    }
    if ($allowInstall -and $pullModel -and ($models -notcontains $DefaultOllamaModel)) {
      Write-Host "  Baixando modelo compacto recomendado ($DefaultOllamaModel)..." -ForegroundColor Cyan
      & $ollamaExe pull $DefaultOllamaModel
      $listOut = & $ollamaExe list 2>$null
      if ($listOut) {
        $models = ($listOut | Select-Object -Skip 1 | ForEach-Object { ($_ -split '\s+')[0] } | Where-Object { $_ })
      }
    }
  }

  Write-Host ("  Ollama: " + ($(if ($ollamaExe) { "$ollamaExe (ativo=$ollamaRunning)" } else { 'nao instalado' }))) -ForegroundColor Gray
  Write-Host ("  Modelos locais: " + ($(if ($models.Count) { $models -join ', ' } else { 'nenhum (modo deterministico ativo)' }))) -ForegroundColor Gray
  $report.steps.ollama = @{ path = $ollamaExe; running = $ollamaRunning; models = $models }
}

function Step-OpenSourceTools([bool]$allowInstall) {
  Write-Host "[Ferramentas Open Source] Verificando observadores auditados (Agent Browser / Stagehand)..." -ForegroundColor Yellow
  $agentAudit = Join-Path $helpersRoot 'agent-browser\desapega-audit-v1.json'
  $stagehandAudit = Join-Path $helpersRoot 'external-observers\stagehand\desapega-audit-v1.json'
  $sidecarAgent = Join-Path $dataDir 'sidecar\agent-browser\desapega-audit-v1.json'

  $pkgJson = Join-Path $repoRoot 'package.json'
  if ($allowInstall -and (Test-Path $pkgJson) -and (Test-CommandExists 'npm')) {
    if (-not (Test-Path $agentAudit)) {
      Write-Host "  Instalando e auditando Agent Browser 0.44.0 em pasta isolada..." -ForegroundColor Cyan
      Push-Location $repoRoot
      try {
        $env:DESAPEGA_AGENT_BROWSER_TEST_ROOT = Join-Path $helpersRoot 'agent-browser'
        npm run agent-browser:install -- --consent
      } finally { Pop-Location }
    }
    if (-not (Test-Path $stagehandAudit)) {
      Write-Host "  Instalando e auditando Stagehand 4.4.0 em pasta isolada..." -ForegroundColor Cyan
      Push-Location $repoRoot
      try {
        $env:DESAPEGA_EXTERNAL_OBSERVERS_ROOT = Join-Path $helpersRoot 'external-observers'
        npm run stagehand:install -- --consent
      } finally { Pop-Location }
    }
  }

  $stagehandSrc = Join-Path $helpersRoot 'external-observers\stagehand'
  $stagehandAppDst = Join-Path $dataDir 'external-observers\stagehand'
  if ((Test-Path $stagehandAudit) -and -not (Test-Path (Join-Path $stagehandAppDst 'desapega-audit-v1.json'))) {
    New-Item -ItemType Directory -Force -Path (Split-Path $stagehandAppDst -Parent) | Out-Null
    Copy-Item -Path $stagehandSrc -Destination $stagehandAppDst -Recurse -Force
  }

  $flauiMarker = Join-Path $dataDir 'external-flaui\verified.json'
  $flauiHelperSrc = Join-Path $helpersRoot 'external-flaui'
  if (-not (Test-Path $flauiMarker)) {
    if (Test-Path (Join-Path $flauiHelperSrc 'verified.json')) {
      New-Item -ItemType Directory -Force -Path (Join-Path $dataDir 'external-flaui') | Out-Null
      Copy-Item -Path (Join-Path $flauiHelperSrc '*') -Destination (Join-Path $dataDir 'external-flaui') -Recurse -Force
    } elseif ($allowInstall -and (Test-CommandExists 'dotnet') -and (Test-Path (Join-Path $repoRoot 'scripts\install-flaui.mjs'))) {
      $sdks = (& dotnet --list-sdks 2>$null)
      if ($sdks) {
        Write-Host "  Compilando FlaUI 5.0.0 self-contained (automacao nativa Windows)..." -ForegroundColor Cyan
        Push-Location $repoRoot
        try {
          $env:DESAPEGA_DATA_DIR = $dataDir
          node scripts/install-flaui.mjs --consent
        } finally { Pop-Location }
      }
    }
  }

  Write-Host ("  Agent Browser 0.44.0 (sidecar/helper): " + ($(if ((Test-Path $sidecarAgent) -or (Test-Path $agentAudit)) { 'pronto e auditado' } else { 'embutido no Pacote 2' }))) -ForegroundColor Gray
  Write-Host ("  Stagehand 4.4.0 (app/helper isolado):  " + ($(if ((Test-Path $stagehandAudit) -or (Test-Path (Join-Path $stagehandAppDst 'desapega-audit-v1.json'))) { 'pronto e auditado' } else { 'opcional nao instalado' }))) -ForegroundColor Gray
  Write-Host ("  FlaUI 5.0.0 (dialogo nativo Windows):  " + ($(if (Test-Path $flauiMarker) { 'compilado e verificado' } else { 'Win32 UIA fallback ativo' }))) -ForegroundColor Gray
  $report.steps.openSourceTools = @{
    agentBrowserReady = [bool]((Test-Path $sidecarAgent) -or (Test-Path $agentAudit))
    stagehandReady = [bool]((Test-Path $stagehandAudit) -or (Test-Path (Join-Path $stagehandAppDst 'desapega-audit-v1.json')))
    flauiReady = [bool](Test-Path $flauiMarker)
  }
}

function Step-CleanupMarkers() {
  Write-Host "[Limpeza] Removendo marcadores orfaos de navegador sem sessao salva..." -ForegroundColor Yellow
  $cleaned = @()
  foreach ($plat in @('olx', 'facebook')) {
    $stateFile = Join-Path $dataDir "sessions\$plat.state.enc"
    $markerFile = Join-Path $dataDir "profiles\$plat\.desapega-browser"
    if ((Test-Path $markerFile) -and -not (Test-Path $stateFile)) {
      $oldVal = (Get-Content $markerFile -ErrorAction SilentlyContinue) -join ''
      Remove-Item -Force $markerFile -ErrorAction SilentlyContinue
      $cleaned += "$plat ($oldVal)"
      Write-Host "  Removido marcador orfao: $plat ($oldVal)" -ForegroundColor Green
    }
  }
  $report.steps.orphanMarkersCleaned = $cleaned
}

Write-Host "================================================================" -ForegroundColor Cyan
Write-Host "  DESAPEGA HYBRID — PACOTE 1: PREPARACAO COMPLETA DO PC" -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Cyan
Write-Host ""

$selectedMode = $Mode
if ($selectedMode -eq 'menu') {
  Write-Host "Escolha como preparar este computador:" -ForegroundColor White
  Write-Host "  [1] Instalar e preparar TUDO automaticamente (recomendado)" -ForegroundColor Green
  Write-Host "  [2] Escolher por etapa (WebView2, Navegadores, IA Local, Open Source)" -ForegroundColor Yellow
  Write-Host "  [3] Apenas diagnosticar e limpar marcadores orfaos (sem baixar nada)" -ForegroundColor Gray
  Write-Host ""
  $choice = Read-Host "Digite 1, 2 ou 3 [padrao: 1]"
  if ([string]::IsNullOrWhiteSpace($choice) -or $choice.Trim() -eq '1') { $selectedMode = 'all' }
  elseif ($choice.Trim() -eq '2') { $selectedMode = 'step' }
  else { $selectedMode = 'diagnose' }
}

$report.mode = $selectedMode

if ($selectedMode -eq 'all') {
  Step-WebView2 -allowInstall $true
  Step-Browsers -allowInstall $true -installSecondOfficial $true
  Step-LocalAI -allowInstall $true -pullModel $true
  Step-OpenSourceTools -allowInstall $true
  Step-CleanupMarkers
} elseif ($selectedMode -eq 'step') {
  if (Read-YesNo "1) Verificar/instalar WebView2 Runtime?" $true) { Step-WebView2 -allowInstall $true }
  if (Read-YesNo "2) Verificar/instalar navegadores oficiais (Chrome + Playwright Chromium)?" $true) {
    $alsoEdge = Read-YesNo "   Instalar tambem o Microsoft Edge como segunda opcao oficial?" $false
    Step-Browsers -allowInstall $true -installSecondOfficial $alsoEdge
  }
  if (Read-YesNo "3) Verificar/iniciar IA Local (Ollama)?" $true) {
    $pull = Read-YesNo "   Baixar modelo compacto recomendado ($DefaultOllamaModel) se ainda nao existir?" $false
    Step-LocalAI -allowInstall $true -pullModel $pull
  }
  if (Read-YesNo "4) Verificar/instalar ferramentas open source auditadas (Agent Browser / Stagehand)?" $true) {
    Step-OpenSourceTools -allowInstall $true
  }
  Step-CleanupMarkers
} else {
  Step-WebView2 -allowInstall $false
  Step-Browsers -allowInstall $false -installSecondOfficial $false
  Step-LocalAI -allowInstall $false -pullModel $false
  Step-OpenSourceTools -allowInstall $false
  Step-CleanupMarkers
}

$reportPath = Join-Path $dataDir 'preparacao-pc-relatorio.json'
$report | ConvertTo-Json -Depth 6 | Set-Content -Path $reportPath -Encoding UTF8

Write-Host ""
Write-Host "================================================================" -ForegroundColor Green
Write-Host "  PREPARACAO FINALIZADA (modo: $selectedMode)" -ForegroundColor Green
Write-Host "  Relatorio: $reportPath" -ForegroundColor Gray
Write-Host "  Proximo passo: execute o Pacote 2 (Desapega-Setup-*.exe)." -ForegroundColor Cyan
Write-Host "================================================================" -ForegroundColor Green
