# Auditoria Técnica do Código Atual — Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Auditoria independente somente leitura em `src/`, `frontend/src/`, `src-tauri/`, `scripts/`, `package.json`, `tests/` e análise do log operacional `%LOCALAPPDATA%\Desapega\sidecar-boot.log` (com redação de quaisquer dados sensíveis).  
**Status da Suíte:** `45/45` testes passando em `node --test --test-concurrency=1 tests/*.test.js`; `npm run doctor` OK.

---

## 1. Resumo Executivo

O **Desapega Hybrid** possui um núcleo local sólido (SQLite embutido via `node:sqlite`, criptografia DPAPI/AES-256-GCM, fila de worker persistente, motor de negociação com guardrails determinísticos, servidor HTTP local com token de sessão/bloqueio de origem externa e empacotamento Tauri v2 + sidecar Node.js).  
Contudo, **as integrações externas principais (OLX, Facebook Marketplace e WhatsApp) apresentam defeitos reais em produção/wizard** que impedem a conclusão confiável do fluxo ponta a ponta no ambiente do usuário:

1. **OLX (`src/platforms/adapters.js`):** `connectAccount('olx')` retorna `connected: true` imediatamente **sem login**, porque `PLATFORM_SELECTORS.olx.authIndicator` inclui `a[href*="/conta"]`, que já existe 3 vezes no cabeçalho público da página inicial `https://www.olx.com.br/` deslogada. Em seguida, `checkSession('olx')` navega para `https://www.olx.com.br/anuncios` (onde esse seletor não existe quando redirecionado/deslogado) e retorna `session_expired`. Além disso, `checkSession` descriptografa `restoredState` mas **não o injeta** no contexto do Playwright.
2. **Facebook Marketplace (`src/automation/browser-manager.js`, rede local):** O DNS configurado na interface `Ethernet` do host é `127.0.0.1` e falha especificamente em `www.facebook.com` (`ENOTFOUND`), enquanto resolve `www.olx.com.br` e `web.whatsapp.com`. Trata-se de **bloqueio/filtro DNS local externo ao app**, corretamente classificado por `BrowserCapabilityManager.checkDns()` como `dns_error` / `externalImpediment: true`.
3. **WhatsApp (`src/store.js`, `src/channels/whatsapp.js`, `frontend/src/components/SetupWizard.jsx`):** Origem exata do erro **`it.trim is not a function`**:
   - `WhatsAppChannel.setAuthorizedSellerPhone()` salva `'5511999999999'` como string em `store.setSetting('whatsapp_seller_phone', ...)`.
   - `Store.setSetting()` grava strings cruas no SQLite sem `JSON.stringify()`, mas `Store.getSetting()` executa `JSON.parse(row.value)`.
   - `JSON.parse('5511999999999')` converte a string numérica em **`number` (`5511999999999`)**.
   - `WhatsAppChannel.getStatus()` expõe `authorizedSellerPhone` como `number`.
   - `SetupWizard.jsx` (`loadWhatsApp()`) atribui esse `number` ao estado `waSellerPhone` (minificado para `it` no bundle `frontend/dist/assets/index-CFejwihm.js`).
   - Ao clicar em conectar/parear/testar, `handleWaConnect` / `handleWaTest` chama `waSellerPhone.trim()` (`it.trim()`), lançando `TypeError: it.trim is not a function`.
   - Adicionalmente, `whatsapp_dedicated_mode` sofre do mesmo bug de tipagem (`JSON.parse('false') === false`, e `false !== 'false'` avalia `true`, impedindo persistir `dedicatedMode = false` após reinício).
4. **Preparação vs. Homologação Real:** Componentes locais (SQLite, DPAPI, Playwright, WebView2, Worker, Teach Studio em `/lab`) estão operacionais; publicação real (OLX/Facebook), contas externas conectadas/homologadas e provedor de IA real (Ollama/LM Studio/nuvem) permanecem pendentes ou em modo fallback determinístico.

---

## 2. Separação: Operacional vs. Simulado/Stub vs. Apenas Documentado

| Componente / Fluxo | Estado Real | Evidência no Código |
| :--- | :--- | :--- |
| **Banco SQLite + Fila + Backups SHA-256** | **Operacional** | `src/store.js`, `src/backup.js`, `src/diagnostics.js` (`runSelfTest`). |
| **Criptografia DPAPI + Fallback AES-256-GCM** | **Operacional** | `src/security.js` (`@primno/dpapi` no Windows; AES-256-GCM fallback). |
| **Servidor HTTP Local + Auth Cookie + Origin Check** | **Operacional** | `src/server.js` (`ensureLocal`, cookie `desapega_session` HttpOnly, rotas REST). |
| **Motor de Negociação + Guardrails + NLP PT-BR** | **Operacional (Determinístico)** | `src/sales/nlp.js`, `src/sales/negotiation.js`, `src/policy.js`. |
| **Teach Studio + Replay no `/lab`** | **Operacional (Local/Simulado)** | `src/browser/teach-service.js`, `src/browser/replay.js`, `src/ui/lab.html`. |
| **Worker Queue (`prepare-listing`)** | **Operacional (Local)** | `src/worker.js` gera rascunhos locais com `prepareListingCopy`. |
| **IA (`AiRouter`)** | **Operacional apenas em fallback determinístico** | `src/ai/router.js`; Ollama (`127.0.0.1:11434`) e LM Studio (`127.0.0.1:1234`) não detectados por padrão, chaves cloud opcionais. |
| **WhatsApp (`WhatsAppChannel` / Baileys 6.7.24)** | **Parcial / Bugado na UI após salvar telefone** | `src/channels/whatsapp.js` implementa QR/pairing/SQLite auth, mas `it.trim is not a function` quebra o wizard quando telefone já foi salvo; QR/pairing no wizard não garante sessão ativa sem evento `connection === 'open'`. |
| **Telegram (`TelegramChannel`)** | **Operacional sob configuração manual** | `src/channels/telegram.js` (desabilitado por padrão). |
| **OLX (`MarketplaceAdapter('olx')`)** | **Não homologado / Bug no `connectAccount`** | `src/platforms/registry.js` (`publishing: 'not-validated'`), `connectAccount` dá falso positivo sem login. |
| **Facebook Marketplace (`MarketplaceAdapter('facebook')`)** | **Não homologado / Bloqueado por DNS local** | `src/platforms/registry.js` (`publishing: 'not-validated'`), `www.facebook.com` falha com `ENOTFOUND` no DNS `127.0.0.1`. |
| **Extensão de Navegador & RPA Desktop Nativo** | **Apenas planejado/stub** | `src/automation/router.js` (`CAPABILITIES.extension: 'planned-browser-extension'`, `desktop: 'planned-native-rpa'`, `chooseExecutor` retorna `available: false`). |

---

## 3. Investigação Detalhada dos 4 Bugs Reportados

### 3.1. Bug OLX: `connected: true` imediato sem login e depois `session_expired`

**Arquivos envolvidos:** `src/platforms/adapters.js` (linhas 21-25, 192-323, 340-404, 886-907), `src/platforms/registry.js` (linhas 7-18).

**Cadeia causal exata:**
1. Em `src/platforms/adapters.js` (linhas 22-24), `PLATFORM_SELECTORS.olx.authIndicator` é:
   ```js
   '[data-testid="user-menu"], a[href*="meus-anuncios"], a[href*="/conta"], [data-ds-component="DS-Avatar"]'
   ```
2. `connectAccount('olx')` abre `this.platform.homepage` (`https://www.olx.com.br/`).
3. Em inspeção real com Chrome via Playwright na página pública deslogada da OLX (`https://www.olx.com.br/`), o seletor `a[href*="/conta"]` **já possui `count = 3`** (links públicos de navegação no topo apontando para `https://conta.olx.com.br/anuncios`).
4. `#waitUntilAuthenticated()` chama `#hasAuthIndicator(activePage)`, que apenas verifica `(await page.locator(this.selectors.authIndicator).count()) > 0`. Como `count === 3`, retorna `true` imediatamente na primeira iteração, **sem o usuário ter feito login**.
5. Em seguida, `connectAccount` navega para `this.platform.sellingUrl` (`https://www.olx.com.br/anuncios`), mas valida apenas `sellingAreaVerified = isAllowedUrl('olx', activePage.url())` (linhas 300-305). Como qualquer redirecionamento para `conta.olx.com.br` ou `www.olx.com.br` satisfaz `allowedHosts: ['olx.com.br']`, `sellingAreaVerified` resulta `true` sem revalidar `#hasAuthIndicator` nem verificar ausência de tela de login.
6. O método salva o `storageState` vazio/deslogado em `olx.state.enc` e retorna `{ connected: true, status: 'connected', sellingAreaVerified: true }`.
7. Posteriormente, `checkSession('olx')` navega diretamente para `https://www.olx.com.br/anuncios`, onde na tela deslogada/redirecionada nenhum dos 4 seletores de `authIndicator` aparece (`count = 0`), retornando `{ authenticated: false, status: 'session_expired' }`.
8. **Defeito adicional em `checkSession()`:** Na linha 347 de `src/platforms/adapters.js`, `restoredState = await this.#loadEncryptedStorageState(targetPath)` descriptografa o arquivo `.state.enc`, porém **nunca injeta `restoredState` em `this.engine.withSession(...)`** (linhas 398-402), usando-o apenas para `hasSavedState: Boolean(restoredState)` e dependendo exclusivamente do diretório de perfil persistente do Chrome.

### 3.2. Bug Facebook: `ENOTFOUND` em `www.facebook.com` e DNS `127.0.0.1`

**Arquivos envolvidos:** `src/automation/browser-manager.js` (`checkDns`), `src/diagnostics.js` (`checkNetworkAndDns`).

**Diagnóstico observado no host:**
- `Get-DnsClientServerAddress -AddressFamily IPv4` mostra a interface `Ethernet` configurada com servidor DNS `{127.0.0.1}`.
- `C:\Windows\System32\drivers\etc\hosts` não contém entradas para `facebook`, `olx` ou `whatsapp`.
- `node:dns/promises` (`dns.lookup`) no host retornou:
  - `www.olx.com.br` -> `172.64.145.36` (OK)
  - `web.whatsapp.com` -> `157.240.226.60` (OK)
  - `www.facebook.com` -> `ENOTFOUND getaddrinfo ENOTFOUND www.facebook.com`
- No `sidecar-boot.log` histórico também consta: `page.goto: net::ERR_NAME_NOT_RESOLVED at https://www.facebook.com/marketplace/`.
- **Conclusão:** O resolver local em `127.0.0.1` está bloqueando ou falhando especificamente para `www.facebook.com`. O código atual do `BrowserCapabilityManager.checkDns()` e `diagnostics.js` detecta e classifica corretamente o cenário como `local_dns_block` / `externalImpediment: true`.

### 3.3. Bug WhatsApp: Origem exata de `it.trim is not a function` e fluxo QR/Pairing

**Arquivos envolvidos:**
- `src/store.js` (linhas 463-479: `setSetting` / `getSetting`)
- `src/channels/whatsapp.js` (linhas 402-403, 445-459, 475-485, 492-509)
- `frontend/src/components/SetupWizard.jsx` (linhas 190-202, 385-386, 420)
- Bundle gerado: `frontend/dist/assets/index-CFejwihm.js`

**Cadeia causal exata:**
1. `Store.setSetting(key, value)` grava `typeof value === 'string' ? value : JSON.stringify(value)` no SQLite.
2. `Store.getSetting(key)` executa `JSON.parse(row.value)` dentro de `try/catch` (retornando `row.value` apenas se o parse falhar).
3. Quando o usuário informa um número de telefone (ex.: `'5511999999999'`), `WhatsAppChannel.setAuthorizedSellerPhone()` grava a string pura `'5511999999999'` em `whatsapp_seller_phone`.
4. Na próxima inicialização (ou ao chamar `loadSetting`), `JSON.parse('5511999999999')` **tem sucesso e retorna o tipo `number` (`5511999999999`)**, não `string`.
5. `GET /api/whatsapp/status` retorna `{ authorizedSellerPhone: 5511999999999, ... }`.
6. No frontend (`SetupWizard.jsx` linhas 194-196), `loadWhatsApp()` executa `setWaSellerPhone(st.authorizedSellerPhone || st.sellerPhone)`.
7. No bundle minificado `frontend/dist/assets/index-CFejwihm.js`, o estado `waSellerPhone` foi renomeado para **`it`**:
   ```js
   async function Il(g){...try{const K=it.trim(),rt=dt?yt.trim():K;...}}
   ```
   E em `Un()` (`handleWaTest`):
   ```js
   await tt.whatsappTest({phoneNumber:it.trim()||yt.trim(),text:se})
   ```
8. Como `it` (`waSellerPhone`) é um `number`, `it.trim()` lança **`TypeError: it.trim is not a function`**.
9. **Bug irmão encontrado:** `whatsapp_dedicated_mode` é salvo via `String(this.dedicatedMode)` (`'false'`), mas `JSON.parse('false')` retorna booleano `false`. A linha 403 de `whatsapp.js` faz `this._loadSetting('whatsapp_dedicated_mode', 'true') !== 'false'`. Como `false !== 'false'` é `true`, o modo dedicado nunca permanece desativado após reinício.
10. **Auditoria QR/Pairing sem conexão comprovada:** Em `WhatsAppChannel.connect()` (`src/channels/whatsapp.js` linhas 516-695), o método resolve assim que `qr_ready` ou `pairing_ready` é emitido (ou no timeout de 12s), retornando o status atual, enquanto a conexão real depende do evento posterior `connection === 'open'`. No `SetupWizard.jsx`, o polling de 1.5s só monitora `status === 'connecting' || status === 'qr_ready'` (linha 221), **deixando de fazer polling quando `status === 'pairing_ready'`**, o que impede a UI de atualizar automaticamente para `connected` no pareamento por código.

### 3.4. Preparação: Componentes locais prontos vs. pendências

- Em `src/diagnostics.js` (linhas 482-568):
  - **Prontos localmente:** `storage_db` (SQLite v2), `dpapi_security` (Windows DPAPI CurrentUser), `browser_automation` (Playwright + Chrome/Edge), `webview2`.
  - **Pendentes / `homologacao_real`:** `network_dns` (bloqueio local de `www.facebook.com`), `local_ai` (sem Ollama/LM Studio ativo por padrão), `live_publishing_gate` (`livePublishingEnabled: false` por padrão — modo seguro de rascunhos locais).

---

## 4. Auditoria Transversal da Arquitetura e Qualidade

1. **Arquitetura & Empacotamento (`src-tauri/`, `scripts/`):**
   - `scripts/build-sidecar.mjs` empacota `src/server.js` em `server.mjs` e copia integralmente `node_modules` de produção + `node.exe`. É funcional, porém gera payload pesado ao copiar toda a árvore de dependências.
   - `src-tauri/tauri.conf.json` define `"csp": null`, desabilitando CSP na WebView2.
   - `src-tauri/src/lib.rs` gerencia corretamente o ciclo de vida do sidecar (`taskkill /F /T /PID` no encerramento) e grava logs em `%LOCALAPPDATA%\Desapega\sidecar-boot.log`.
2. **Análise do `%LOCALAPPDATA%\Desapega\sidecar-boot.log`:**
   - Confirma inicialização bem-sucedida do sidecar em `http://127.0.0.1:4177` em modo seguro.
   - Registra falhas históricas:
     - `[desapega] Helper de segurança DPAPI obrigatório para salvar sessão criptografada.` (ocorre se `MarketplaceAdapter` for instanciado sem `security`, como nos singletons `olxAdapter`/`facebookAdapter` em `adapters.js` linhas 979-980).
     - `[desapega] Cannot read properties of null (reading 'storageStatePath')` (sessão nula em execução anterior; hoje protegido por optional chaining em `server.js:534`).
     - `[desapega] page.goto: net::ERR_NAME_NOT_RESOLVED at https://www.facebook.com/marketplace/` (DNS local `127.0.0.1`).
     - `[desapega] Rota não encontrada` (chamada a rota inexistente no servidor).
3. **Contratos Frontend-Backend:**
   - `frontend/src/views/SettingsView.jsx:98` lê `acc?.account_label`, mas `store.js:254` (`inflateAccount`) retorna `accountLabel` (camelCase), fazendo a UI exibir sempre `'Não conectada'` mesmo quando há rótulo salvo.
   - `frontend/src/components/SetupWizard.jsx:221` não inclui `'pairing_ready'` no polling do WhatsApp.
4. **Concorrência & Persistência:**
   - `SessionLock` (`src/automation/router.js`) e `BrowserCapabilityManager.activeBrowsers` impedem concorrência na mesma plataforma.
   - `config.js` implementa `acquireInstanceLock` com PID para instância única.
   - `WorkerQueue` implementa recuperação de jobs presos em `running` (`recoverOnStartup`).
5. **Cobertura de Testes:**
   - Os 45 testes existentes cobrem bem o núcleo local e usam mocks/simulações (`/lab`) para OLX/Facebook/Baileys. Não havia teste de integração verificando o roundtrip `Store.setSetting` -> `WhatsAppChannel` com número telefônico como string nem teste contra seletores reais deslogados da OLX.
