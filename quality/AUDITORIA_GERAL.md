# Auditoria Estrutural Geral — Desapega Hybrid 2.0

**Auditor:** `critic-qa` (Auditoria Adversarial Independente)  
**Data:** 23/11/2026  
**Escopo inspecionado:** `src/` (28 arquivos JS + `src/ui/`), `frontend/src/` (13 arquivos JSX/JS/CSS), `src-tauri/src/` (`lib.rs`, `main.rs`, `tauri.conf.json`).  
**Regra:** Somente leitura sobre código de produção; todos os achados abaixo são comprovados com `arquivo:linha` exatos e reproduzidos via análise estática e testes Playwright reais sobre `frontend/dist`.

---

## 1. Resumo Executivo

A arquitetura base do Desapega Hybrid 2.0 tem **0 dependências circulares** (tanto em `src/` quanto em `frontend/src/`), boa separação de módulos (`store`, `worker`, `policy`, `platforms`, `automation`, `channels`, `ai`, `sales`), e camadas de resiliência/segurança sólidas nos testes unitários.

Contudo, a auditoria adversarial revelou uma **desconexão severa e sistemática de contratos entre o backend (`src/server.js`, `src/store.js`, `src/ai/router.js`, `src/platforms/adapters.js`) e o frontend React (`frontend/src/`)**, além de **fluxos de escrita incompletos/stubs disfarçados de operacionais** que passam despercebidos em testes unitários isolados, mas quebram diretamente a experiência real do usuário na interface.

| Dimensão | Resultado | Detalhes principais |
| --- | --- | --- |
| Dependências circulares | **OK (0 ciclos)** | Verificado em `src/` e `frontend/src/`. |
| Contratos API / DTO (`frontend` ↔ `server` ↔ `store`) | **CRÍTICO (P1)** | 9 quebras reais de contrato (camelCase vs snake_case, rota `/api/ai/eval` inexistente, `workerPaused` vs `worker.paused`, `capabilities` objeto vs array, `aiStatus` `mode`/`activeMode`/`cloudOptIn`, `addProduct` descartando 7 campos). |
| Stubs / Ações parciais disfarçadas | **CRÍTICO (P1)** | `POST /api/teach/skills/:id/test` retorna `{ ok: true, dryRun: true }` sem testar skills não-lab; `POST /api/conversations/:id/reply` grava `queued` sem enfileirar job `reply-buyer`; `POST /api/listings/:id/pause` só atualiza SQLite; `finish-login` instancia novo adapter isolado; `workerHandlers` passa `storageState` onde `MarketplaceAdapter` exige `page`. |
| Estados técnicos expostos ao usuário | **IMPORTANTE (P2)** | `StatusBadge.jsx` não mapeia `session_expired`, `not_connected`, `awaiting_verification`, `pairing_ready`, `assisted_required`, `logged_out`, `reconnecting`, `queued`, `running`, `needs_attention`, `needs_teaching`. |
| Tratamento de erros / Promises não tratadas | **IMPORTANTE (P2)** | Handlers `async` inline sem `try/catch` em `SettingsView.jsx` e `AdvancedToolsView.jsx`; `.catch(() => null)` em `api.js:130-132` mascara HTTP 404. |
| Integração Tauri Desktop (`src-tauri/src/lib.rs`) | **IMPORTANTE (P2)** | Evento `tray-toggle-pause` emitido na bandeja (`lib.rs:291`) não possui nenhum listener no frontend React. |
| Código morto / Legado | **MELHORIA (P3)** | `workAll` importado e não usado em `src/server.js:9`; ternário morto `c.detail ? undefined : undefined` em `SetupWizard.jsx:624`; UI legada `src/ui/index.html`, `main.js`, `main.css` mantida como fallback. |

---

## 2. Achados Estruturais Detalhados (com Prova `arquivo:linha`)

### 2.1 Quebras de Contrato Backend ↔ Frontend (`camelCase` vs `snake_case` e Rotas)

O `Store` (`src/store.js:232-450`) infla todas as entidades em **camelCase** (`productId`, `externalUrl`, `updatedAt`, `createdAt`, `accountLabel`, `buyerName`, `buyerHandle`, `lastMessageAt`, `isOffer`, `offerAmount`, `requestedVia`, `filePath`, `kind`). Diversas views React consomem **snake_case** ou nomes de campos inexistentes:

1. **Rota inexistente para EvalEngine (`P1`)**
   - `frontend/src/api.js:131`: chama `POST /api/ai/eval` e silencia erro com `.catch(() => null)`.
   - `src/server.js:715`: expõe `POST /api/ai/benchmark` (não existe `/api/ai/eval`).
   - `frontend/src/views/AdvancedToolsView.jsx:162-163`: clicar em **"Executar benchmark (EvalEngine)"** gera HTTP 404 no backend (`[desapega] Rota não encontrada`) e exibe `{"status": "indisponivel", "detail": "Endpoint /api/ai/eval indisponível."}`.

2. **Tabela de Anúncios com colunas em branco (`P1`)**
   - `src/store.js:283-296`: `inflateListing` retorna `{ id, productId, platform, status, data, externalUrl, createdAt, updatedAt }`.
   - `frontend/src/views/ListingsView.jsx:64,67,71,75,81`: lê `l.product_id`, `l.url`, `l.last_error`, `l.updated_at`.
   - **Impacto real (provado no Playwright):** coluna **Produto** fica vazia, links publicados nunca aparecem, erros nunca aparecem e coluna **Atualizado** exibe sempre `—`.

3. **Conversas, Ofertas e Bolhas de Chat quebradas (`P1`)**
   - `src/store.js:314-368`: `inflateConversation` retorna `buyerName`, `buyerHandle`, `lastMessageAt`, `updatedAt`; `inflateMessage` retorna `isOffer`, `offerAmount`, `createdAt` e usa `direction: 'inbound' | 'outbound'` (`src/server.js:667`); `inflateApproval` retorna `requestedVia`, `createdAt`.
   - `frontend/src/views/ConversationsView.jsx:73,102,106,119,121,123,127`: lê `ap.requested_via`, `ap.created_at`, `c.buyer_name`, `c.buyer_handle`, `c.last_message_at`, `c.updated_at`, `m.direction === 'out'`, `m.is_offer`, `m.offer_amount`, `m.created_at`.
   - **Impacto real:** todos os compradores aparecem como `"Comprador"`, datas como `—`, alertas `"Proposta detectada: R$ ..."` nunca renderizam e mensagens enviadas pelo vendedor renderizam como bolha de comprador (`.bubble.in`).

4. **Restauração de Backup quebrada (`P1`)**
   - `src/store.js:386-397`: `inflateBackup` retorna `{ id, filePath, sha256, sizeBytes, includesSessions, createdAt }`.
   - `frontend/src/views/SettingsView.jsx:189,191,192,194`: lê `b.file_path` e `b.created_at`.
   - **Impacto real (provado no Playwright):** a lista renderiza literalmente `undefined` como nome do arquivo, `—` como data, e clicar em **Restaurar** chama `api.restoreBackup(undefined)`.

5. **Botão "Pausar automação" nunca muda de estado (`P1`)**
   - `src/server.js:340`: `/api/overview` retorna `worker: worker.getStatus()` (contendo `worker.paused`).
   - `frontend/src/views/OverviewView.jsx:13,82,120`: lê `data?.workerPaused` (sempre `undefined` → `false`), `ap.created_at` (`—`), e `j.type` (em vez de `j.kind`, deixando o nome do job vazio na fila recente).

6. **Perda silenciosa de dados ao cadastrar celular (`P1`)**
   - `frontend/src/views/ProductsView.jsx:7-21,52-56,189`: coleta `brand`, `model`, `storage`, `ram`, `batteryHealth`, `minPrice`, `city`, `neighborhood` e tenta exibir `p.storage` e `p.batteryHealth`.
   - `src/policy.js:13-36` e `src/store.js:663-674`: `validateProduct` descarta silenciosamente todos esses 8 campos (e como o form não envia `location`, até a localização fica vazia `""`). O `minPrice` (preço mínimo aceito) é completamente perdido.

7. **Configuração de IA e `ModelRegistry` desconectados (`P1`)**
   - `src/ai/router.js:230-282`: `AiRouter.configure()` ignora `cloudOptIn`; `PROVIDERS` (`router.js:8`) não inclui `'cloud'`; `AiRouter.getStatus()` retorna `preferredMode` e `activeProvider` (não `mode`, `activeMode` nem `cloudOptIn`); `AiRouter` não implementa `listModels()`.
   - `frontend/src/views/SettingsView.jsx:23-24,45,128,136,148`: lê `res.mode`, `res.cloudOptIn`, `aiInfo.activeMode`, envia `mode: 'cloud'`. Ao recarregar a página, o seletor sempre volta para `auto` e o checkbox de opt-in volta desmarcado.
   - `src/server.js:412-421`: sem `aiRouter.listModels()`, `/api/ai/models` retorna apenas `{ models: DEFAULT_MODEL_CATALOG }` sem `hardwareProfile`, sem `activeModelId` e sem `eligible`. Em `AdvancedToolsView.jsx:175,197`, todos os modelos aparecem como **"Restrito"** mesmo em PC de 64 GB RAM.

8. **Tabela de Capacidades por Plataforma nunca renderiza (`P2`)**
   - `src/server.js:422-433`: `/api/capabilities` retorna `{ engine, platforms: { olx, facebook, lab }, persisted }`.
   - `frontend/src/views/AdvancedToolsView.jsx:217,233`: testa `Array.isArray(capabilities?.items || capabilities)` — sempre `false`, ocultando completamente a seção.

9. **Label de contas, Skills, Auditoria e Regras Comerciais (`P2`)**
   - `SetupWizard.jsx:715` e `SettingsView.jsx:107`: leem `acc?.account_label` em vez de `acc?.accountLabel`.
   - `AdvancedToolsView.jsx:131`: lê `sk.created_at` em vez de `sk.createdAt`.
   - `ActivityView.jsx:27,29`: lê `row.created_at` (o `store.listAudit()` em `src/store.js:609` retorna `createdAt`) e `row.entity_type` / `row.entity_id` (que não existem na tabela `audit`).
   - `src/server.js:518` grava regras do wizard em `commercial_rules_json`, mas `getEffectivePolicy()` em `src/policy.js:81` lê `sales.rules`.

---

### 2.2 Stubs, Fluxos Incompletos e Contratos Internos Quebrados no Backend

1. **Botão "Terminei o login" não sinaliza a sessão aberta (`P1`)**
   - `src/server.js:138-141`: `getAdapter(platformId)` instancia um **novo** `MarketplaceAdapter` a cada requisição HTTP.
   - `src/server.js:557-566`: `POST /api/accounts/finish-login/:platform` verifica `typeof adapter.finishLogin === 'function'` (inexistente; o método real em `adapters.js:259` chama-se `signalFinishLogin`) e cai no fallback `adapter.connectAccount({ finishLoginSignal: true })` em uma segunda instância, colidindo com o `SessionLock`/`.desapega.lock` da primeira requisição em vez de resolver a promessa da janela aberta.

2. **`workerHandlers` em `src/server.js` incompatíveis com `MarketplaceAdapter` (`P1`)**
   - `src/server.js:144-207`:
     - `syncInbox` (`:161-163`) chama `adapter.readInbox({ storageState })` e itera `for (const msg of threads || [])`, mas `MarketplaceAdapter.readInbox` (`adapters.js:900-939`) exige `{ page }` (lança erro sem `page`) e retorna objeto `{ platform, threads }`, não array.
     - `replyBuyer` (`:192-196`) passa `{ conversationExternalId, body, storageState }`, mas `MarketplaceAdapter.sendMessage` (`adapters.js:945`) espera `{ page, threadId, text }`.
     - `updateListing` (`:201-205`) passa `{ listingId, availability, storageState }`, mas `updateAvailability` (`adapters.js:837`) exige `page`.

3. **Resposta manual do vendedor não é enviada ao marketplace (`P1`)**
   - `src/server.js:657-673`: `POST /api/conversations/:id/reply` insere a mensagem em SQLite com `status: 'queued'`, mas **não enfileira nenhum job `reply-buyer`** no `Store`/`WorkerQueue` (ao contrário de `syncInbox` em `server.js:177`). A mensagem fica eternamente `queued`.

4. **`POST /api/teach/skills/:id/test` é stub para OLX/Facebook (`P1`)**
   - `src/server.js:758-771`: para qualquer skill cuja plataforma não seja `'lab'`, retorna incondicionalmente `{ ok: true, dryRun: true, skillId, stepsCount }` sem executar replay, validação de seletores ou verificação de DOM. Em `AdvancedToolsView.jsx:137`, o botão **Testar** exibe `"Dry-run concluído."` como se tivesse validado o procedimento.

5. **`POST /api/listings/:id/pause` não propaga para a plataforma (`P2`)**
   - `src/server.js:689-693`: altera apenas o status local no SQLite (`store.updateListingStatus`), sem enfileirar `update-listing`.

6. **Impossível limpar `authorizedSellerPhone` via `/api/whatsapp/connect` (`P2`)**
   - `src/server.js:619-620`: `if (sellerPhone) whatsapp.setAuthorizedSellerPhone(sellerPhone)` ignora string vazia `""`, impedindo o usuário de limpar o número salvo pela UI.

---

### 2.3 Estados Técnicos Expostos, Erros Silenciosos e Integração Desktop

1. **Estados técnicos sem tradução em `StatusBadge.jsx` (`P2`)**
   - `frontend/src/components/StatusBadge.jsx:3-44`: faltam mapeamentos para `session_expired`, `not_connected`, `awaiting_verification`, `pairing_ready`, `assisted_required`, `logged_out`, `reconnecting`, `queued`, `running`, `needs_attention`, `needs_teaching`, `not_implemented`, `reviewed`. Quando retornados pelo backend, o componente renderiza a string técnica crua (`StatusBadge.jsx:48`).
   - `SetupWizard.jsx:525`: pill da Etapa E verifica `qr_ready` e `connecting`, mas esquece `pairing_ready`.
   - `SetupWizard.jsx:40-81`: `translateError` não traduz `session_expired`, `not_connected`, `logged_out`, `ECONNREFUSED`, `ERR_INTERNET_DISCONNECTED`.
   - `SetupWizard.jsx:610,858,862`: exibe termos técnicos/inglês sem tradução para iniciantes (`win32 (x64)`, `Bot Token`, `Chat ID autorizado`, `DPAPI`).

2. **Promises sem `try/catch` na UI (`P2`)**
   - `frontend/src/views/SettingsView.jsx:111,115`: cliques em `Conectar` e `Desconectar` executam `await api.connectAccount/disconnectAccount` sem `try/catch`, gerando `unhandledrejection` silencioso em falhas de rede/API.
   - `frontend/src/views/AdvancedToolsView.jsx:134,137,140`: botões `Aprovar`, `Testar` e `Rollback` de skills também não têm `try/catch`.

3. **Menu da Bandeja do Windows ("Pausar / Retomar automação") desconectado (`P2`)**
   - `src-tauri/src/lib.rs:290-292`: emite o evento Tauri `"tray-toggle-pause"`, mas nenhum arquivo em `frontend/src/` registra `listen('tray-toggle-pause', ...)`. O item do menu da bandeja não produz nenhum efeito.

4. **Código morto / limpeza (`P3`)**
   - `src/server.js:9`: `workAll` importado mas nunca referenciado.
   - `frontend/src/components/SetupWizard.jsx:624`: `label={c.detail ? undefined : undefined}` (expressão morta).
   - `src/ui/index.html`, `src/ui/main.js`, `src/ui/main.css`: UI legada não mais utilizada quando `frontend/dist` existe (apenas `/lab` e `/lab.js` seguem ativos).
