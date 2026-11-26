param(
  [string]$DataDir = "$env:LOCALAPPDATA\Desapega",
  [string[]]$ChromeExtensionIds = @(),
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$IdsJson = if ($ChromeExtensionIds.Count -gt 0) { ($ChromeExtensionIds | ConvertTo-Json -Compress) } else { '[]' }

$NodeScript = @"
import { pathToFileURL } from 'node:url';
const { ExtensionBridgeManager } = await import(pathToFileURL(process.argv[1]).href);
const bridge = new ExtensionBridgeManager({ dataDir: process.argv[2] });
const ids = JSON.parse(process.argv[3] || '[]');
const res = bridge.materializeNativeHostFiles({ chromeExtensionIds: ids });
console.log(JSON.stringify(res));
"@

$ModulePath = Join-Path $RepoRoot 'src\integrations\extension-bridge.js'
$ManifestJson = & node --input-type=module -e $NodeScript $ModulePath $DataDir $IdsJson
if ($LASTEXITCODE -ne 0) {
  throw "Falha ao materializar manifestos Native Messaging."
}
$Info = $ManifestJson | ConvertFrom-Json

$Targets = @(
  @{ Path = "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\$($Info.hostName)"; Value = $Info.chromiumManifestPath },
  @{ Path = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$($Info.hostName)"; Value = $Info.chromiumManifestPath },
  @{ Path = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$($Info.hostName)"; Value = $Info.chromiumManifestPath },
  @{ Path = "HKCU:\Software\Mozilla\NativeMessagingHosts\$($Info.hostName)"; Value = $Info.firefoxManifestPath }
)

foreach ($Target in $Targets) {
  if ($DryRun) {
    Write-Output "[DRY-RUN] $($Target.Path) => $($Target.Value)"
  } else {
    New-Item -Path $Target.Path -Force | Out-Null
    Set-ItemProperty -Path $Target.Path -Name '(Default)' -Value $Target.Value
    Write-Output "[OK] $($Target.Path) => $($Target.Value)"
  }
}
