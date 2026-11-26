# Relatório Final Consolidado — Missão de Auditoria Total & QA Real (`Desapega Hybrid`)

**Data de referência:** 25/11/2026  
**Branch / Base:** `main` (base `22f7a9d` + correções locais verificadas)  
**Versão:** núcleo `0.1.0` / pacote Windows `0.2.1`  
**Escopo:** Consolidação independente das Fases 1 a 9 (rastreabilidade, auditoria estática + *test quality review*, auditoria de interface Impeccable, QA Black-Box Rodadas 1 e 2, correções backend/frontend, regressão integral e build final NSIS `0.2.1`).

---

## 1. Inventário de Funcionalidades e Rastreabilidade

O inventário completo comparando [`docs/DESAPEGA.md`](../docs/DESAPEGA.md), [`docs/CONTRATOS_E_ARQUITETURA.md`](../docs/CONTRATOS_E_ARQUITETURA.md), [`docs/ROADMAP_E_HOMOLOGACAO.md`](../docs/ROADMAP_E_HOMOLOGACAO.md) e [`IMPLEMENTATION_STATUS.md`](../IMPLEMENTATION_STATUS.md) contra `src/` e `frontend/src/` está documentado em [`qa-audit/traceability-matrix.md`](traceability-matrix.md) (17 grupos funcionais rastreados):

1. **Núcleo Local-First & Persistência (`src/store.js`, `src/contracts.js`, `src/worker.js`):** SQLite WAL (`PRAGMA busy_timeout=5000`), migrações v1–v6, DAG de jobs, leases com `leaseToken` e fencing (`beginJobCommit`), outbox transacional (`emitDomainEvent`) e reconciliação `awaiting_verification`.
2. **Segurança & Backup (`src/runtime/local-http.js`, `src/security.js`, `src/uploads.js`, `src/backup.js`, `src/backup-settings.js`):** bind exclusivo em `127.0.0.1`, validação de `Host`/`Origin`/cookie `HttpOnly; SameSite=Strict`, DPAPI (`CurrentUser`) com fallback AES-256-GCM, upload validado por *magic bytes*, backup SHA-256 com restauração confinada a `backupsDir` e bloqueio de rollback externo.
3. **Canais & Recepção Natural (`src/channels/whatsapp.js`, `src/channels/telegram.js`, `src/sales/nlp.js`):** Baileys com auth cifrada no SQLite, `@lid`, anti-loop `fromMe`, Telegram long-polling opcional, agrupamento de fotos e extração pt-BR sem invenção.
4. **Inteligência Comercial & Fatos Cross-Platform (`src/sales/negotiation.js`, `src/sales/fact-runtime.js`, `src/policy.js`):** negociação na faixa privada, bloqueio de `minPriceCents` e PII (`COMMERCIAL_PRIVACY_VIOLATION`), anti-prompt-injection, fechamento humano e memória comercial compartilhada OLX ↔ Facebook por `productId`.
5. **Motor Cooperativo & Aprendizado (`src/automation/*`, `src/browser/*`, `src/platforms/*`):** `HybridAutomationEngine`, `CapabilityRegistry`, `SharedObservationStore`, `SharedOperationalMemory` (8 domínios), `ExperienceLearningEngine`, `UniversalSkillCompiler`, `AdaptiveTaskPlanner`, `adaptive-selector.js`, `form-observer.js`, `cdp-recovery.js`, `edit-runtime.js`, `availability-runtime.js`, `conversation-runtime.js`, `OlxOfficialClient`, detecção imediata de CAPTCHA/Cloudflare sem bypass e painel/API `/api/cooperative/*`.
6. **IA Local/Cloud (`src/ai/router.js`, `src/ai/model-registry.js`, `src/ai/eval-engine.js`, `src/ai/managed-ollama.js`):** catálogo de 11 modelos, `InferenceGate`, verificação de digest, priorização multimodal em `selectCandidate` e fallback determinístico.
7. **Interface React + Tauri v2 + Smart Setup (`frontend/src/*`, `src-tauri/*`, `src/provisioner.js`):** `SetupWizard` (etapas A–G), 7 abas de operação/observabilidade, `Desapega-Preparacao-PC`, sidecar portátil com `Agent Browser 0.44.0` e instalador NSIS `0.2.1`.

---

## 2. Matriz Resumida de Requisitos e Cobertura

| Bloco de Requisitos | Cobertura Automatizada Atual | Limite Real / Dependência Externa |
|---|---|---|
| **Persistência, Concorrência, Outbox & Backups** | Total em SQLite temp (`store.test.js`, `phase1-job-*`, `phase1-backup-*`, `phase1-qa-audit-fixes.test.js`) | Sem pendências técnicas locais |
| **Segurança HTTP Local, DPAPI, Redação & Uploads** | Total em testes locais + negativos (`phase1-local-http`, `uploads`, `phase1-qa-audit-fixes`) | Assinatura Authenticode do `.exe` pendente |
| **Motor Cooperativo, IR v2, Compilador & Assinatura DOM** | Total em unitários + Chromium headless em fixtures/interceptação | Calibração final em DOM real autenticado de OLX e Facebook SPA pendente |
| **Jornada Comercial, Fatos, Edição & Disponibilidade** | Total em mocks + Chromium headless interceptado (`phase2-staging-real-world-e2e`, `phase2-fact-browser-e2e`, etc.) | Contas reais (`C01`–`C06`), celular físico e WAF Cloudflare na OLX pendentes |
| **Diálogo Nativo Windows (Upload)** | File Chooser + Win32 UIA aprovados; **FlaUI falhou** por ausência de `.NET SDK` no host | Instalar `.NET SDK` para compilar helper FlaUI antes da homologação |
| **Interface Web (WCAG AA, 320–1440px, Contratos)** | Total em `persona-ux-e2e.test.js` + QA Black-Box Rodada 2 + validação DOM #55 | Emulação de viewport (não testado em aparelho físico); WebView2 instalado fora de VM limpa |
| **IA Local (`D03`) & Distribuição (`D01`/`D02`)** | `qwen3.5:2b-q4_K_M` aprovado (`5/5`); NSIS `0.2.1` compilado + smoke sidecar OK | `qwen3.5:0.8b` reprovado (`2/5`, `3/5`); `lfm3` exige Ollama `>=0.40.13`; VM limpa `D01`/`D02` pendente |

---

## 3. Testes Executados e Resultados Exatos

### 3.1 Suíte Integral pós-FASE 7 (`#52` — Verificador Independente)
- **`npm run test:homologation` (`node scripts/test-phase1.mjs --full`):**
  - **121 arquivos de teste | 417 testes | 416 aprovados | 1 falha | 0 pulados | 0 cancelados | `260434.63 ms`**
  - **Única falha observada:** `tests/native-dialog-live.test.js:12:2` (`real managed Windows browser file dialog: FlaUI hybrid with verified Win32 fallback` -> `AssertionError: Build the verified FlaUI helper before Windows homologation`) — esperada neste host por ausência do `.NET SDK` para compilar o helper FlaUI. **Zero falhas fora de FlaUI.**
- **`python -m unittest discover -s tests -p "*_test.py"`:** **3/3 aprovados** (`0.571 s`, exit `0`).
- **`cargo test --manifest-path src-tauri/Cargo.toml`:** **3/3 aprovados** (`0` falhas, `0` ignorados, exit `0`).
- **`npm audit --omit=dev` (raiz e `frontend`):** **0 vulnerabilidades** em ambos (exit `0`).
- **`git diff --check`:** exit `0`.

### 3.2 Validações Pós-Ajuste Final de CSS (`#55`) e Build Final (`0.2.1`)
- **`npm --prefix frontend run build`:** exit `0` (`dist/index.html 0.44 kB`, `dist/assets/index-wDHFUiyI.css 10.38 kB`, `dist/assets/index-BiayVEU9.js 351.66 kB`, `1.94 s` / `2.33 s`).
- **`node --test tests/persona-ux-e2e.test.js`:** **10/10 aprovados** (`0` falhas, `0` pulados, `21873.30 ms`, exit `0`).
- **Verificação DOM Playwright pós-#55 (`Anúncios` com produto + OLX/Facebook):**
  - `320x640`: `scrollWidth === innerWidth` (`320 === 320`), `.table-scroll` (`wrapClientW: 258`, `wrapScrollW: 640`, `tableRectW: 640`), `FACEBOOK` em 1 linha (`fbTextRects: 1`, `fbTdW: 89`) e todos os `<th>` com `rects: 1`.
  - `390x844`: `scrollWidth === innerWidth` (`390 === 390`), `.table-scroll` (`wrapClientW: 328`, `wrapScrollW: 640`), `FACEBOOK` (`fbTextRects: 1`), `<th>` (`rects: 1`).
  - `1280x800`: `scrollWidth === innerWidth` (`1280 === 1280`), `tableRectW: 954`, `FACEBOOK` (`fbTextRects: 1`), `<th>` (`rects: 1`).
- **Build Instalador Final NSIS `0.2.1` (`scripts/build-installer.ps1`, com `DESAPEGA_AGENT_BROWSER_BUILD_ROOT` apontando para Agent Browser `0.44.0`):**
  - **Exit `0`**
  - **Artefato:** `releases/Desapega-Setup-20261125-223529-eff7b390-candidate.exe`
  - **Tamanho:** `47.325.734` bytes (`45.13 MiB`)
  - **SHA-256:** `B31CE6FDA607CE2C816A089F87AEC2C1A1F6539F502B4C1CD9E95D84A824CA39`
  - **Assinatura Authenticode:** `NotSigned`
- **Smoke Test Isolado do Sidecar Final (`src-tauri/sidecar/node.exe` + `server.mjs`, `DESAPEGA_DATA_DIR` temp, `PATH=C:\WINDOWS\System32`, porta `49189`):**
  - **HTTP `200`** em `/`, `/api/health`, `/api/cooperative/status`, `/api/browsers`, `/api/setup/readiness`; encerramento limpo (`SIDECAR_STOPPED=clean`).

---

## 4. Problemas Encontrados por Gravidade e Correções Aplicadas

### 4.1 Resumo de Defeitos Encontrados (Fases 2, 3, 4, 5 e 8)

| ID / Fonte | Sev. | Descrição Real | Correção Aplicada & Arquivo(s) | Situação Atual |
|---|---|---|---|---|
| **UI-01 (`#42`, `#43`)** | **P0** | `OverviewView.jsx` somava `draft` com `published` no KPI principal de anúncios e lia `j.type` / `ap.created_at` (camelCase vs snake_case). | KPI separado (`publishedListings` vs rascunhos); leitura `j.kind ?? j.type`, `ap.createdAt ?? ap.created_at` e rótulos PT-BR (`OverviewView.jsx`, `StatusBadge.jsx`). | **Corrigido e verificado** (Black-Box R2 + `persona-ux-e2e`) |
| **BE-01 (`#42`)** | **P1** | `POST /api/teach/skills/:id/test` (`src/server.js`) exigia `step.action`/`step.type` e `Array.isArray(semanticLocators)`, quebrando IR v2 emitida por `parameterizeSteps`. | Extraído `validateOfflineSkillSteps()` aceitando `step.kind \|\| step.action \|\| step.type` e `semanticLocators` objeto/array (`src/server.js`). | **Corrigido e verificado** (`tests/phase1-qa-audit-fixes.test.js`) |
| **BE-02 (`#42`)** | **P1** | `POST /api/backups/restore` (`src/server.js`) aceitava `b.filePath` sem confinamento estrito ao `backupsDir` nem bloqueio de symlinks. | Adicionado `resolveSafeBackupRestorePath()` com `path.resolve`, `realpathSync` e `lstatSync` por segmento rejeitando traversal/symlinks (`src/server.js`). | **Corrigido e verificado** (`tests/phase1-qa-audit-fixes.test.js`) |
| **UI-02 (`#43`)** | **P1** | `ConversationsView.jsx` não lia `m.offerAmount` em centavos (`/ 100`) e usava `ap.requested_via` / `ap.created_at`. | Corrigido cálculo `m.offerAmount ?? m.offer_amount` `/ 100` e `ap.requestedVia ?? ap.requested_via` / `ap.createdAt ?? ap.created_at` (`ConversationsView.jsx`). | **Corrigido e verificado** (`persona-ux-e2e` + inspeção) |
| **QA-P1-01 (`#43`, `#44`)** | **P1** | Layout mobile/tablet (`320/390/768px`) cortava `Publicação real / Rascunho` e badge do Wizard em `320px`; `.wizard-steps` ocupava tela inteira. | Reorganizado layout responsivo em `styles.css` e `SetupWizard.jsx` (`max-width: 960px` / `640px`, menu compacto, badge com quebra segura). | **Corrigido e verificado** (Black-Box R2: `scrollWidth === innerWidth`, `overlap=0`) |
| **QA-P1-02 (`#44`)** | **P1** | Título de 500 chars aceito sem validação quebrava card no desktop (`scrollWidth=1476 > 1280`). | `normalizeProductPayload()` (`<= 160` chars no backend `src/server.js`) + `maxLength={140}`, `noValidate` e `overflowWrap: 'anywhere'` (`ProductsView.jsx`, `styles.css`). | **Corrigido e verificado** (Black-Box R2 + `phase1-qa-audit-fixes`) |
| **QA-P1-03 (`#43`, `#44`)** | **P1** | 15+ inputs/selects sem `<label htmlFor>`/`aria-label`, botão `RefreshCw` sem nome acessível, contraste WCAG AA `< 4.5:1` em `.bubble.out` / `--text-muted` e ausência de `prefers-reduced-motion`. | `htmlFor`/`id`/`aria-label` em todos os controles (`ProductsView`, `ConversationsView`, `SettingsView`, `AdvancedToolsView`, `SetupWizard`), `aria-label="Atualizar painel"`, `--text-muted: #475569`, timestamp `#f0fdfa` e `@media (prefers-reduced-motion: reduce)` (`styles.css`). | **Corrigido e verificado** (`unlabeledInputs=0`, confirmado em Playwright, `agent-browser` e `vibium`) |
| **BE-03..06 (`#42`)** | **P2** | `store.js` sem `PRAGMA busy_timeout`; `GET /api/setup/rules` com `JSON.parse` nu; `POST /api/jobs/run` sem `notifications.flush()`; `catch` global sem `redactSecrets`; `testSkill` UI ignorando `{ ok, errors }`. | Todos corrigidos em `src/store.js`, `src/server.js`, `AdvancedToolsView.jsx`, `OverviewView.jsx`, `ListingsView.jsx` e `SettingsView.jsx`. | **Corrigido e verificado** (`tests/phase1-qa-audit-fixes.test.js`) |
| **QA-P2-01..03 (`#44`)** | **P2** | `Fila recente` com `prepared` em inglês; campos vazios/preço `<= 0` usando apenas tooltip HTML5; checkboxes desalinhados e clique em `Preparar modelo local` sem alerta. | `StatusBadge` (`Preparado`), rótulos PT-BR, validação inline PT-BR (`noValidate`), checkboxes 18×18 alinhados em `.row` e erro claro em `SettingsView.jsx`. | **Corrigido e verificado** (Black-Box R2) |
| **QA-P2-04 (`#44`, `#53`, `#54`)** | **P2** | Tabelas em `Anúncios` e `Ferramentas` sem `min-width` esmagavam texto letra-por-letra em 320/390px e quebravam `FACEBOO/K` em 1280px. | `.table-scroll table { min-width: 640px; width: 100%; }`, `word-break: normal`, `white-space: nowrap` em `th` (`frontend/src/styles.css` em #55). | **Corrigido e verificado** (Playwright DOM 320/390/1280px + `persona-ux-e2e` 10/10) |
| **MOD-01 (`#31`)** | **P2** | `phi4-mini` (`3800 MB`) superava `gemma-4-e2b` (`3500 MB`) em `selectCandidate({ freeMemoryMb: 4000 })`, quebrando `fault-injection-resilience.test.js:293`. | Priorização de modelos multimodais quando `requireVision === undefined` em `src/ai/model-registry.js` (#33). | **Corrigido e verificado** (`416/417` na suíte integral) |
| **QA-P3-01..04 (`#44`)** | **P3** | `Bateria 87` sem `%`; `WhatsApp: Off`; botão `Preparar publicação` ativo em item vendido; polimentos UX. | `%` corrigido (`ProductsView`), `WhatsApp: Desconectado` (`App.jsx`), botão oculto/desabilitado pós-venda (`ListingsView`), `busy` e `finishing` (`SetupWizard`). | **Corrigido** (restam apenas itens menores listados na Seção 9) |
| **P2-05 / P3-02 residual (`#53`)** | **P2/P3** | F5 sempre volta para `Visão Geral` (preservando dados); badge verde `deterministic` em `Configurações` permanece em inglês; `npm test` sem `test:homologation` pula 10 testes Chromium e falha FlaUI sem `.NET SDK`. | Mantidos documentados como débitos menores não bloqueantes (Seção 9). | **Aberto (não bloqueante)** |

---

## 5. Evidências de Navegador e Logs

- **Rodada 1 Black-Box (`qa-audit/blackbox/REPORT.md`):** Playwright (Chromium headless) na porta `4197` com `DESAPEGA_DATA_DIR` temporário (removido ao final); **60 arquivos PNG** gravados em `qa-audit/blackbox/screenshots/` (`REPORT.md` referencia 58 no texto + 2 capturas adicionais de apoio no diretório) e logs em `qa-audit/blackbox/console-network-logs.json` (`0` `pageerror`, `0` HTTP `5xx`, `2` HTTP `400` esperados de validação).
- **Rodada 2 Black-Box (`qa-audit/blackbox-round2/REPORT_ROUND2.md`):** 3 motores independentes na porta `4198` com `DESAPEGA_DATA_DIR` temporário (removido ao final):
  1. **Playwright** (Chromium headless): reteste completo P1/P2 + persistência pós-F5 e pós-reinício + matriz 320/390/768/1280/1440px (emulação de viewport).
  2. **`agent-browser` `0.43.0`** (CLI no PATH durante o QA; nota: o binário embutido no sidecar é o **`0.44.0`** auditado): navegação, árvore interativa confirmando `button "Atualizar painel" [ref=e6]` e captura `r2-agent-browser-home.png`.
  3. **`vibium`** (WebDriver BiDi CLI): `vibium go` (exit 0), `vibium a11y-tree` (exit 0, landmarks + `Atualizar painel`) e `vibium screenshot -o` (exit 0 -> `r2-vibium-home.png`).
  - **33 arquivos PNG** em `qa-audit/blackbox-round2/screenshots/` (total de **93 arquivos PNG** entre Rodada 1 e Rodada 2) e `qa-audit/blackbox-round2/console-network-logs.json` (`0` erros de console, `0` `pageerror`, `0` HTTP `>= 400`).
- **Auditoria Impeccable (`qa-audit/ui-impeccable-audit.md`):** `impeccable detect --json` retornou `0` achados (`[]`) estaticamente e ao vivo (`1280x800` e `390x844`); pós-correção em #55, varredura DOM confirmou `scrollWidth === innerWidth` e ausência de quebra letra-por-letra na tabela `Anúncios` em `320px`, `390px` e `1280px`.

---

## 6. Testes de Regressão Adicionados

- **`tests/phase1-qa-audit-fixes.test.js` (7 testes — 7/7 aprovados):**
  1. `SQLite Store sets PRAGMA busy_timeout = 5000 after enabling WAL`
  2. `POST /api/backups/restore rejects traversal, outside paths and symlinks/junctions`
  3. `POST /api/teach/skills/:id/test supports real IR v2 parameterized steps and rejects invalid/sensitive ones`
  4. `POST /api/products rejects empty, >160 char titles and non-positive prices with 400 PT-BR`
  5. `GET /api/setup/rules recovers gracefully from malformed commercial_rules_json`
  6. `POST /api/jobs/run flushes pending seller notifications in outbox`
  7. `Global error handler redacts secrets from error messages before returning JSON`
- Também adicionados nesta linha evolutiva: `tests/phase1-cooperative-evolution.test.js` (4 testes), `tests/phase1-shared-commercial-memory.test.js` (3 testes) e `tests/phase1-adaptive-dom-signature.test.js`.

---

## 7. Classificação Estrita por Domínio

| Item / Jornada | Classificação | Motivo / Evidência Exata |
|---|---|---|
| Núcleo SQLite, Worker, Leases, Fencing, Outbox & Segurança Local | **PASSOU** | `416/417` JS + `tests/phase1-qa-audit-fixes.test.js` (7/7) + `0/0` vulns `npm audit --omit=dev` |
| Motor Cooperativo, Compilador IR, Planner, Assinatura DOM & Memória Comercial | **PASSOU** | `phase1-cooperative-evolution` + `phase1-shared-commercial-memory` + smoke `/api/cooperative/status` HTTP 200 |
| Jornada UI Completa, Persistência (F5 + Restart), Acessibilidade & Responsividade (320–1440px emulado) | **PASSOU** | Black-Box R2 + ajuste #55 (`persona-ux-e2e` 10/10 + verificação DOM `320/390/1280px` + `agent-browser` + `vibium`) |
| Build Frontend, Sidecar Portátil (`Agent Browser 0.44.0`), Rust (`3/3`), Python (`3/3`) & NSIS `0.2.1` | **PASSOU** | `scripts/build-installer.ps1` exit 0 (`45.13 MiB`) + smoke HTTP 200 em 5 rotas |
| Diálogo Nativo Windows com **FlaUI** (`tests/native-dialog-live.test.js:12`) | **FALHOU** *(gap de host)* | Falha reproduzível por ausência de `.NET SDK` nesta máquina (Win32 UIA fallback funciona) |
| Modelo local compacto `qwen3.5:0.8b` & `lfm3` (`D03`) | **BLOQUEADO** | `0.8b` reprovou benchmark (`2/5` e `3/5`); `lfm3` requer Ollama `>=0.40.13` (`0.40.8` instalado); `qwen3.5:2b-q4_K_M` passou `5/5` |
| Acesso anônimo/automação não autenticada na OLX (`Cloudflare WAF`) | **BLOQUEADO** | OLX respondeu HTTP 403 / desafio Cloudflare em ensaio anterior; política proíbe bypass |
| Homologação Comercial Real (`C01`–`C06`: WhatsApp/Telegram físicos, OLX & FB reais) | **NÃO TESTADO** | Exige aparelho físico, contas pessoais autenticadas e produto real |
| Instalação Limpa / Upgrade / Uninstall em VM Windows Virgem & Assinatura Digital (`D01`, `D02`) | **NÃO TESTADO** | Executável é `NotSigned`; máquina local já possui estado/ferramentas de dev |

---

## 8. Separação Explícita de Integrações Verificadas

| Categoria | Integrações Comprovadas Nesta Categoria |
|---|---|
| **Ponta a ponta (Runtime real sem mocks internos)** | UI React ↔ `src/server.js` ↔ `Store` SQLite ↔ `WorkerQueue` ↔ `HybridAutomationEngine` em `/lab` (`e2e-sales-flow`, `teach-e2e`, `persona-ux-e2e`, `observability-and-reconciliation`, QA Black-Box R1 & R2); Sidecar empacotado `node.exe + server.mjs` com `Agent Browser 0.44.0` em smoke HTTP; Ollama `127.0.0.1` real com `qwen3.5:2b-q4_K_M` (`5/5`, `p95 6241.44 ms`). |
| **Sandbox / Fixture (Chromium real com DOM controlado / `page.route`)** | Publicação simples e multi-rota ARIA/combobox/contenteditable, leitura de inbox, resposta verificada, edição de preço (`edit-runtime.js`), disponibilidade (`availability-runtime.js`), continuidade de fatos (`phase2-fact-browser-e2e`) e `adaptive-selector.js` contra páginas HTML simulando OLX e Facebook Marketplace. |
| **Mocks / HTTP Loopback Simulado** | Canal WhatsApp (`@whiskeysockets/baileys` mockado em `gate-b-whatsapp`, `sales-channels`), Telegram Bot API (loopback HTTP `phase2-telegram`, `phase2-staging-real-world-e2e`), `OlxOfficialClient` (fetch simulado), e testes de fallback multi-modelo Ollama/nuvem em `ai-adaptive-runtime` / `hybrid3-ai`. |
| **Não verificada (Externa / Produção)** | Pareamento WhatsApp com celular físico real (`C01`), Telegram Bot real em produção, login/publicação/inbox/edição/fechamento em contas reais da OLX Brasil e Facebook Marketplace (`C02`–`C06`), helper FlaUI compilado com `.NET SDK`, Code Signing Authenticode e instalação limpa em VM Windows virgem (`D01`/`D02`). |

---

## 9. Riscos Restantes e Recomendações

1. **`.NET SDK` ausente para FlaUI:** instalar `.NET SDK` no ambiente de build/homologação para compilar `tests/native-dialog-live.test.js` (`useFlaUi=true`) e eliminar a única falha (`416/417`) da suíte integral.
2. **WAF Cloudflare na OLX Brasil (sem bypass):** a OLX aplica proteção Cloudflare (`HTTP 403` / desafio humano). Não implementar evasão; manter detecção imediata e fluxo assistido com autenticação legítima do usuário.
3. **Calibração final do formulário SPA do Facebook Marketplace & OLX (`C02`–`C06`):** seletores reais de contas autenticadas podem divergir das fixtures ARIA/DOM; executar validação presencial em contas pessoais com produto verdadeiro antes de habilitar `livePublishingEnabled`.
4. **Assinatura Digital (Authenticode) e VM Windows Limpa (`D01`/`D02`):** `Desapega-Setup-20261125-223529-eff7b390-candidate.exe` está `NotSigned` (dispara SmartScreen em PCs terceiros) e ainda não foi instalado/desinstalado em VM Windows virgem.
5. **Residuais menores não bloqueantes:** persistência da aba selecionada no `F5` (P2-05), tradução do selo `deterministic` -> `Determinístico` em `Configurações`, e remoção de skips quando `npm test` roda sem `DESAPEGA_CHROMIUM_PATH` (usando `npm run test:homologation` como gate oficial).

---

## 10. Tabela de Skills e Ferramentas

*(Declaração fiel de execução real nesta missão — nenhuma skill não executada é reportada como executada.)*

| Skill / Ferramenta | Motivo da Seleção | Foi Realmente Executada? | Resultado | Evidência |
|---|---|---|---|---|
| **`impeccable` + `impeccable detect`** | Auditoria técnica de UI, acessibilidade WCAG, tokens, responsividade e anti-slop em `frontend/src/` | **Sim** | Score `11/20` inicial (`17` achados) -> `0` achados em `impeccable detect` estático/vivo; correções aplicadas em `#49` e `#55` | `qa-audit/ui-impeccable-audit.md` (`#43`) |
| **`test-quality-review`** | Revisão crítica de qualidade, skips, flakiness e over-mocking em `tests/*.test.js` | **Sim** (metodologia aplicada na Fase 2) | Identificados `10` skips sem `DESAPEGA_CHROMIUM_PATH`, `1` falha FlaUI, `30` `setTimeout`, 3 suítes over-mocked e 3 lacunas de borda | `qa-audit/technical-audit.md` §4 (`#42`) |
| **`Playwright` (Chromium headless)** | Regressão E2E de código + QA Black-Box Rodadas 1 e 2 + verificação DOM pós-#55 | **Sim** | Aprovado nos fluxos E2E (`10/10` `persona-ux-e2e`, `416/417` homologação); R1 encontrou 12 itens UI/UX; R2 aprovou 9/10 e pegou P2-04 corrigido em #55 | `qa-audit/blackbox/REPORT.md`, `qa-audit/blackbox-round2/REPORT_ROUND2.md`, `#52`, `#55` |
| **`agent-browser` (`0.43.0` QA / `0.44.0` sidecar)** | Verificação black-box independente de acessibilidade/navegação + observador empacotado no sidecar | **Sim** | `0.43.0` navegou e confirmou `Atualizar painel [ref=e6]` na Rodada 2; `0.44.0` auditado (`0` vulns) empacotado no NSIS `0.2.1` | `qa-audit/blackbox-round2/screenshots/r2-agent-browser-home.png`, log `task-183` |
| **`vibium` (WebDriver BiDi CLI)** | Confirmação independente da árvore de acessibilidade e renderização no QA Black-Box R2 | **Sim** | `go`, `a11y-tree` e `screenshot` retornaram exit `0`, confirmando landmarks e `Atualizar painel` | `qa-audit/blackbox-round2/screenshots/r2-vibium-home.png`, `console-network-logs.json` |
| **`native_swarm` (`swarm`, `read_board`, `post_message`, `swarm_wait`)** | Coordenação paralela e isolamento estrito entre Black-Box QA, Auditor/Backend, Frontend/UI, Verificador e Docs/Release | **Sim** | 5 agentes coordenados sem conflito de arquivos, com auditoria independente `#52` e R2 `#53` | Mensagens `#39`–`#57` no board |
| **`auto` / `arsenal-mind` / `using-superpowers`** | Roteamento e coordenação geral solicitados pelas regras globais | **Não invocada diretamente como skill** (fluxo nativo equivalente seguido pelo coordenador) | Regras de coordenação/evidência aplicadas nativamente | Instaladas em `C:\Users\mirk\.gemini\config\skills\`; não houve `read_file` dessas skills no swarm |
| **`browser-visual-qa` / `webapp-testing` / `verification-before-completion`** | Referências de QA visual e verificação antes de concluir | **Não lidas diretamente como SKILL.md nesta rodada** | Fluxos equivalentes executados pelo `@blackbox-qa` e `@verifier` com evidências reais | Instaladas em `C:\Users\mirk\.gemini\config\skills\`; verificação feita via Playwright, `agent-browser`, `vibium` e `npm run test:homologation` |
| **`evidence-code-audit` / `business-rule-extraction` / `requirement-traceability-analysis`** | Nomes de metodologia citados para auditoria de código, regras e rastreabilidade | **Não executadas como skills** | **Nota honesta:** existem em `C:\Users\mirk\.agents\skills\`, porém **não** estavam no catálogo ativo carregado nem foram lidas/invocadas pelos agentes; a rastreabilidade e auditoria foram feitas por leitura direta do código em `src/`, `frontend/src/`, `tests/` e `docs/` | `qa-audit/traceability-matrix.md`, `qa-audit/technical-audit.md` |
