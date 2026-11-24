# Relatório de Homologação — Desapega Hybrid

> **Snapshot histórico de 23/11/2026.** Para a versão candidata 0.2.1 e evidências atuais por ambiente, consulte `IMPLEMENTATION_STATUS.md` e `quality/LOCAL_AGENT_HANDOFF.md`.

**Data de referência:** 23/11/2026  
**Versão do núcleo:** `desapega-hybrid@0.1.0` (`package.json`)  
**Versão do instalador Tauri:** `0.2.0` (`src-tauri/tauri.conf.json`)

Este relatório registra com transparência o que foi **efetivamente implementado, compilado e verificado** neste ambiente, o que foi **testado em navegador real (Chrome headless contra `/lab`)**, as **causas raízes corrigidas** após o primeiro teste de uso real e o que **permanece pendente de homologação em contas reais**. Nenhum dado sensível (credenciais, cookies, tokens ou conversas privadas) é exposto ou armazenado neste relatório.

---

## 1. Tabela Unificada de Homologação (Desapega Hybrid 2.0 — Gates A–F)

| Componente | Implementado | Mocks | Browser Real | Conta Real | Permitido | Operacional |
|---|---|---|---|---|---|---|
| **Shell Tauri v2 + `embedBootstrapper` + CSP + Tray** (`src-tauri/`) | Sim | N/A | Sim (WebView2 local) | N/A | Sim | Sim (build atualizado via `build-installer.ps1`) |
| **Instalador NSIS** (`releases/Desapega-Setup.exe`) | Sim | N/A | N/A | N/A | Sim | Sim (instalação/desinstalação `/S` validada) |
| **Interface React + `SetupWizard.jsx` (7 etapas)** (`frontend/`) | Sim | Sim | Sim (servida em `127.0.0.1:4177`) | Não | Sim | Sim |
| **Provisioner & `BrowserCapabilityManager`** (`src/provisioner.js`, `src/automation/browser-manager.js`) | Sim | Sim | Sim (Chrome headless `/lab`, `.desapega.lock` + `context.on('close')`) | N/A | Sim | Sim |
| **Persistência SQLite v3 (`settings` tipado, `operations`, `capabilities`, `outbox`)** (`src/store.js`) | Sim | Sim | Sim (via E2E `/lab`) | N/A | Sim | Sim |
| **Contratos, Circuit Breaker & Reconciliação** (`src/contracts.js`, `src/worker.js`) | Sim | Sim | Sim (E2E `/lab` ponta a ponta) | Não | Sim | Sim (em `/lab` e rascunhos) |
| **Segurança DPAPI (`encrypt`/`decrypt` + `sidecar/node.exe`)** (`src/security.js`, `src/backup.js`) | Sim | Sim | Sim (via E2E `/lab`) | N/A | Sim | Sim |
| **Servidor Loopback & Auth Local** (`src/server.js`) | Sim | Sim | Sim | N/A | Sim | Sim |
| **IA Adaptativa (`ModelRegistry` 2026 + `EvalEngine` + Determinístico)** (`src/ai/`) | Sim | Sim | N/A | Não | Sim | Sim (modo determinístico ativo; modelos 2026 sob demanda) |
| **NLP pt-BR (`"Desapega,"` no Self-Chat) & Negociação** (`src/sales/`, `src/policy.js`) | Sim | Sim | Sim (E2E `/lab`) | Não | Sim | Sim |
| **`WhatsAppProvider` + Baileys (`@lid`, `515`, `428`, `SingleActiveProviderLock`)** (`src/channels/`) | Sim | Sim | N/A | Não (requer celular real) | Sim | Parcial (pronto para parear; sem sessão real ativa) |
| **Telegram Bot (`ExclusiveChannelFallback`)** (`src/channels/telegram.js`) | Sim | Sim | N/A | Não | Sim | Desabilitado por padrão |
| **Motor Híbrido Playwright + IR v2 + Teach Studio** (`src/automation/router.js`, `src/browser/`) | Sim | Sim | Sim (Chrome headless real `/lab`) | Não | Sim (em `/lab` e assistido) | Sim |
| **Adaptador Laboratório (`/lab`)** (`src/platforms/adapters.js`) | Sim | Sim | Sim (Chrome headless real) | N/A | Sim | Sim |
| **Adaptador OLX Brasil (`authIndicator` restrito + `detailedCapabilities`)** (`src/platforms/`) | Sim | Sim | Não (apenas offline/domínio) | **Não** | **Bloqueado para envio ao vivo** | Não (somente rascunho/login assistido) |
| **Adaptador Facebook Marketplace (`detailedCapabilities` + DNS check)** (`src/platforms/`) | Sim | Sim | Não (apenas offline/domínio) | **Não** | **Bloqueado para envio ao vivo** | Não (somente rascunho/login assistido) |

---

## 2. Desapega Hybrid 2.0 (Gates A–F) — Resumo das Entregas

Sem apagar o histórico da entrega inicial e das correções anteriores, o ciclo **Desapega Hybrid 2.0** consolidou os seguintes avanços verificados:

- **Gate A.1 & C.1/C.4 (`src/store.js`, `src/contracts.js`, `src/worker.js`):** migração para `schema_migrations` v3 com coluna `value_type` em `settings` e decodificação conservadora (`setSetting`/`getSetting` tipados), novas tabelas `operations`, `capabilities` e `outbox`, contratos formais (`Operation`, `Capability`, `Verifier`, `classifyFailureCause`, `getRetryPolicy`), *circuit breaker* por `(platform, kind)` e `reconcileAwaitingVerification()`.
- **Gate A.2–A.5 (`src/platforms/registry.js`, `src/platforms/adapters.js`, `src/automation/browser-manager.js`):** URLs da OLX corrigidas (`https://www.olx.com.br/perfil/meus-anuncios` e `https://chat.olx.com.br/`), remoção de `a[href*="/conta"]` público de `olx.authIndicator` com checagem positiva + negativa (`loginPrompt`, `loginUrlPattern`), `checkSession()` com `storageState` descriptografado, sinal `"Terminei o login"` (`signalFinishLogin()`), fechamento manual tratado como `window_closed_by_user`, bloqueio de `User Data` pessoal do Chrome 136+, `.desapega.lock` com `fencingToken` monotônico e liberação em `context.on('close')`.
- **Gate B (`src/channels/whatsapp-provider.js`, `src/channels/whatsapp.js`, `src/sales/nlp.js`):** interface `WhatsAppProvider`, `SingleActiveProviderLock`, `ExclusiveChannelFallback` (`baileys`, `whatsapp_web_assisted`, `telegram`), persistência de `sock.user.lid` (`whatsapp_linked_lid`) para Self-Chat `@lid`, limite de tentativas em `515` (`maxRestartAttempts: 3`), estabilização antes de `requestPairingCode` (`428`), fila serializada de envio e exigência de invocação explícita `"Desapega, ..."` (ou foto + comando explícito) no Self-Chat *"Você"* para ignorar notas pessoais.
- **Gate C.2–C.3 (`src/automation/router.js`, `src/browser/`):** IR v2 (`semanticLocators`, `params`, `preconditions`, `postconditions`, `recovery`), coalescência de eventos `fill`, suporte a `div`/`span` com `tabindex` e `contenteditable`/`role="textbox"`, histórico de versões de habilidades persistido em SQLite para `rollbackSkill`, perfil de memória 8 GB (`lowMemoryProfile: true`, `maxConcurrentBrowsers: 1`) e `CAPABILITIES.visual: 'ready-midscene-ondemand'`.
- **Gate D (`src/ai/model-registry.js`, `src/ai/eval-engine.js`, `src/ai/router.js`):** `ModelRegistry` com catálogo 2026 (`qwen3.5-0.8b/2b/4b/9b`, `gemma-4-e2b/e4b`, `ministral-3-3b`, `lfm3-1.7b`), seleção por RAM livre e visão, `updateSignedCatalog` (SHA-256 + HMAC), `promoteCanary`, `rollbackCatalog`, `acquireSwapLock`/`releaseSwapLock` e `EvalEngine` com `GOLDEN_BENCHMARK_DATASET` (`policyViolations === 0`).
- **Gate E (`src/platforms/adapters.js`):** matriz granular `operationStatus(op)` e `detailedCapabilities()` (`available`, `technicallyVerified`, `permitted`, `blockedReason`), roteamento de resultados incertos para `awaiting_verification` (`reconciliationRequired: true`) e reauditoria de repositórios externos mantendo apenas módulos leves e sem contornos anti-bot.
- **Gate F (`src-tauri/tauri.conf.json`):** `webviewInstallMode.type` alterado para `embedBootstrapper` (instalação offline-friendly do WebView2) e política `csp` endurecida (`default-src 'self'; script-src 'self'; ... connect-src 'self' http://127.0.0.1:4177 ws://127.0.0.1:4177; object-src 'none'; frame-ancestors 'none'`).

---

## 3. Intervenções Humanas Indispensáveis

Mesmo com todas as camadas locais automatizadas, os seguintes passos **dependem obrigatoriamente de ação humana presencial**:

1. **Pareamento do WhatsApp (QR Code ou Código de Pareamento):** leitura do QR Code ou digitação do código de 8 caracteres no celular físico do usuário.
2. **Login manual na OLX Brasil:** inserção de credenciais, resolução de eventuais CAPTCHAs/2FA e clique em *"Terminei o login"*.
3. **Conectividade DNS e login manual no Facebook Marketplace:** garantir acesso de rede/DNS válido a `facebook.com`, autenticar manualmente na conta e resolver eventuais checkpoints/2FA.
4. **Aprovação real de anúncios, descontos e fechamento de venda:** revisão dos rascunhos/habilidades e confirmação explícita antes de aceitar propostas ou concluir vendas em contas reais.

---

## 4. Relatório de Causas Raízes (5 Bugs da Primeira Execução e Correções Verificadas)

Durante a inspeção e testes pós-instalação da primeira execução, foram identificados 5 defeitos reais de integração entre backend, automação, canal WhatsApp e interface React. Todos tiveram suas causas raízes corrigidas e cobertas por testes automatizados:

1. **Incompatibilidade de assinatura DPAPI (`encryptSecret` vs `encrypt`):**
   - **Causa raiz:** `src/security.js` exportava apenas `encryptSecret` / `decryptSecret`, enquanto `src/platforms/adapters.js` e `src/channels/whatsapp.js` invocavam `security.encrypt` / `security.decrypt`, causando falha silenciosa ou exceção ao criptografar sessões.
   - **Correção verificada:** `src/security.js` passou a exportar os aliases `encrypt` e `decrypt` apontando para `encryptSecret`/`decryptSecret`, e tanto `adapters.js` quanto `whatsapp.js` passaram a suportar ambos. Round-trip `dpapi:v1:` validado diretamente via `src-tauri/sidecar/node.exe` (`45/45`).

2. **Incompatibilidade de schema de diagnóstico no `SetupWizard.jsx`:**
   - **Causa raiz:** `SetupWizard.jsx` lia campos antigos (`overallStatus`, `diag.checks` como objeto, disco sem `freeGb`) e exibia barra de 100%/verde mesmo quando havia itens `warning`, `falha`, `indisponivel` ou `Ignorado`.
   - **Correção verificada:** `SetupWizard.jsx` passou a mapear exatamente `diag.status`, `diag.system` (`platform`, `arch`, `cpu` físico/lógico, `memory`, `disk.freeGb`) e `diag.checks` como array, com estados explícitos (`Não iniciado`, `Verificando`, `Preparando`, `Pronto`, `Parcial`, `Pendente do usuário`, `Ignorado`, `Falha`, `Indisponível`) onde `Ignorado` nunca aparece como concluído/verde, além de `<details>` expansível com "Detalhes técnicos" e botão de provisionamento via `Provisioner` (`/api/provision/run`, `/api/provision/browser`).

3. **Limite de 15s na conexão OLX e crash em `checkSession(null)`:**
   - **Causa raiz:** `connectAccount()` limitava o login manual a 15s (insuficiente para usuário digitar login/2FA) e `checkSession(null)` lançava `TypeError` ao desestruturar opções quando não havia sessão prévia salva.
   - **Correção verificada:** `checkSession(opts || {})` normaliza entradas nulas e `src/server.js` passa `{ storageStatePath: savedSession?.storageStatePath || null }`. `connectAccount()` passou a aguardar até `180_000` ms emitindo `CONNECT_STATES` explícitos (`abrindo_navegador` até `conectado` / `falha_recuperavel` / `intervencao_necessaria`).

4. **Erro de DNS local (`127.0.0.1` / `ERR_NAME_NOT_RESOLVED`) ao abrir Facebook Marketplace:**
   - **Causa raiz:** Quando a rede ou DNS local não resolvia `facebook.com` (ex.: ambiente offline ou DNS apontado para loopback), o navegador falhava com `ERR_NAME_NOT_RESOLVED` sem diagnóstico claro ao usuário.
   - **Correção verificada:** `adapters.js` passou a executar pré-checagem de DNS e capturar `ERR_NAME_NOT_RESOLVED`, retornando diagnóstico claro em português (*impedimento externo de rede*) e preservando o estado recuperável para nova tentativa.

5. **Ciclo de vida do QR Code no WhatsApp e chamada prematura de `requestPairingCode`:**
   - **Causa raiz:** Em `src/channels/whatsapp.js`, `requestPairingCode` podia ser chamado antes de o socket Baileys entrar em estado `connecting`/`qr` (gerando `Connection Closed` 428), e a UI não fazia polling da imagem QR.
   - **Correção verificada:** `connect()` registra `connection.update` e `creds.update` antes da conexão, aguarda emissão real de `qr`, `pairingCode` ou `open` (até `waitTimeoutMs`), controla expiração (`qrExpiresAt` de 60s), classifica desconexões (`classifyDisconnectReason`), faz backup antes de limpar credenciais no `loggedOut` (`_backupCredsBeforeClear`) e distingue `linkedAccountPhone` (robô) de `authorizedSellerPhone` (vendedor). Na UI, `SetupWizard.jsx` faz polling a cada `1,5s` e renderiza `<img src={waStatus.qrCodeDataUrl} />` com contador de expiração.

---

## 5. Evidências Executadas e Observadas Neste Ambiente

### 5.1 Suíte Completa de Testes (`node --test --test-concurrency=1 tests/*.test.js`)
Executado sequencialmente em Node.js `v22.22.0` após os Gates A–F:
- **Resultado observado:** **58/58 testes passaram, 0 falharam** (`duration_ms: 43807.83ms`), evoluindo sobre os marcos anteriores (`40/40` na Fase 8 e `45/45` após os 5 bugs de primeira execução).
- *(Nota técnica: executar `npm test` sem `--test-concurrency=1` pode disputar a porta padrão `127.0.0.1:4177` entre suítes E2E paralelas; com `--test-concurrency=1`, toda a suíte executa de forma determinística.)*
- **Cobertura observada:**
  - **Testes unitários e de integração com mocks (incluindo Gates A–E):** `adapters.test.js`, `browser.test.js`, `automation-new.test.js`, `core-new.test.js`, `store.test.js`, `policy.test.js`, `uploads.test.js`, `server.test.js`, `sales-channels.test.js`, `installed-and-failures.test.js`, `gate-a-store.test.js`, `gate-a-browser.test.js`, `gate-b-whatsapp.test.js`, `gate-c-ir-v2.test.js`, `gate-d-models.test.js` e `gate-e-adapters.test.js`.
  - **Testes E2E em Chrome headless real contra `/lab`:**
    - `tests/teach-e2e.test.js` (**2 testes E2E**): ciclo completo do Teach Studio (gravar, parametrizar, reproduzir, corrigir passo e rollback) e recuperação do Motor Híbrido sob mutação de DOM e erro de navegação.
    - `tests/e2e-sales-flow.test.js` (**1 teste E2E completo**): WhatsApp -> criação de produto -> publicação no `/lab` -> leitura de inbox -> resposta no DOM -> aprovação humana de desconto -> envio de aceite e atualização para `sold`.

### 5.2 Diagnóstico CLI (`npm run doctor`)
- **Resultado observado:** `Node: v22.22.0`, `SQLite embutido: OK`, `Playwright: instalado`, `OLX/Facebook: aguardando homologação. Nenhuma publicação ao vivo habilitada.`

---

## 6. O que Exige Homologação em Conta Real e Restrições Externas

- **Pareamento real do WhatsApp (Baileys):** leitura de QR Code ou código de pareamento com celular físico e estabilidade de reconexão em rede real.
- **Login manual e publicação/inbox ao vivo (OLX e Facebook Marketplace):** autenticação manual em contas reais, validação de seletores no DOM atual de produção e liberação explícita de `homologatedOperations` / `livePublishingEnabled`. Ambas as plataformas aplicam políticas anti-automação (CAPTCHA, 2FA, bloqueios preventivos).
- **Provedores reais de IA:** testes ponta a ponta com Ollama/LM Studio locais ou chaves reais de Gemini, OpenAI ou Anthropic.
- **Ambiente Windows limpo e Code Signing:** este host não possui `WindowsSandbox.exe`, Hyper-V, VirtualBox, VMware ou QEMU; a instalação limpa em VM Windows virgem e a assinatura digital do `Desapega-Setup.exe` (para evitar aviso do SmartScreen) permanecem pendentes antes de distribuição ampla.
