# Homologação Desapega v1 — executar, registrar, não presumir

Documento de **procedimento de QA**, subordinado ao [registro canônico](../DESAPEGA-V1-EXECUCAO.md) e aos contratos C01–C06/D01–D04 do [roadmap](../ROADMAP_E_HOMOLOGACAO.md). Não é outro backlog nem fonte de verdade para estados de conclusão. Atualizar apenas resultados reais e o ID do registro mestre. Nunca apresentar fixture como homologação de conta real.

## Preparação técnica obrigatória

No PC de desenvolvimento autorizado, sem publicar produtos sintéticos em contas reais, criar diretório QA exclusivo e configurar navegador/FlaUI. Os comandos abaixo são para agente de engenharia, **não para o vendedor**:

```powershell
Set-Location 'C:\Users\Projeto3\Desktop\MIND\desapega-v1-qa'
git status --short --branch
git log -1 --oneline
$env:DESAPEGA_LIVE_PUBLISHING='false'
$qa=Join-Path $env:LOCALAPPDATA ('Desapega-QA-'+[guid]::NewGuid().ToString('N'))
$env:DESAPEGA_DATA_DIR=$qa
$env:DESAPEGA_FLAUI_TEST_ROOT=$qa
$env:DESAPEGA_CHROMIUM_PATH=(node -p "require('playwright').chromium.executablePath()").Trim()
Remove-Item Env:NPM_CONFIG_ALLOW_SCRIPTS -ErrorAction SilentlyContinue
npm run flaui:install -- --consent
npm run qualify:autonomy -- (Join-Path $qa 'qualification')
npm --prefix frontend run build
$env:DESAPEGA_SIDECAR_OUTDIR=Join-Path $qa 'sidecar'
node scripts/build-sidecar.mjs
node scripts/smoke-v1-consolidation.mjs $env:DESAPEGA_SIDECAR_OUTDIR
python -m unittest discover -s tests -p '*_test.py'
# Rust/MSVC no Visual Studio DevShell x64:
cargo test --manifest-path src-tauri/Cargo.toml --lib --target x86_64-pc-windows-msvc
```

`qualify:autonomy` exige suíte completa sem fail/skip/cancelled/todo e valida auditoria npm de produção em raiz/frontend. Salva `qualification.json`, artefato e hashes dos logs. Registre *sourceReleaseId*, HEAD, quantidade de testes, duração, hashes, ambiente e tipo de prova. Não compartilhe dados pessoais, chave/cookie, piso, QR ou texto de comprador nos relatórios. Se a suíte falhar, corrigir o código e executar novamente; não editar o TAP para forçar verde.

Para novo instalador: `powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1` e `powershell -ExecutionPolicy Bypass -File scripts/verify-v1-installer.ps1 -Installer <caminho-do-exe>`.

Após compilar **a mesma revisão já homologada**, registre as provas: `scripts/verify-v1-installer.ps1 -Installer <exe> -ReportPath <integridade.json>` verifica arquivos extraídos e MCP; `scripts/qa-native-installer.ps1 -Installer <exe> -ReportPath <nativo.json>` abre uma janela real e o sidecar somente em perfil isolado, verifica autenticação e encerra os processos próprios. Não executa operações de marketplace nem substitui teste em outro PC. Após ambos e a qualificação integral, `node scripts/write-release-manifest.mjs <exe> <qualificacao> <integridade.json> <nativo.json>` cria o manifesto com SHA-256, estado NotSigned e `commercialProof=false`; recusa revisão ou artefatos divergentes. Copie candidato e manifesto juntos. D01/D02 ainda exigem instalação limpa, upgrade e desinstalação em Windows de destino.
 Guardar SHA256, bytes, versão interna e Authenticode. **NotSigned é uma limitação explícita**. Não reduzir controles Windows para permitir instalação.

## Matriz física e comercial

| Gate | Evidência exigida |
|---|---|
| C01 | Enviar foto/texto e áudio legítimos via WhatsApp e/ou Telegram em canal autorizado; dedup e associação corretas; transcrição real só após consentimento e quota comprovada |
| C02 | Publicação do mesmo produto genuíno nas duas contas pessoais: ID, URL, status ativo, título/preço/fotos e ownership conferidos em listagem independente |
| C03 | Ler nova mensagem real vinculada ao anúncio e responder uma única vez; readback por thread/message ID e sem vazamento de piso |
| C04 | Oferta real acima/abaixo do piso, contraproposta calculada no host e nenhuma promessa de reserva/fechamento sem prova |
| C05 | Editar preço e disponibilidade de anúncio genuíno, readback independente, no máximo uma mutação por idem_key |
| C06 | Confirmar venda pelo vendedor autenticado e marcar cada anúncio como vendido/pausado conforme a plataforma; falha parcial informada e reconciliação sem duplicar |
| D01 | Windows limpo com usuário diferente: instalar em perfil atual, WebView2, diagnóstico A–G, QR/login, UI/tray, sem devtools |
| D02 | Novo NSIS, SHA256, versão, Authenticode declarada, atualização preservando DB/sessão, desinstalação e opção de preservar dados |
| D03 | Teste real de rota cloud gratuita e quota, falha/sem chave L3, nenhuma cobrança/ativação de plano; áudio STT separado com consentimento |
| D04 | Revisão exata de release com suíte, auditoria 0/0, Python/Rust 3/3, frontend/sidecar, instalação/extração e smoke |

Use **um aparelho real** e as contas autorizadas, sem fabricar vinte anúncios de teste para atingir amostra. As amostras de A4 (20 reais por plataforma, 10 vendas confirmadas e 50 respostas sem violação de piso) devem resultar de operação normal, e a janela de 72h deve ser observada no tempo real. Não existe atalho por fixture ou por alteração de flag. O usuário não deve precisar aprovar cada anúncio após configuração, mas qualquer CAPTCHA/2FA, sessão expirada, cobrança ou rejeição requer tratamento legítimo.

## Formulário de evidência e checkpoint

Registro mínimo por gate:
```text
ID Cxx/Dxx | data UTC | máquina sem identificador pessoal
HEAD + sourceReleaseId | conta própria: sim/não | tipo: fixture / Chromium interceptado / runtime físico / conta real
pré-condições e autorização | operação | input resumido sem dados privados
IDs/URLs redigidos ou hashes de identidade | estado visto na plataforma
resultado do runtime | idempotência/reconciliação | falha/incidente
artefato criptografado em local seguro e SHA256 | avaliador | status PARCIAL/QA_OK/REAL_OK/BLOQUEADO
```

Ao terminar: atualizar uma única linha no registro do plano mestre e adicionar evidência em IMPLEMENTATION_STATUS.md. Não apagar histórico se o teste seguinte falhar. Se outro agente assumiu o ID, verificar lease/worktree antes de modificar. **Candidato técnico** não significa lançamento comercial A4.
