#Requires -Version 5.1
<#
.SYNOPSIS
  Retomada segura do agente local: commit correto -> CI verde -> kit exato -> verificação.
.DESCRIPTION
  Nunca altera branches com trabalho não salvo, nem solicita senhas de marketplace.
  Não instala automaticamente. O modo install requer decisão explícita.
.EXAMPLE
  .\scripts\home-agent-prepare.ps1 -Action status
  .\scripts\home-agent-prepare.ps1 -Action sync
  .\scripts\home-agent-prepare.ps1 -Action download
  .\scripts\home-agent-prepare.ps1 -Action install -PackageDir .\releases\pc-casa-<sha>
#>
[CmdletBinding()]
param(
 [ValidateSet('status','sync','download','install')][string]$Action='status',
 [string]$RepoDir=(Join-Path $PSScriptRoot '..'),
 [string]$Branch='desapega-nuvem',
 [string]$PackageDir='',
 [switch]$AllowExistingDataUpgrade,
 [switch]$SkipNetwork
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$repo='Mayconxzdev/Desapega'
$root=(Resolve-Path -LiteralPath $RepoDir).Path
if(-not (Get-Command git -ErrorAction SilentlyContinue)){throw 'Git não instalado. O agente local deve instalar o Git antes de sincronizar fontes.'}
$top=(& git -C $root rev-parse --show-toplevel 2>$null)
if($LASTEXITCODE -ne 0 -or -not $top){throw 'Execute dentro do checkout do Desapega.'}
$top=[IO.Path]::GetFullPath(([string]$top).Trim().Replace('/',[IO.Path]::DirectorySeparatorChar))
$rootCanonical=[IO.Path]::GetFullPath($root.Replace('/',[IO.Path]::DirectorySeparatorChar))
if($top.TrimEnd('\','/') -ine $rootCanonical.TrimEnd('\','/')){throw 'O caminho indicado não é a raiz do repositório.'}
$origin=(& git -C $root remote get-url origin 2>$null)
if($LASTEXITCODE -ne 0 -or $origin -notmatch '^(https://github\.com/|git@github\.com:|ssh://git@github\.com/|https://[^/@]+@github\.com/)(Mayconxzdev/Desapega)(\.git)?/?$'){
 throw 'Origin não corresponde ao repositório oficial Mayconxzdev/Desapega.'
}
if($Branch -notin @('desapega-nuvem','main')){throw 'Somente branches aprovadas: desapega-nuvem ou main.'}
$current=(& git -C $root branch --show-current)
if($null -eq $current){$current=''}else{$current=([string]$current).Trim()}
$dirty=@(& git -C $root status --porcelain --untracked-files=normal)
$head=(& git -C $root rev-parse HEAD).Trim()
if($LASTEXITCODE -ne 0){throw 'Não foi possível identificar HEAD.'}
function TrustedVerifier([string]$sha,[string]$downloadFolder){
 $sourcePath='releases/Desapega-Verificar-e-Instalar-PC-Casa.ps1'
 $source=Join-Path $root 'releases\Desapega-Verificar-e-Instalar-PC-Casa.ps1'
 $packaged=Join-Path $downloadFolder 'Desapega-Verificar-e-Instalar-PC-Casa.ps1'
 if(((& git -C $root rev-parse HEAD).Trim()) -cne $sha){throw 'Primeiro rode -Action sync no checkout limpo. Código local e instalador devem ser da mesma revisão.'}
 if(-not(Test-Path -LiteralPath $source) -or -not(Test-Path -LiteralPath $packaged)){throw 'Verificador ausente no código ou pacote.'}
 & git -C $root diff --quiet HEAD -- $sourcePath
 if($LASTEXITCODE -ne 0){throw 'Verificador local alterado: preserve-o e use um checkout limpo.'}
 & git -C $root diff --cached --quiet HEAD -- $sourcePath
 if($LASTEXITCODE -ne 0){throw 'Verificador alterado no staging: use um checkout limpo.'}
 # Git pode converter CRLF no Windows; normalizar somente as quebras de linha.
 $sourceText=([IO.File]::ReadAllText($source,[Text.UTF8Encoding]::new($false))).TrimStart([char]0xFEFF).Replace("`r`n","`n")
 $packagedText=([IO.File]::ReadAllText($packaged,[Text.UTF8Encoding]::new($false))).TrimStart([char]0xFEFF).Replace("`r`n","`n")
 if($sourceText -cne $packagedText){throw 'Verificador do artefato diverge do código revisado; não executar script desconhecido.'}
 return $source
}
if($Action -eq 'status'){
 $refName="refs/remotes/origin/$Branch"
 & git -C $root show-ref --verify --quiet $refName
 if($LASTEXITCODE -eq 0){$remoteRef=(& git -C $root rev-parse $refName).Trim()}
 else{$remoteRef='não encontrado; execute git fetch origin'}
 [pscustomobject]@{
  repo=$repo;branchAtual=$current;headLocal=$head;branchDesejada=$Branch;refRemotaLocal=$remoteRef
  alteracoesLocais=$dirty.Count;ghDisponivel=[bool](Get-Command gh -ErrorAction SilentlyContinue)
  aviso='Status não faz git switch/reset/clean. A ref remota pode estar desatualizada.'
 } | ConvertTo-Json -Compress
 exit 0
}
if($Action -eq 'sync'){
 # O Git preserva arquivos não rastreados e recusa conflitos de nome.
 # Só é perigoso fazer fast-forward com modificações rastreadas locais.
 $trackedDirty=@(& git -C $root diff --name-only; & git -C $root diff --cached --name-only)
 if($trackedDirty.Count -gt 0){
  throw "Checkout com $($trackedDirty.Count) alteração(ões) rastreada(s). Preserve-as; use outro clone limpo em vez de switch/reset/clean."
 }
 & git -C $root fetch --quiet origin $Branch 2>$null
 if($LASTEXITCODE -ne 0){throw 'Falha no git fetch.'}
 $sha=(& git -C $root rev-parse "refs/remotes/origin/$Branch").Trim()
 if($sha -notmatch '^[a-f0-9]{40}$'){throw 'Ref remota inválida.'}
 if($current -ne $Branch){
  & git -C $root show-ref --verify --quiet "refs/heads/$Branch"
  if($LASTEXITCODE -eq 0){& git -C $root switch --quiet $Branch 2>$null}
  else{& git -C $root switch --quiet --track -c $Branch "origin/$Branch" 2>$null}
  if($LASTEXITCODE -ne 0){throw 'Troca de branch recusada sem alteração forçada.'}
 }
 & git -C $root merge-base --is-ancestor HEAD "origin/$Branch"
 if($LASTEXITCODE -ne 0){throw 'Branch local divergiu; não fazer merge/rebase/reset automático.'}
 & git -C $root merge --ff-only --quiet "origin/$Branch" 2>$null
 if($LASTEXITCODE -ne 0){throw 'Fast-forward recusado; preserve mudanças locais.'}
 if((& git -C $root rev-parse HEAD).Trim() -cne $sha){throw 'HEAD após sync não corresponde à origem.'}
 [pscustomobject]@{status='synced';branch=$Branch;head=$sha;preservedWorktree=$true}|ConvertTo-Json -Compress
 exit 0
}
if($Action -eq 'download'){
 if(-not (Get-Command gh -ErrorAction SilentlyContinue)){
  throw 'GitHub CLI (gh) indisponível. Use Actions no navegador ou instale gh e autentique a sua própria conta GitHub.'
 }
 # Fetch de referências é seguro com mudanças locais; NÃO faz checkout/rebase.
 & git -C $root fetch --quiet origin $Branch 2>$null
 if($LASTEXITCODE -ne 0){throw 'git fetch falhou; verifique acesso ao GitHub.'}
 $sha=(& git -C $root rev-parse "refs/remotes/origin/$Branch").Trim()
 if($sha -notmatch '^[a-f0-9]{40}$'){throw 'Ref remota inválida.'}
 if($head -cne $sha){throw 'Código local desatualizado; execute -Action sync no checkout limpo antes do download.'}
 $runId=$null
 if($Branch -eq 'main'){
  # Push na main: GITHUB_SHA e headSha são o próprio commit de main.
  $runList=(& gh run list --repo $repo --branch main --commit $sha --json databaseId,headSha,status,conclusion --limit 30 2>$null)
  if($LASTEXITCODE -ne 0){throw 'Consulta de CI na main falhou.'}
  $runs=@(($runList -join "`n"|ConvertFrom-Json)|Where-Object {
   $_.headSha -eq $sha -and $_.status -eq 'completed' -and $_.conclusion -eq 'success'
  })
  if($runs.Count -lt 1){throw 'Main não possui CI verde no commit solicitado.'}
  $runId=[string]$runs[0].databaseId
 }else{
  # Pull Request: os jobs executam no SHA virtual de merge. O HEAD real
  # de checkout é headRefOid, não o headSha do job/GITHUB_SHA.
  $prRaw=(& gh pr view $Branch --repo $repo --json number,headRefOid,headRefName,state 2>$null)
  if($LASTEXITCODE -ne 0){throw 'Pull Request da branch indisponível. Verifique acesso e branch.'}
  $pr=($prRaw -join "`n"|ConvertFrom-Json)
  if($pr.headRefOid -cne $sha -or $pr.headRefName -cne $Branch){throw 'PR mudou de commit/branch durante a preparação.'}
  $checksRaw=(& gh pr checks $pr.number --repo $repo --json name,bucket,link 2>$null)
  if($LASTEXITCODE -ne 0){throw 'Os checks do HEAD do PR não estão todos verdes.'}
  $checks=@($checksRaw -join "`n"|ConvertFrom-Json)
  # Windows PowerShell 5.1 pode decodificar a saída UTF-8 de gh com OEM;
  # vincular gates por títulos ASCII estáveis, sem depender de acentuação.
  $required=@(
   '^Testes.*Sidecar$',
   '^Core Linux',
   '^OpenClaw upstream real',
   '^Build Tauri Windows'
  )
  foreach($name in $required){
   if(-not @($checks|Where-Object {$_.name -match $name -and $_.bucket -eq 'pass'}).Count){
    throw "Gate do PR não comprovado para o HEAD: $name"
   }
  }
  $windows=@($checks|Where-Object {$_.name -match $required[3] -and $_.bucket -eq 'pass'})
  $linkMatch=if($windows.Count -eq 1){[regex]::Match([string]$windows[0].link,'/actions/runs/([0-9]+)(?:/|$)')}else{$null}
  if(-not $linkMatch -or -not $linkMatch.Success){
   throw 'Check Windows não aponta unicamente para uma execução do GitHub Actions.'
  }
  $runId=$linkMatch.Groups[1].Value
  $runRaw=(& gh run view $runId --repo $repo --json status,conclusion,headBranch,event 2>$null)
  if($LASTEXITCODE -ne 0){throw 'Não foi possível confirmar execução dos testes do PR.'}
  $run=$runRaw -join "`n"|ConvertFrom-Json
  if($run.status -ne 'completed' -or $run.conclusion -ne 'success' -or
     $run.event -ne 'pull_request' -or $run.headBranch -cne $Branch){
    throw 'CI Windows não pertence a um PR verde desta branch.'
  }
 }
 if([string]$runId -notmatch '^\d+$'){throw 'ID do CI inválido.'}
 $short=$sha.Substring(0,7)
 $dest=if($PackageDir){[IO.Path]::GetFullPath($PackageDir)}else{Join-Path $root "releases\pc-casa-$short"}
 if(Test-Path -LiteralPath $dest){
  if(@(Get-ChildItem -LiteralPath $dest -Force -ErrorAction Stop).Count -gt 0){throw "Destino não está vazio: $dest. Não misture revisões."}
 }else{New-Item -ItemType Directory -Force -Path $dest|Out-Null}
 & gh run download $runId --repo $repo --name desapega-windows-candidate --dir $dest 2>$null
 if($LASTEXITCODE -ne 0){throw 'Download do kit pelo CI falhou. Não use instalação parcialmente baixada.'}
 $manifestFiles=@(Get-ChildItem -LiteralPath $dest -File -Filter '*.manifest.json')
 $verifier=Join-Path $dest 'Desapega-Verificar-e-Instalar-PC-Casa.ps1'
 if($manifestFiles.Count -ne 1 -or -not(Test-Path -LiteralPath $verifier)){throw 'O artefato não contém manifesto único e verificador.'}
 $manifest=Get-Content -LiteralPath $manifestFiles[0].FullName -Raw -Encoding UTF8|ConvertFrom-Json
 if($manifest.gitCommit -cne $sha -or $manifest.ci.sha -cne $sha -or [string]$manifest.ci.runId -cne $runId){
  throw 'Kit não pertence ao SHA e run selecionados; instalação bloqueada.'
 }
 $sourceVerifier=TrustedVerifier $sha $dest
 & $sourceVerifier -Mode inspect -SkipNetwork -Manifest $manifestFiles[0].FullName
 if(-not $?){throw 'Inspeção do kit falhou.'}
 [pscustomobject]@{
  status='verified';branch=$Branch;commit=$sha;runId=$runId;folder=$dest
  installer=$manifest.installer;sha256=$manifest.sha256;commercialProof=$false
  next="Abra o instalador .exe de forma normal, ou use -Action install -PackageDir '$dest' com autorização."
 } | ConvertTo-Json -Compress
 exit 0
}
# A instalação NÃO baixa nem muda branch. Exige kit já verificado, e não
# encerra outro Desapega, instala dependência paga ou copia sessões.
if(-not $PackageDir){throw 'Informe -PackageDir para selecionar explicitamente o kit a instalar.'}
$dest=(Resolve-Path -LiteralPath $PackageDir).Path
$manifests=@(Get-ChildItem -LiteralPath $dest -File -Filter '*.manifest.json')
if($manifests.Count -ne 1){throw 'Pacote deve conter exatamente um manifesto.'}
$manifest=Get-Content -LiteralPath $manifests[0].FullName -Raw -Encoding UTF8|ConvertFrom-Json
& git -C $root fetch --quiet origin $Branch 2>$null
if($LASTEXITCODE -ne 0){throw 'Não foi possível validar a revisão remota.'}
$sha=(& git -C $root rev-parse "refs/remotes/origin/$Branch").Trim()
if($manifest.gitCommit -cne $sha){throw 'Kit não corresponde ao commit atual do branch remoto. Baixe o kit novo.'}
$verifier=Join-Path $dest 'Desapega-Verificar-e-Instalar-PC-Casa.ps1'
if(-not (Test-Path -LiteralPath $verifier)){throw 'Verificador do kit não encontrado.'}
$sourceVerifier=TrustedVerifier $sha $dest
$opts=@{Mode='install';Manifest=$manifests[0].FullName;LaunchAfterInstall=$true;SkipNetwork=$SkipNetwork.IsPresent}
if($AllowExistingDataUpgrade){$opts.AllowExistingDataUpgrade=$true}
& $sourceVerifier @opts
if(-not $?){throw 'Instalação verificada falhou; consulte diagnóstico.'}
