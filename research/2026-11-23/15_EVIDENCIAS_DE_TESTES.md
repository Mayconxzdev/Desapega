# Evidências de Testes, Reprodução de Bugs e PoCs de Laboratório — Desapega Hybrid

**Data:** 2026-11-23  
**Responsável:** Code Auditor, Lab Verifier & Independent Synthesis Lead (execução somente leitura, sem alteração de código-fonte ou dados operacionais).  
**Regra Epistêmica:** Este documento separa rigorosamente:
1. **Resultados Medidos / Observados** (executados neste host com saída real verificada);
2. **Alegações de Documentação / Repositórios Externos** (observadas em docs/repos, não executadas localmente);
3. **Hipóteses Técnicas / Estimativas** (inferências de arquitetura ou estimativas de hardware de usuário final).

---

## 1. Suíte de Testes Existente do Projeto (Medido)

### 1.1. Execução completa (`node --test --test-concurrency=1 tests/*.test.js`)

- **Classificação:** Resultado Medido
- **Comando:** `node --test --test-concurrency=1 tests/*.test.js`
- **Resultado observado:**
  - `tests`: **45**
  - `suites`: 0
  - `pass`: **45**
  - `fail`: **0**
  - `cancelled`: 0
  - `skipped`: 0
  - `todo`: 0
  - `duration_ms`: `31015.1998` (~31.0s)
- **Escopo coberto pelos testes existentes:**
  - `adapters.test.js`, `automation-new.test.js`, `browser.test.js`, `core-new.test.js`, `e2e-sales-flow.test.js`, `installed-and-failures.test.js`, `policy.test.js`, `sales-channels.test.js`, `server.test.js`, `store.test.js`, `teach-e2e.test.js`, `uploads.test.js`.
  - **Limitação observada:** Os fluxos de OLX, Facebook e WhatsApp nos testes usam mocks, stubs ou o laboratório local `/lab`, não exercitando o DOM real da `olx.com.br` nem o roundtrip `setAuthorizedSellerPhone` -> reinício de `WhatsAppChannel` -> `SetupWizard.jsx`.

### 1.2. Diagnóstico CLI (`npm run doctor`)

- **Classificação:** Resultado Medido
- **Comando:** `npm run doctor` (`node src/cli.js doctor`)
- **Saída observada (exit code 0):**
  - `Node: v22.22.0`
  - `Diretório local: C:\Users\Projeto3\Desktop\MIND\desapega\data`
  - `SQLite embutido: OK`
  - `Playwright: instalado`
  - `OLX/Facebook: aguardando homologação. Nenhuma publicação ao vivo habilitada.`

---

## 2. Testes Diferenciadores e Reprodução dos Bugs Atuais (Medido)

### 2.1. Reprodução do Bug WhatsApp (`it.trim is not a function`)

- **Classificação:** Resultado Medido
- **Hipótese testada:** `Store.setSetting` grava strings sem `JSON.stringify`, enquanto `Store.getSetting` usa `JSON.parse`. Um telefone numérico como `'5511999999999'` retorna como `number`, quebrando `.trim()` no estado `waSellerPhone` (minificado como `it` em `frontend/dist/assets/index-CFejwihm.js`).
- **Teste isolado executado (diretório temporário, sem tocar `data/`):**
  ```js
  const s = new Store(tmp);
  const wa1 = new WhatsAppChannel({ store: s, dataDir: tmp });
  wa1.setAuthorizedSellerPhone('5511999999999');
  const wa2 = new WhatsAppChannel({ store: s, dataDir: tmp });
  const st = wa2.getStatus();
  console.log('typeof authorizedSellerPhone:', typeof st.authorizedSellerPhone, 'value:', st.authorizedSellerPhone);
  st.authorizedSellerPhone.trim();
  ```
- **Saída observada:**
  - `typeof authorizedSellerPhone: number value: 5511999999999`
  - `reproduced error: TypeError st.authorizedSellerPhone.trim is not a function`
- **Verificação no bundle minificado (`frontend/dist/assets/index-CFejwihm.js`):**
  - `handleWaConnect`: `async function Il(g){...const K=it.trim(),rt=dt?yt.trim():K...}`
  - `handleWaTest`: `await tt.whatsappTest({phoneNumber:it.trim()||yt.trim(),text:se})`
  - Confirma que `it` é exatamente o estado `waSellerPhone` de `frontend/src/components/SetupWizard.jsx`.

### 2.2. Reprodução do Bug OLX (`connected: true` sem login e depois `session_expired`)

- **Classificação:** Resultado Medido
- **Hipótese testada:** Na página inicial pública da OLX (`https://www.olx.com.br/`), o seletor `a[href*="/conta"]` incluído em `PLATFORM_SELECTORS.olx.authIndicator` já existe no DOM mesmo sem login, fazendo `#waitUntilAuthenticated` retornar `true` imediatamente; já em `https://www.olx.com.br/anuncios` (`sellingUrl`), esse seletor não aparece quando deslogado, fazendo `checkSession` retornar `session_expired`.
- **Teste executado com Chrome real via Playwright (perfil temporário limpo, `headless: false`):**
  - Navegação 1: `https://www.olx.com.br/` (`OLX - O Maior Site de Compra e Venda do Brasil`)
    - `[data-testid="user-menu"]`: `count: 0`
    - `a[href*="meus-anuncios"]`: `count: 0`
    - `a[href*="/conta"]`: **`count: 3`** (`firstHref: https://conta.olx.com.br/anuncios`)
    - `[data-ds-component="DS-Avatar"]`: `count: 0`
  - Navegação 2: `https://www.olx.com.br/anuncios`
    - `[data-testid="user-menu"]`: `count: 0`
    - `a[href*="meus-anuncios"]`: `count: 0`
    - `a[href*="/conta"]`: **`count: 0`**
    - `[data-ds-component="DS-Avatar"]`: `count: 0`
- **Conclusão diferenciadora:** Confirmado empiricamente que `a[href*="/conta"]` gera falso positivo imediato na homepage deslogada e falso negativo/expiração na rota `sellingUrl` quando deslogado.

### 2.3. Diagnóstico de DNS Local (Facebook `ENOTFOUND`)

- **Classificação:** Resultado Medido
- **Comandos executados:**
  1. `Get-DnsClientServerAddress -AddressFamily IPv4`:
     - Interface `Ethernet`: `ServerAddresses = {127.0.0.1}`
  2. Verificação de `hosts` (`%SystemRoot%\System32\drivers\etc\hosts`):
     - Nenhuma entrada contendo `facebook`, `olx` ou `whatsapp`.
  3. Resolução via `node:dns/promises` (`dns.lookup` e `dns.getServers()`):
     - `servers: [ '127.0.0.1' ]`
     - `www.olx.com.br` -> `{ address: '172.64.145.36', family: 4 }`
     - `web.whatsapp.com` -> `{ address: '157.240.226.60', family: 4 }`
     - `www.facebook.com` -> **`ERR: ENOTFOUND getaddrinfo ENOTFOUND www.facebook.com`**
- **Conclusão diferenciadora:** O impedimento é externo ao Desapega (o resolver DNS local em `127.0.0.1` bloqueia/não resolve `www.facebook.com`).

### 2.4. Análise do Log Operacional (`%LOCALAPPDATA%\Desapega\sidecar-boot.log`)

- **Classificação:** Resultado Medido (com redação de dados sensíveis)
- **Registros observados (últimas 120 linhas):**
  - Boot do sidecar Tauri + `node.exe` + `server.mjs` em `http://127.0.0.1:4177` com `DESAPEGA_DATA_DIR=%LOCALAPPDATA%\Desapega`.
  - Ocorrências históricas registradas:
    - `[desapega] Helper de segurança DPAPI obrigatório para salvar sessão criptografada.`
    - `[desapega] Cannot read properties of null (reading 'storageStatePath')`
    - `[desapega] page.goto: net::ERR_NAME_NOT_RESOLVED at https://www.facebook.com/marketplace/`
    - `[desapega] Rota não encontrada`

---

## 3. PoC Isolada de WhatsApp & Self-Chat (`02_WHATSAPP_SELF_CHAT.md`)

- **Classificação:** Resultado Medido
- **Local:** `%TEMP%\desapega-lab-2026-11-23\whatsapp-lab\lab.mjs`
- **Runtime:** Node.js `v22.22.0` (`win32`), mocks sintéticos importando `src/channels/whatsapp.js` em modo somente leitura (nenhuma conta real conectada, nenhuma mensagem externa enviada).

### 3.1. Self-chat `fromMe` + `@lid` + anti-loop (`sentMessageIds`)
- `caseA_lidWithAltAccepted`: `true` (`USER_MSG_1` com `remoteJidAlt` aceita).
- `caseB_lidWithoutAltDropped`: `true` (**bug confirmado**: `USER_MSG_2_NO_ALT` com `@lid` sem `remoteJidAlt` e sem `lidMapping` foi **descartada silenciosamente** porque `sock.user.lid` não é extraído/comparado).
- `caseC_lidViaMappingAccepted`: `true` (`USER_MSG_3_LIDMAP` resolvida via `lidMapping.getPNForLID`).
- `caseD_thirdPartyFromMeIgnored`: `true` (`OTHER_CHAT_MSG` ignorada).
- `caseE_sentMessageIdBlocked`: `true` (`BOT_SENT_1` bloqueada pelo `sentMessageIds`).

### 3.2. Multi-foto + debounce de mensagens consecutivas (`debounceMs: 80`)
- `batchedCount`: `1` (3 imagens + 1 texto subsequente agrupados em um único payload).
- `mergedText`: `"Bike aro 29\nR$ 1.200 em SP"`
- `mergedMediaCount`: `3` (`mock-1.jpg`, `mock-2.jpg`, `mock-3.jpg`)

### 3.3. Máquina de estados de reconexão (`401`, `408`, `428`, `515`, `440`, `500`)
- `401` (`loggedOut`): `shouldReconnect: false`, `isLoggedOut: true`, `shouldBackupCreds: true`; simulação confirmou `status: "logged_out"`, `authCleared: true`, `backupCreated: true`.
- `408` (`timedOut`): `shouldReconnect: true`.
- `428` (`connectionClosed`): `shouldReconnect: true`.
- `515` (`restartRequired`): `shouldReconnect: true`.
- `440` (`connectionReplaced`): `shouldReconnect: false`.
- `500` (`badSession`): `shouldReconnect: false`, `shouldBackupCreds: true`.

### 3.4. Validação de entrada de pairing code e memória do processo
- Chamada ingênua `.trim()` falhou em `number` (`TypeError: item.val.trim is not a function`), `object` (`TypeError: item.val.trim is not a function`), `undefined` e `null`.
- `normalizePhone` e `phoneToJid` converteram `5511999998888` (number) e `"(11) 99999-8888"` para `"5511999998888"` / `"5511999998888@s.whatsapp.net"` sem exceções.
- `WhatsAppChannel.connect({ mode: 'pairing', phoneNumber: 11999998888 })` retornou `status: "pairing_ready"`, `pairingCode: "ABCD-1234"`.
- **Memória medida (`process.memoryUsage()`):** `rss` = `116,887,552` bytes (~111.5 MiB), `heapTotal` = `64,438,272` bytes (~61.5 MiB), `heapUsed` = `37,410,672` bytes (~35.7 MiB), `external` = `7,032,269` bytes (~6.7 MiB), `arrayBuffers` = `3,184,313` bytes (~3.0 MiB).

---

## 4. PoC Isolada de Navegador, Sessão e Memória (`03_NAVEGADORES_E_SESSOES.md`)

- **Classificação:** Resultado Medido
- **Ambiente:** Windows 11/Server (`win32 10.0.26100`), Node `v22.22.0`, Playwright `1.65.1`, binário `chromium-1254/chrome-win64/chrome.exe`, servidor HTTP temporário local (`127.0.0.1:52060`).
- **Observação de binário:** `playwright@1.65.1` espera `chromium_headless_shell-1255`, mas o cache local possui `chromium-1254` / `chromium_headless_shell-1254`.

### 4.1. Experimento 1: Perfil Persistente + Auth + Fechamento Manual
| Verificação | Resultado Observado |
| :--- | :--- |
| Redirecionamento para `/login` quando não autenticado | `true` |
| Autenticação concluída e redirecionada para `/publish` | `true` |
| Persistência de sessão após `context.close()` e reabertura do mesmo `profileDir` | `true` (cookie `Max-Age=86400` preservado; sem `Max-Age`, cookie de sessão é descartado ao fechar o contexto) |
| Detecção de fechamento manual via `context.on('close')` | `true` |
| Liberação automática do `SessionLock` no evento `close` | `true` |

### 4.2. Medição Real de Memória no Windows (`WorkingSet64` e `PrivateMemorySize64`)
*Nota: O sistema já possuía 54 processos Chromium/Edge de baseline do SO/usuário antes do teste.*

| Estado | Node RSS (MB) | Processos Chromium Totais | Delta Processos | WorkingSet Total (MB) | Delta WorkingSet (MB) | PrivateMemory Total (MB) | Delta PrivateMemory (MB) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (sem sessão)** | 90.00 | 54 | 0 | 8287.01 | 0.00 | 5625.08 | 0.00 |
| **1 Contexto + 1 Aba** | 95.66 | 63 | **+9** | 8695.62 | **+408.61** | 5782.25 | **+157.17** |
| **1 Contexto + 3 Abas** | 96.05 | 65 | **+11** | 8814.87 | **+527.86** | 5822.77 | **+197.69** |
| **Após `context.close()`** | 96.40 | 54 | **0 (limpo)** | 8290.09 | +3.08 | 5627.36 | +2.28 |

---

## 5. PoC de Automação Híbrida e Teach Studio (`04_AUTOMACAO_HIBRIDA.md` e `05_TEACH_STUDIO.md`)

- **Classificação:** Resultado Medido
- **Local:** `%TEMP%\desapega-lab-2026-11-23\browser-lab\run_lab.mjs`

### 5.1. Experimento 2: Recuperação sob DOM Mutado (`/publish` v1 -> `/publish?v=2`)
Cenário mutado: todos os `id` e `name` alterados (`#ad-title-v1` -> `#field_991_a`, `#ad-price-v1` -> `#field_992_b`, etc.), modal obstrutivo (`role="dialog"`, `aria-modal="true"`) bloqueando a tela, e botão `#btn-publish-v1` substituído por `<div class="cta-primary-new" data-action="submit-ad">` sem `role="button"`, sem `aria-label` e texto `"Enviar Agora"`.

- **Desobstrução de Modal:** `modalDetected: true`, `modalDismissed: true` (botão `aria-label="Fechar"` clicado automaticamente).
- **Estratégia A (Recuperação Semântica ARIA / Label / Placeholder):**
  - `#ad-title-v1` -> `Strategy_A_Semantic_Label` (`"Título do anúncio"`) — `ok: true`
  - `#ad-price-v1` -> `Strategy_A_Semantic_Placeholder` (`"Ex: 150,00"`) — `ok: true`
  - `#ad-cond-v1` -> `Strategy_A_Semantic_Label` (`"Condição"`) — `ok: true`
  - `#ad-desc-v1` -> `Strategy_A_Semantic_Label` (`"Descrição"`) — `ok: true`
- **Estratégia B (Recuperação Visual / Layout / Coordenadas):**
  - `#btn-publish-v1` falhou na Estratégia A (`<div>` sem semântica e texto alterado).
  - Estratégia B capturou screenshot (`17306 bytes`) + análise de *bounding box* e estilo (`cursor: pointer`, `data-action`, posição inferior-direita), identificou `"Enviar Agora"` em **`(x: 431, y: 439)`** e executou `page.mouse.click(431, 439)` — `ok: true`.
- **Evidência final no servidor:** `PUBLISHED_V2:1:Notebook Lenovo i7:3200`.

### 5.2. Experimento 3: Gravação e Replay Parametrizado (Teach Studio)
Demonstração humana gravada em `/publish` (v1) com Produto 1 (`iPhone 13 128GB`, `2800`, `Usado`, `Seminovo na caixa`), compilada para IR parametrizada (`{{title}}`, `{{price}}`, `{{condition}}`, `{{description}}`) e reexecutada com 2 produtos inéditos:
- **Eventos brutos capturados:** `18` (evidenciando necessidade de *coalescing* para eventos repetidos de `change` no mesmo input).
- **Saídas verificadas no servidor:**
  1. `PUBLISHED:3:Bicicleta Caloi Aro 29:1250`
  2. `PUBLISHED:4:Monitor Dell 27:980`
- **Total de anúncios publicados no servidor na bateria:** `4` (1 de DOM mutado v2 + 1 da demonstração original + 2 do replay parametrizado).

---

## 6. Levantamento de Hardware e IA Local (`09_IA_E_DESEMPENHO.md`)

- **Classificação:** Resultado Medido (este PC) + Estimativas / Documentação (hardware de terceiros e nuvem)
- **Medição real neste host (23/11/2026):**
  - **SO:** Microsoft Windows Server 2025 Standard (`10.0.26100`)
  - **CPU:** Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz (`14` núcleos físicos / `28` threads)
  - **RAM:** `63,86 GB` totais (~`36,32 GB` livres no momento da coleta)
  - **GPU:** Microsoft Remote Display Adapter / Adaptador de Vídeo Básico da Microsoft (**sem GPU dedicada CUDA/Vulkan** — inferência local 100% em CPU + RAM)
  - **Ollama:** Instalado (`v0.31.1` em `C:\Users\Projeto3\AppData\Local\Programs\Ollama`), `0` modelos baixados (`%USERPROFILE%\.ollama\models\manifests` inexistente).
  - **Falha observada no tray app:** Ao rodar `ollama list`, o binário tentou iniciar a UI desktop (`app_windows.go: starting ui server`) e falhou com `Failed to start: Unable to init instance: Unspecified error` / `timed out waiting for server to start` em sessão RDP/Server.

---

## 7. Separação Explícita: Medido vs. Alegações de Docs/Repos vs. Hipóteses Técnicas

| Categoria | Itens Cobertos |
| :--- | :--- |
| **Medido neste host (com comando/log)** | Suíte `45/45` (`31.0s`); `npm run doctor` OK; reprodução de `it.trim is not a function` (`number 5511999999999`); `a[href*="/conta"]` `count: 3` na OLX deslogada; `www.facebook.com` `ENOTFOUND` no DNS `127.0.0.1`; `sidecar-boot.log`; PoC WhatsApp (`caseB_lidWithoutAltDropped: true`, debounce 3 fotos, máquina `401/408/428/515/440/500`, RAM `111.5 MiB` RSS); PoC Browser (`+157.17 MB` Private / `+408.61 MB` WorkingSet para 1 contexto + 1 aba, `0` processos após `close()`); PoC DOM Mutado (modal fechado, Estratégia A + B `(431, 439)`, `PUBLISHED_V2:1`); PoC Teach (`18` eventos brutos, `PUBLISHED:3` e `PUBLISHED:4`); Hardware Xeon E5-2680 v4 / 63.86 GB RAM / Ollama `v0.31.1` com 0 modelos e erro de UI server em RDP. |
| **Alegado / Documentado em fontes externas (não executado localmente)** | `WhiskeySockets/Baileys` issues `#2263`, `#1768`, `#2414` (`@lid`, `428`, `515`); restrição `--remote-debugging-port` no Chrome 136+; API oficial OLX Brasil PRO (`apps.olx.com.br/autoupload` e `/autoservice/v1/chat`); arquitetura de crosslisters MV3 (Vendoo/Crosslist/Flyp); preços e TTFT de nuvem (`gpt-4o-mini`, `gemini-2.5-flash`, `claude-3-5-haiku`, `Groq`); comportamento de `marketplace-lister-mcp` e `Scratchycarl/Facebook-Marketplace-AI-Auto-Reply`; contagens de `skills.sh` e alerta de clones de `superpowers`. |
| **Hipóteses Técnicas / Estimativas** | Velocidade de decode CPU-only em PCs de usuário final (`8–25 tok/s` em 3B–4B, `4–12 tok/s` em 7B–8B); custo estimado `< US$ 0,001` por anúncio completo em nuvem; redução de tamanho do instalador NSIS após poda de `node_modules` e uso de `embedBootstrapper`; eficácia do `WhatsAppProvider` contract e IR v2 quando integrados ao código de produção. |
