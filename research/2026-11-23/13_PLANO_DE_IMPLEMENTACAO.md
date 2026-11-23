# 13 — Plano de Implementação Priorizado — Desapega Hybrid

**Data:** 2026-11-23  
**Princípio Diretor:** Corrigir primeiro os **4 bugs reais comprovados** que impedem o funcionamento básico no ambiente do usuário, depois fechar as lacunas de sessão/IR/adaptadores e somente então homologar o ciclo completo ponta a ponta (WhatsApp -> Preparação -> Publicação Assistida -> Inbox -> Venda).

---

## Fase 1 — Correção dos 4 Bugs Reais (Bloqueadores Imediatos)

### Passo 1.1: Corrigir tipagem de `Store.getSetting` / `WhatsAppChannel` / `SetupWizard.jsx` (`it.trim is not a function`)
- **Arquivos alvo:** `src/store.js`, `src/channels/whatsapp.js`, `frontend/src/components/SetupWizard.jsx`, `frontend/src/views/SettingsView.jsx`.
- **Mudanças concretas:**
  1. Em `src/store.js` (`setSetting`/`getSetting`): padronizar contrato — ou sempre serializar com `JSON.stringify(value)` no `setSetting` (com migração defensiva de legado no `getSetting`), ou criar `getStringSetting(key, defaultValue)` que retorna `String(raw)` sem coerção implícita para `number`/`boolean`.
  2. Em `src/channels/whatsapp.js`: usar `getStringSetting` (ou coerção explícita `normalizePhone(this._loadSetting(...))`) para `whatsapp_seller_phone` e corrigir `whatsapp_dedicated_mode` (`String(raw) !== 'false'`), garantindo que `dedicatedMode = false` persista após reinício.
  3. Em `frontend/src/components/SetupWizard.jsx`: aplicar `String(waSellerPhone || '').trim()` em `handleWaConnect` e `handleWaTest`, e incluir `'pairing_ready'` na condição do polling de 1.5s (linha 221).
  4. Em `frontend/src/views/SettingsView.jsx:98`: corrigir `acc?.account_label` para `acc?.accountLabel || acc?.account_label` (alinhando com `store.js:254`).
- **Critério de aceite:** Teste de integração reproduzindo `setAuthorizedSellerPhone('5511999999999')` -> novo `WhatsAppChannel` -> `getStatus().authorizedSellerPhone` retorna `string`, `dedicatedMode = false` sobrevive ao reinício, e build do `frontend/` passa sem `TypeError`.

### Passo 1.2: Corrigir falso positivo de login e `checkSession` da OLX
- **Arquivos alvo:** `src/platforms/adapters.js`, `src/platforms/registry.js`.
- **Mudanças concretas:**
  1. Remover `a[href*="/conta"]` de `PLATFORM_SELECTORS.olx.authIndicator` (pois existe 3x na homepage deslogada). Usar indicadores exclusivos de sessão autenticada (ex.: `[data-testid="user-menu"]`, `[data-ds-component="DS-Avatar"]`, ausência de botão/formulário de login em `conta.olx.com.br` e acesso efetivo a `https://www.olx.com.br/perfil/meus-anuncios` sem redirect para login).
  2. Atualizar `registry.js`: corrigir `sellingUrl` para `https://www.olx.com.br/perfil/meus-anuncios` e `inboxUrl` para `https://chat.olx.com.br/`.
  3. Em `connectAccount('olx')`: após `#waitUntilAuthenticated`, navegar para `sellingUrl` e **revalidar** que não houve redirecionamento para `conta.olx.com.br` / login antes de salvar `olx.state.enc` e retornar `connected: true`.
  4. Em `checkSession()`: passar `restoredState` (quando existir) ao contexto/sessão em `this.engine.withSession(...)` em vez de apenas checar `Boolean(restoredState)`.
- **Critério de aceite:** Teste contra página simulada com `a[href*="/conta"]` deslogada não retorna `connected: true`; login real em janela visível só conclui após acesso validado a `meus-anuncios`.

### Passo 1.3: Corrigir ciclo de vida de janela e lock de sessão (`context.on('close')` + `.desapega.lock`)
- **Arquivos alvo:** `src/automation/browser-manager.js`, `src/automation/router.js`, `src/browser/teach-service.js`.
- **Mudanças concretas:**
  1. Em `BrowserCapabilityManager.launchPersistentContext`: registrar `context.on('close', ...)` imediatamente após o launch para limpar `this.activeBrowsers.delete(platform)` e notificar callbacks mesmo quando o usuário fechar a janela pelo "X".
  2. Adicionar lockfile cooperativo `<profileDir>/.desapega.lock` com PID (verificando se o PID ainda está vivo) em conjunto com `SessionLock` em memória.
  3. Em `getFallbackChain` / descoberta de binários no Windows: adicionar fallback para revisões `chromium-*` já presentes em `%LOCALAPPDATA%\ms-playwright` quando Chrome/Edge do sistema não estiverem disponíveis.
  4. Em `TeachService.start()`: registrar limpeza da sessão de gravação no `context.on('close')`.
- **Critério de aceite:** Fechar a janela do Chromium manualmente dispara limpeza imediata de `activeBrowsers` e `SessionLock`, permitindo nova abertura imediata sem reiniciar o Node.

### Passo 1.4: Melhorar diagnóstico e UX para bloqueio DNS do Facebook (`ENOTFOUND`)
- **Arquivos alvo:** `src/diagnostics.js`, `frontend/src/components/SetupWizard.jsx`.
- **Mudanças concretas:**
  1. Manter a classificação correta `local_dns_block` / `externalImpediment: true` (sem tentar contornar rede).
  2. Exibir na UI mensagem acionável em PT-BR explicando que o DNS local (`127.0.0.1`) bloqueou `www.facebook.com`, orientando o usuário a revisar Pi-hole/AdGuard/filtro local ou prosseguir apenas com OLX + WhatsApp.
- **Critério de aceite:** Wizard não trava no passo do Facebook quando `dns_error` ocorre e permite concluir a configuração da OLX e WhatsApp.

---

## Fase 2 — Endurecimento do WhatsApp Self-Chat & `WhatsAppProvider`

### Passo 2.1: Correções críticas no Baileys (`src/channels/whatsapp.js`)
1. **Capturar `this.ownLid`** em `connection === 'open'` a partir de `sock.user?.lid`.
2. **Fallback em 3 camadas para `@lid`:** (1) `^\d+@s\.whatsapp\.net`, (2) `store.contacts` / cache local, (3) `lidMapping.getPNForLID` + comparação direta com `this.ownLid` no modo Self-Chat (`fromMe: true`).
3. **Unificar chave de debounce:** normalizar `bucketKey` usando o telefone/JID canônico resolvido antes de enfileirar no `debounceBuckets`.
4. **Estabilizar `requestPairingCode` e `515`:** aguardar janela de estabilização (2–3s) antes de chamar `sock.requestPairingCode`, preservar `mode` original em reconexões de `515`, e impor teto de tentativas consecutivas de `515` (ex.: máx. 5) para evitar loop infinito.

### Passo 2.2: Extrair contrato `WhatsAppProvider`
- Definir interface fina (`connect`, `disconnect`, `sendMessage`, `onMessage`, `getStatus`) com `BaileysProvider` como implementação única ativa por vez (lock exclusivo no Store).

---

## Fase 3 — Orquestrador Cooperativo, Teach Studio IR v2 e IA por Tarefa

### Passo 3.1: Unificar `HybridAutomationEngine` (`src/automation/router.js`)
1. Alinhar `chooseExecutor()` com `CAPABILITIES.visual` (`available: true` como fallback seletivo).
2. Adicionar **Estratégia B local** (bounding box + `cursor: pointer` + `data-action` + região do formulário) antes de depender de VLM externo, garantindo funcionamento offline.
3. Expandir `#semanticObserveLocator` para incluir custom widgets (`div[data-action]`, `[role="listbox"]`, `[contenteditable="true"]`).

### Passo 3.2: Evoluir Teach Studio (`recorder-script.js`, `teach-service.js`, `replay.js`)
1. **Coalescing na gravação:** consolidar eventos consecutivos de `fill`/`change` no mesmo seletor.
2. **Suporte a cliques customizados e dropdowns React:** capturar `div`/`span` clicáveis com `cursor: pointer` ou `data-action`; em `replay.js`, adicionar fallback de clique + seleção por texto quando `<select>` nativo não existir.
3. **Persistir `versionHistory` em SQLite (`skill_versions`)** e gerar nova versão (`auto-healed`) sempre que `onSkillHealed` atualizar um seletor.

### Passo 3.3: Roteamento de IA por `taskType` (`src/ai/router.js`)
1. Separar `taskType` (`extract`, `chat`, `vision`, `dom_recovery`), mantendo `src/policy.js` 100% determinístico.
2. Checar `os.freemem() >= 4 GB` (não apenas RAM total) antes de acionar Ollama/LM Studio; preferir `ollama serve` / HTTP check em `127.0.0.1:11434` em vez de depender do tray app.
3. Adicionar suporte pré-configurado a `Groq` (OpenAI-compatible com chave via DPAPI) e circuit breaker após 3 timeouts consecutivos do runtime local.

---

## Fase 4 — Homologação Ponta a Ponta (WhatsApp -> Venda) e Empacotamento Windows

### Passo 4.1: Substituir stubs nos adaptadores OLX e Facebook (`src/platforms/adapters.js`)
1. Implementar extração real em `listListings` (OLX: `meus-anuncios`; FB: `/marketplace/you/selling` com `a[href*="/marketplace/item/"]`).
2. Atualizar verificação pós-publicação (`#verifyPublishedEvidence`) para aceitar fila de moderação/confirmação (OLX) e redirect para `/marketplace/you/selling` (FB).
3. Implementar `readInbox` com mapeamento `threadId` + `listingTitle` + `listingId` (OLX em `chat.olx.com.br`; FB em `/marketplace/inbox` com detecção de PIN E2EE como `assisted_required`).
4. Implementar `sendMessage` navegando ao `threadId` alvo e digitando via `pressSequentially()` (Lexical/React), sempre sob aprovação humana (HITL).
5. Substituir os stubs de `editListing` e `updateAvailability` por fluxos reais assistidos com confirmação humana (alertando sobre cota gratuita PF na OLX).

### Passo 4.2: Empacotamento Tauri v2 / NSIS (`src-tauri/`, `scripts/`)
1. Remover caminhos hardcoded de `scripts/build-installer.ps1` (usar `vswhere.exe` / `VsDevCmd.bat`).
2. Podar `node_modules` de produção antes do NSIS e trocar `downloadBootstrapper` por `embedBootstrapper` (ou `offlineInstaller` se alvo offline).
3. Implementar porta dinâmica (`4177` -> `:0`), `child.try_wait()` com tela de erro no `lib.rs`, rotação de logs (`tracing-appender` / NDJSON com `redactSecrets`), `tauri-plugin-updater` (Ed25519 + `kill_sidecar` antes de instalar), e validação em **Windows Sandbox (`.wsb`)**.

### Passo 4.3: Validação Ponta a Ponta do Ciclo Completo
1. Enviar fotos + descrição no WhatsApp Self-Chat ("Você") -> debounce agrupa em 1 rascunho.
2. `WorkerQueue` + `AiRouter` preparam título/preço/descrição em `pt-BR`.
3. Publicação assistida em OLX (e Facebook quando DNS permitir) com revisão humana antes do envio final e captura de evidência real.
4. Leitura de mensagem de comprador no inbox -> sugestão de resposta respeitando `policy.js` -> aprovação humana -> envio confirmado no DOM -> registro de venda/encerramento.
