# Pendências Priorizadas — Auditoria Independente (`critic-qa`)

**Data:** 23/11/2026 (Atualização Final — Rodada 3 de Verificação Independente)  
**Referências:** [`quality/AUDITORIA_GERAL.md`](file:///c:/Users/Projeto3/Desktop/MIND/desapega/quality/AUDITORIA_GERAL.md), [`quality/TESTES_DE_USUARIOS.md`](file:///c:/Users/Projeto3/Desktop/MIND/desapega/quality/TESTES_DE_USUARIOS.md), [`quality/REVISAO_INDEPENDENTE.md`](file:///c:/Users/Projeto3/Desktop/MIND/desapega/quality/REVISAO_INDEPENDENTE.md).

> **Contagem Final:**
> - **P0 (Bloqueantes):** **0**
> - **P1 (Críticos):** **0 abertos** (**12/12 resolvidos e verificados** — 11 originais + regressão `P1-12` resolvida)
> - **P2 (Importantes):** **7 resolvidos** | **2 abertos não-bloqueantes** (`P2-08`, `P2-09`)
> - **P3 (Melhorias):** **3 abertos** (polimento e limpeza)

---

## 1. Defeitos P1 — Todos Resolvidos e Verificados (12/12)

| ID | Defeito | Status | Prova de resolução |
| --- | --- | --- | --- |
| **P1-01** | EvalEngine chamava `POST /api/ai/eval` (404) | **RESOLVIDO** | `frontend/src/api.js` chama `/api/ai/benchmark`, `src/server.js` mantém alias `/api/ai/eval`; Persona 4 **PASSOU**. |
| **P1-02** | `ListingsView.jsx` com Produto e Data em branco (`snake_case`) | **RESOLVIDO** | Persona 7 **PASSOU** no Chrome headless exibindo título real e data formatada. |
| **P1-03** | `ConversationsView.jsx` exibia `"Comprador"`, sem ofertas e bolha invertida | **RESOLVIDO** | Persona 2 **PASSOU** no Chrome headless exibindo `"Carlos Comprador"`, badge `Aberta` e bolhas corretas. |
| **P1-04** | `SettingsView.jsx` exibia backup como `"undefined"` | **RESOLVIDO** | Persona 8 **PASSOU** no Chrome headless exibindo nome real do `.json` e data. |
| **P1-05** | `OverviewView.jsx` não alternava `Pausar automação` → `Retomar automação` | **RESOLVIDO** | Persona 2 **PASSOU** no Chrome headless confirmando alternância de estado. |
| **P1-06** | Perda de `brand`, `model`, `storage`, `batteryHealth`, `minPrice`, `city`, `neighborhood` | **RESOLVIDO** | `src/policy.js` parseia `"85%"` com segurança e `src/store.js` persiste/expõe via coluna `metadata_json` (15/15 em `store`/`policy`/`core-new`). |
| **P1-07** | `SettingsView.jsx` + `AiRouter` não persistiam `mode`/`cloudOptIn` | **RESOLVIDO** | Persona 3 **PASSOU**: modo `deterministic` persiste após `page.reload()`. |
| **P1-08** | `finish-login` criava nova instância de adapter e colidia com `SessionLock` | **RESOLVIDO** | `src/server.js` mantém cache de adapter por plataforma e chama `signalFinishLogin()`. |
| **P1-09** | `workerHandlers` incompatíveis com assinatura de `MarketplaceAdapter` | **RESOLVIDO** | `src/server.js` alinhado com `readInbox`, `sendMessage` e `updateAvailability`. |
| **P1-10** | `POST /api/conversations/:id/reply` não enfileirava job `reply-buyer` | **RESOLVIDO** | `src/server.js` enfileira `reply-buyer` ao gravar resposta manual. |
| **P1-11** | `POST /api/teach/skills/:id/test` era stub `{ ok: true, dryRun: true }` | **RESOLVIDO** | `src/server.js` executa validação offline real de IR v2 (`realBrowserTested: false`) para skills não-`lab`. |
| **P1-12** | Regressão em `GET /api/ai/models` (Array puro ocultava tabela `ModelRegistry`) | **RESOLVIDO** | `src/server.js` envolve resposta em `{ models, hardwareProfile, activeModelId }`; Persona 4 **PASSOU** (77/77 verde). |

---

## 2. Pendências P2 Remanescentes (Não Bloqueantes para Pré-Homologação)

| ID | Defeito | Prova (`arquivo:linha`) | Status |
| --- | --- | --- | --- |
| **P2-08** | `POST /api/listings/:id/pause` atualiza apenas SQLite local sem enfileirar `update-listing` | `src/server.js:689-693` | **ABERTO** (requer homologação externa de `updateAvailability`) |
| **P2-09** | `/api/whatsapp/connect` ignora string vazia `""` ao limpar `authorizedSellerPhone` | `src/server.js:619-620` | **ABERTO** |

*(Demais P2s — `P2-01` StatusBadge, `P2-02` Capabilities table, `P2-03` ai/models, `P2-04` tray-toggle-pause, `P2-05` snake_case views, `P2-06` rules key, `P2-07` async try/catch — foram resolvidos.)*

---

## 3. Pendências P3 — Melhorias Futuras

- **P3-01**: Traduzir termos técnicos menores no `SetupWizard.jsx:610,858,862` (`win32`, `Bot Token`, `Chat ID`) e alinhar `ActivityView.jsx:27` (`createdAt ?? created_at`) e `SetupWizard.jsx:715` (`accountLabel ?? account_label`).
- **P3-02**: Remover código morto (`workAll` em `src/server.js:9`; ternário `c.detail ? undefined : undefined` em `SetupWizard.jsx:624`).
- **P3-03**: Arquivar ou remover UI legada `src/ui/index.html`, `main.js`, `main.css` (preservando `/lab` e `/lab.js`).
