# Auditoria Técnica Profunda & Revisão de Qualidade de Testes — Desapega Hybrid

**Data da Auditoria:** 2026-11-25  
**Escopo:** Revisão estática integral (read-only) do backend (`src/server.js`, `src/store.js`, `src/worker.js`, `src/runtime/*`, `src/security.js`, `src/uploads.js`, `src/backup.js`, `src/backup-settings.js`), canais (`src/channels/*`), IA (`src/ai/*`), automação (`src/automation/*`, `src/browser/*`), contratos de frontend (`frontend/src/*`), build de sidecar (`scripts/build-sidecar.mjs`) e suíte de testes (`tests/*.test.js`), mais execução observada de `npm test`.

---

## 1. Resumo de Execução Observada (`npm test`)

Comando executado em `c:\Users\mirk\Desktop\Desapega hibrido`:
```powershell
npm test  # executa: node --test tests/*.test.js
```
Resultado real observado:
- **Total reportado:** `410` testes (`1..401` blocos de topo com subtestes)
- **Passaram:** `399`
- **Falharam:** `1` (`not ok 82 - real managed Windows browser file dialog: FlaUI hybrid with verified Win32 fallback` em `tests/native-dialog-live.test.js:12`, devido a `DESAPEGA_FLAUI_TEST_ROOT` ausente e falta do .NET SDK no host)
- **Ignorados (`# SKIP`):** `10` (8 em suítes `phase1-*` e 2 em `phase2-edit-browser.test.js`, porque `npm test` não injeta `DESAPEGA_CHROMIUM_PATH` como faz `scripts/test-phase1.mjs`)
- **Duração:** `52691.0239 ms`

---

## 2. Tabela Priorizada de Defeitos Reais (`P0`–`P3`)

*(Apenas defeitos comprovados diretamente na leitura de código/execução; nenhum defeito foi fabricado.)*

| Severidade | Arquivo:Linha | Descrição & Impacto | Correção Objetiva Recomendada |
|---|---|---|---|
| **P1** | `src/server.js:1099-1116` vs `src/browser/replay.js:128-139` | **Validação offline de skills externas (`POST /api/teach/skills/:id/test`) incompatível com a IR v2.** `parameterizeSteps` (`src/browser/replay.js:128-139`) gera passos com `{ irVersion: 2, kind: step.kind, selector, semanticLocators: { testId, role, name, label, placeholder, css } }`. Porém `src/server.js:1103` lê `step?.action \|\| step?.type` (sem `step?.kind`) e `src/server.js:1115` testa `Array.isArray(step?.semanticLocators)` (quando `semanticLocators` é objeto). Resultado: testar qualquer skill externa (`olx`/`facebook`) gravada pelo próprio Teach Studio sempre falha com `Passo N: ação inválida ou ausente ("vazia")`. | Aceitar `step?.kind \|\| step?.action \|\| step?.type` em `validActions`, reconhecer `semanticLocators` como objeto não vazio (`typeof step?.semanticLocators === 'object' && Object.values(step.semanticLocators).some(Boolean)`) além de `Array.isArray`, e adicionar teste de integração em `tests/server.test.js`. |
| **P1** | `src/server.js:1065-1070` & `src/backup.js:189-196` | **Caminho arbitrário sem confinamento em `POST /api/backups/restore`.** O handler repassa `b.filePath` diretamente do JSON da requisição para `restoreBackup(b.filePath, ...)` sem validar que o arquivo esteja dentro de `paths.backupsDir` (`getAppPaths(config.dataDir).backupsDir`), sem recusar symlinks/reparse points (`lstatSync().isSymbolicLink()`) e sem checar extensão `.json`. Embora protegido por `isLocalRequest` + cookie HMAC, um cliente local ou erro de payload pode apontar leitura/parsing para qualquer arquivo acessível ao usuário Windows. | Resolver `path.resolve(b.filePath)` e exigir que esteja contido em `path.resolve(paths.backupsDir) + path.sep` (ou aceitar apenas `backupId` / basename seguro dentro de `backupsDir`), verificando `!fs.lstatSync(resolved).isSymbolicLink()` antes de ler. |
| **P1** | `frontend/src/views/OverviewView.jsx:82,120` & `frontend/src/views/ConversationsView.jsx:73` vs `src/store.js:264,374-376` | **Mismatch de contrato `snake_case` vs `camelCase` oculta informações na UI.** O backend (`inflateJob` em `src/store.js:264` e `inflateApproval` em `src/store.js:374-376`) retorna `kind`, `requestedVia` e `createdAt`. Na UI: (1) `OverviewView.jsx:120` renderiza `{j.type} ({j.platform})` -> exibe apenas ` (olx)` com tipo vazio; (2) `OverviewView.jsx:82` chama `formatDateTime(ap.created_at)` -> exibe sempre `—`; (3) `ConversationsView.jsx:73` renderiza `ap.requested_via \|\| 'sistema'` e `ap.created_at` -> sempre mostra `sistema • —` mesmo quando a solicitação veio via WhatsApp/Telegram. | Padronizar na UI: `j.kind ?? j.type`, `ap.createdAt ?? ap.created_at` e `ap.requestedVia ?? ap.requested_via ?? 'sistema'`, cobrindo esses campos com asserção explícita em `tests/persona-ux-e2e.test.js`. |
| **P1** | `frontend/src/views/OverviewView.jsx:17` | **KPI "Anúncios (OLX / FB)" contabiliza rascunhos locais como anúncios ativos.** `const activeListings = listings.filter((l) => l.status === 'published' \|\| l.status === 'draft');` exibe rascunhos não publicados como se fossem anúncios publicados ativos, contrariando `DESAPEGA.md §1` (*"Notificar 'publicado' apenas depois de verificar o resultado, nunca depois de criar uma tarefa ou rascunho"*). | Contabilizar `publishedListings = listings.filter((l) => l.status === 'published')` no KPI principal e exibir rascunhos separadamente em subtítulo ou badge de fila/rascunho. |
| **P2** | `src/store.js:20-23` | **SQLite WAL sem `PRAGMA busy_timeout`.** `baseSchema` define `PRAGMA journal_mode=WAL;` e `PRAGMA foreign_keys=ON;`, mas não define `PRAGMA busy_timeout = 5000;`. Se uma leitura/escrita concorrente (ex.: backup, diagnóstico ou worker paralelo) coincidir com uma transação `BEGIN IMMEDIATE`, o SQLite falha imediatamente com `SQLITE_BUSY` em vez de aguardar. | Adicionar `PRAGMA busy_timeout=5000;` na abertura da conexão em `src/store.js` (antes/junto ao `baseSchema`) e verificar tratamento de contenção em teste. |
| **P2** | `src/server.js:1215-1220` | **Tratamento global de erros expõe `e.message` bruto sem redação e retorna HTTP `400` para falhas internas.** Qualquer exceção inesperada (I/O, SQLite, erro de runtime) cai em `const status = e instanceof HttpError ? e.status : 400`, é logada em `console.error('[desapega]', e.message)` e enviada ao cliente sem passar por `security.redactSecrets(...)`. | Usar `status = e instanceof HttpError ? e.status : 500`, aplicar `security.redactSecrets(String(e?.message || 'Erro interno'))` no log e na resposta HTTP, e manter detalhes internos fora de respostas `500`. |
| **P2** | `src/server.js:649-653` vs `src/server.js:1256` | **`POST /api/jobs/run` não drena a fila `notifications` após processar jobs.** Ao contrário do loop em segundo plano (`src/server.js:1256`, que chama `await notifications.flush(...)`), o acionamento manual `POST /api/jobs/run` executa apenas `worker.processAll(...)`, deixando notificações recém-enfileiradas na tabela `outbox` até o próximo tick do background worker (ou pendentes indefinidamente se `disableBackgroundWorker` estiver ativo). | Chamar `await notifications.flush({ onProgress: () => supervisor.progress() })` após `worker.processAll(...)` dentro da tarefa do `supervisor.run('manual-worker', ...)` em `POST /api/jobs/run`. |
| **P2** | `src/server.js:535` | **`GET /api/setup/rules` realiza `JSON.parse(custom)` sem proteção.** Se a chave `commercial_rules_json` em `settings` contiver string JSON inválida ou corrompida, `JSON.parse` lança exceção e derruba o endpoint com HTTP 400. | Substituir `JSON.parse(custom)` por `safeJsonParse(custom, {})` (já importável de `src/utils.js`). |
| **P2** | `src/ai/router.js:167` & `src/ai/router.js:639-658` | **`callOllamaNative` sem `keep_alive` e `extractJson` sem validação de schema/chaves permitidas.** Em `src/ai/router.js:167`, a requisição `/api/chat` não define `keep_alive` (deixando o padrão do Ollama reter RAM por mais tempo ou oscilar), e `extractJson` (`651-657`) aceita qualquer JSON retornado pelo modelo via `JSON.parse` sem filtrar chaves fora do `schemaHint` nem validar tipos; além disso `AiRouter.chat` não implementa cache LRU nem fallback em cascata para outro modelo menor já instalado no Ollama antes de cair no determinístico. | Definir `keep_alive: '3m'` (configurável), validar e filtrar chaves/tipos em `extractJson` contra `schemaHint`, limitar caracteres do histórico em `_fitContext` e tentar modelo local menor compatível instalado antes do fallback determinístico. |
| **P2** | `tests/native-dialog-live.test.js:12,21-22` & `package.json:12` | **Suíte padrão `npm test` falha no caso FlaUI e silencia 10 testes Chromium sem `DESAPEGA_CHROMIUM_PATH`.** Rodar `npm test` em máquina sem .NET SDK falha obrigatoriamente em `native-dialog-live.test.js:22`, enquanto 10 testes reais de Chromium (incluindo `phase1-router-live`, `phase1-cdp-live`, `phase2-edit-browser`) são silenciosamente ignorados (`# SKIP`) porque só `scripts/test-phase1.mjs` preenche `DESAPEGA_CHROMIUM_PATH`. | Se o objetivo é `npm test` verde sem ocultar regressões de Chromium: resolver automaticamente `playwright.chromium.executablePath()` quando disponível no `npm test` (ou invocar helper) e tratar ausência de `DESAPEGA_FLAUI_TEST_ROOT` separando o teste FlaUI estrito no script `test:native-dialog` / homologação explícita com .NET SDK, em vez de misturar com o unitário. |
| **P3** | `tests/gate-b-whatsapp.test.js:31,88,106,142,169,176,189` & `tests/sales-channels.test.js:88,117,124,399,416,426,438,498,511` | **Uso extensivo de `setTimeout` fixo (`10ms`–`360ms`) para sincronizar testes assíncronos.** Sob alta carga de CPU (como no `npm test` paralelo), timers curtos de `10-20ms` ou `360ms` ficam suscetíveis a flakiness. | Substituir esperas fixas por polling/barreira determinística baseada em eventos/estado (ex.: `waitForCondition` com `Promise` ou hook de evento). |
| **P3** | `src/channels/whatsapp.js` (extração de mídia) | **Comportamento observado em mensagens `viewOnce`:** conforme arquitetura documentada, mensagens `viewOnce` são omitidas na extração de conteúdo (não suportam persistência/reuso seguro), comportamento coerente com privacidade, porém sem feedback explícito ao vendedor caso envie foto efêmera como foto de produto. | Registrar evento redigido/resposta orientando envio de foto normal quando o vendedor tentar cadastrar produto exclusivamente com `viewOnce`. |

---

## 3. Auditoria por Subsistema

### 3.1 Backend HTTP & Segurança (`src/server.js`, `src/runtime/local-http.js`, `src/security.js`, `src/uploads.js`, `src/backup*.js`)
- **Pontos fortes:**
  - `src/runtime/local-http.js`: bind estrito em `127.0.0.1`, validação rígida de `Host` / `Origin` / `Referer`, além de cookie `HttpOnly; SameSite=Strict` assinado via HMAC com segredo efêmero de boot (`desapega_session`), protegendo contra CSRF/acesso de páginas externas.
  - `src/uploads.js`: valida MIME + **assinatura binária (magic bytes)** para JPEG (`FF D8 FF`), PNG (`89 50 4E 47`) e WebP (`RIFF....WEBP`), limita a `5 MB`, e gera nomes UUID v4 aleatórios recusando path traversal em `resolvePhotoPaths`.
  - `src/security.js`: usa `@primno/dpapi` (`CurrentUser`) no Windows com fallback AES-256-GCM e `redactSecrets` para objetos/strings.
  - `src/backup.js` + `src/backup-settings.js`: exporta somente tabelas portáveis (exclui sessões e chaves DPAPI), calcula SHA-256, valida mídias UUID na restauração com rollback atômico se alguma falhar e impede (`assertNoExternalRollback`) que um backup antigo sobrescreva venda confirmada ou operação externa mais recente (`commit-started`/`awaiting_verification`/`published`).
- **Lacunas encontradas:** `POST /api/backups/restore` sem confinamento de diretório (`P1`), `GET /api/setup/rules` com `JSON.parse` sem try/safeJsonParse (`P2`), erro global HTTP retornando `400` e `e.message` não redigido (`P2`), `POST /api/jobs/run` sem `notifications.flush` (`P2`), e bug estrutural na validação offline de IR v2 em `POST /api/teach/skills/:id/test` (`P1`).

### 3.2 SQLite, Concorrência & Worker (`src/store.js`, `src/worker.js`, `src/runtime/supervisor.js`)
- **Pontos fortes:**
  - `src/store.js`: migrações versionadas até v6, transações aninhadas com `SAVEPOINT` (`this.transaction`), DAG em `job_dependencies`, `lease_token` + `lease_expires_at` + fencing (`beginJobCommit`), prioridade com anti-starvation (`schedulerPriority`, `created_at >= 300000` promovido), `emitDomainEvent` gravando no `outbox` na **mesma transação** da mudança de estado, e `claimPendingOutbox` transacional.
  - `src/worker.js`: `WorkerQueue` com concorrência limitada (1–2), exclusão mútua por sessão/plataforma, circuit breaker persistente, `reconcileAwaitingVerification` antes de qualquer retentativa em mutações pós-commit, e `RuntimeSupervisor` detectando stalls sem duplicar execução em voo.
- **Lacunas encontradas:** falta `PRAGMA busy_timeout=5000;` na abertura do banco (`P2`, `src/store.js:20-23`).

### 3.3 Automação, IA, Canais & Sidecar (`src/automation/*`, `src/ai/*`, `src/channels/*`, `scripts/build-sidecar.mjs`)
- **Automação:** arquitetura cooperativa completa (`src/contracts.js`, `CapabilityRegistry`, `SharedObservationStore`, `SharedOperationalMemory` com 8 domínios segregados, `ExperienceLearningEngine`, `UniversalSkillCompiler`, `AdaptiveTaskPlanner`, `adaptive-selector.js`, `form-observer.js`, `cdp-recovery.js`, `recovery-coordinator.js` com `AbortController`). Detecção imediata de `SECURITY_CHALLENGE` (CAPTCHA/2FA/Cloudflare) interrompe a execução sem bypass.
- **IA (`src/ai/router.js`, `src/ai/model-registry.js`):** catálogo com 11 modelos, `InferenceGate` e verificação rigorosa de tag/digest retornado pelo Ollama (`strictIdentity`) e bloqueio de visão para modelos não verificados. Pontos de melhoria (`P2`) em `keep_alive`, validação estrita de chaves/tipos em `extractJson`, truncamento explícito de contexto e cascata multi-modelo local.
- **Canais (`src/channels/whatsapp.js`, `src/channels/telegram.js`):** Baileys com auth cifrada no SQLite, normalização `@lid`, proteção contra loop `fromMe` e `RateLimiter`; Telegram com long-polling, agrupamento de álbum e `allowedChatIds`.
- **Sidecar (`scripts/build-sidecar.mjs`):** bundle via `esbuild` + copia controlada de dependências nativas (`@primno/dpapi`, `@whiskeysockets/baileys`, `playwright`, `agent-browser` `0.44.0`) + geração de manifesto de integridade, validado por smoke test isolado conforme `IMPLEMENTATION_STATUS.md:44`.

---

## 4. Test Quality Review (`tests/*.test.js`)

Seguindo os critérios da skill `test-quality-review` (asserções ausentes/fracas, testes ignorados, over-mocking e casos de borda/flakiness):

### 4.1 Resumo Quantitativo
- **Arquivos analisados:** `120` arquivos em `tests/*.test.js`
- **Ocorrências relevantes encontradas:**
  - **10 testes ignorados condicionalmente (`# SKIP`)** na execução padrão `npm test`
  - **1 teste com falha ativa por pré-requisito de host (`FlaUI` / .NET SDK)** em `npm test`
  - **30 ocorrências de `setTimeout(`** em `tests/*.test.js` (incluindo esperas fixas de sincronização e simulações controladas de timeout/abort em servidores mock)
  - **3 suítes com alto grau de mocks/fakes de página** onde o comportamento real de DOM precisa das suítes `phase1-*-live` / `phase2-*-e2e` para cobertura efetiva

### 4.2 Achados Detalhados (`arquivo:linha`)

#### A. Testes Ignorados Condicionalmente em `npm test` (`{ skip: !executable }`)
- `tests/phase1-router-live.test.js:10,32,46,58` — Todos os 4 testes de roteamento real em Chromium (`renamed field`, `security challenge`, `stale cached IDs`, `OBSERVATION_DRIFT`) são ignorados em `npm test` quando `DESAPEGA_CHROMIUM_PATH` não é exportado. **Correção:** resolver `playwright.chromium.executablePath()` como fallback quando `DESAPEGA_CHROMIUM_PATH` não estiver definido (ou exigir runner único).
- `tests/phase2-edit-browser.test.js:23,32` — Os 2 testes reais em Chromium de edição de preço e bloqueio de cartão duplicado/errado pulam silenciosamente em `npm test`. **Correção:** usar resolução automática do Chromium instalado pelo Playwright.
- `tests/phase1-form-observer.test.js:25` — Teste real de Shadow DOM e verificação de tipo pula em `npm test`.
- `tests/phase1-playwright-live.test.js:14` — Teste live de CDP + `uploadWithChooser` com duas fotos pula em `npm test`.
- `tests/phase1-cdp-live.test.js:12` — Teste live de CDP via WebSocket em Chromium pula em `npm test`.
- `tests/phase1-cancellation-identity.test.js:49` — Teste de cap rígido de 300 inputs em Chromium pula em `npm test`.

#### B. Falha Determinística por Dependência de Ambiente em `npm test`
- `tests/native-dialog-live.test.js:12,21-22` — O bloco `for (const useFlaUi of [false, true])` exige `process.env.DESAPEGA_FLAUI_TEST_ROOT` quando `useFlaUi === true` e falha com `AssertionError: Build the verified FlaUI helper before Windows homologation` caso o ambiente não tenha compilado o helper C# com .NET SDK. **Correção:** separar o caso FlaUI estrito para execução explícita após `npm run flaui:install` ou validar disponibilidade explícita no gate de homologação sem mascarar falha no script `test:native-dialog`.

#### C. Over-Mocking / Fake `page` Objects (cobertura dependente de suítes live separadas)
- `tests/browser.test.js:31,39` — Cria objetos `page` falsos onde todo `locator()` retorna `count: async () => 1`. Isso valida apenas fluxo de chamadas no `HybridAutomationEngine`, mas **não** prova correspondência semântica real de seletores nem ambiguidade DOM (coberta separadamente por `phase1-router-live.test.js` — que estava em `SKIP` no `npm test`).
- `tests/adapters.test.js:17-26` — `inspectCurrentPage` testado com stub de `page` que retorna strings fixas (`'Meus anúncios'`), não verificando heurísticas reais de detecção de login/CAPTCHA em HTML real. **Correção:** complementar com fixture HTML real em Chromium como feito em `phase2-edit-browser.test.js`.
- `tests/automation-new.test.js` — Utiliza 9 objetos mock/fake para `HybridAutomationEngine`, `BrowserCapabilityManager` e `page`; útil para contratos de unidade, mas não substitui a execução real com `DESAPEGA_CHROMIUM_PATH`.

#### D. Sleeps Fixos (`setTimeout`) Suscetíveis a Flakiness
- `tests/gate-b-whatsapp.test.js:31,88,106,142,169,176,189` — Usa 7 esperas fixas (`10ms`, `15ms`, `20ms`, `360ms`) para aguardar debounce de mídia e handlers assíncronos do socket mockado. **Correção:** expor promise/evento de conclusão no mock ou usar `waitUntil` com timeout curto e polling de 5ms.
- `tests/sales-channels.test.js:88,117,124,399,416,426,438,498,511` — Usa 9 `setTimeout` fixos (`15ms`–`80ms`) para aguardar processamento de eventos/timers do WhatsApp. **Correção:** sincronizar via spy/Promise resolvida quando o handler/callback concluir.
- `tests/gate-a-browser.test.js:116,134` — Usa `setTimeout(..., 50)` e `30` para simular fechamento de janela e sinal de login. **Correção:** usar `Promise` controlada manualmente (`let resolveSignal;`) em vez de corrida temporal fixa.
- `tests/native-dialog-live.test.js:38` — `await new Promise(r => setTimeout(r, 1000))` após clicar no botão `#pick` para aguardar janela nativa do Windows. Em máquinas mais lentas `1000ms` pode não bastar antes da inspeção negativa (`other`). **Correção:** o método `native.select` já faz polling ou aguardar explicitamente a janela do PID existir via helper antes da asserção negativa.
- `tests/phase1-observer-cancellation.test.js:12` — `await new Promise(r => setTimeout(r, 20))` antes de `ac.abort()`. **Correção:** abortar somente após a promise do `session.send` ser de fato invocada (hook síncrono dentro de `send`), eliminando dependência de timer de `20ms`.

#### E. Lacunas de Cobertura de Borda nos Testes Existentes
- **Ausência de teste do endpoint `POST /api/teach/skills/:id/test` para plataformas externas (`olx`/`facebook`):** `tests/server.test.js` testa `/api/teach/start`/`stop`/replay em `lab`, mas não envia uma skill real gravada via `parameterizeSteps` para `/api/teach/skills/:id/test`, motivo pelo qual o bug **P1** em `src/server.js:1099-1116` passou despercebido.
- **Ausência de teste de contrato UI ↔ JSON para `OverviewView` e `ConversationsView`:** `tests/persona-ux-e2e.test.js` valida fluxos gerais sem assertar os campos exatos de tipo de job (`kind`), data de criação de aprovação (`createdAt`) e canal de origem (`requestedVia`), deixando passar os mismatches **P1** do frontend.
- **Ausência de teste negativo de traversal em `POST /api/backups/restore`:** os testes em `tests/phase1-backup-media-integrity.test.js` testam `restoreBackup` diretamente com arquivos válidos e corrompidos, mas não testam `POST /api/backups/restore` rejeitando `filePath` fora de `backupsDir`.
