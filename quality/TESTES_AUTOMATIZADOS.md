# Relatório de Testes Automatizados — Desapega Hybrid

> **Snapshot histórico de 23/11/2026.** A suíte integral da candidata 0.2.1 passou 269/269 em 24/11/2026. Log e ambiente isolado: `quality/LOCAL_AGENT_HANDOFF.md`.

**Data de execução:** 23/11/2026  
**Ambiente:** Windows (`node v22.22.0`), Playwright `1.65.1` (Chrome headless)  
**Comando executado:** `node --test --test-concurrency=1 tests/*.test.js`

---

## 1. Resumo Observado (Verificação Final)

- **Total de testes executados:** `77`
- **Passaram:** `77`
- **Falharam:** `0`
- **Cancelados / Ignorados:** `0`
- **Duração:** `68,7 s` (`exit 0`, verificação independente final após correções `P1-06b` e `P1-12`)

> **Nota sobre concorrência:** A execução sequencial (`--test-concurrency=1`) evita disputa da porta padrão `127.0.0.1:4177` entre arquivos de teste E2E que sobem instâncias do servidor local.

---

## 2. Cobertura por Categoria

| Arquivo de Teste | Tipo | Escopo Principal | Situação Observada |
|---|---|---|---|
| `tests/adapters.test.js` | Unitário/Mock | Capacidades reais, inspeção segura, domínios permitidos | Passou |
| `tests/automation-new.test.js` | Unitário/Mock | `HybridAutomationEngine`, DPAPI, `checkSession(null)`, `BrowserCapabilityManager`, DNS | Passou |
| `tests/browser.test.js` | Unitário/Mock | `SessionLock`, gravação sem senhas, replay `/lab` | Passou |
| `tests/core-new.test.js` | Unitário/Integração | `config.js`, `security.js` (DPAPI), `store.js` v2, `diagnostics.js`, `backup.js`, `ai/router.js`, `worker.js` | Passou |
| `tests/policy.test.js` | Unitário | Regras comerciais, proibição de fechamento automático e gates | Passou |
| `tests/store.test.js` | Integração | Persistência SQLite, fila idempotente, versionamento de skills | Passou |
| `tests/uploads.test.js` | Integração | Upload PNG e bloqueio de path traversal | Passou |
| `tests/server.test.js` | Integração HTTP | Endpoints REST, sessão local e bloqueio de origem externa | Passou |
| `tests/sales-channels.test.js` | Unitário/Mock | Baileys auth state, Telegram, NLP pt-BR, negociação, `fromMe`, `@lid`, debounce | Passou |
| `tests/installed-and-failures.test.js` | Integração Windows | Aliases `encrypt`/`decrypt` e DPAPI via `sidecar/node.exe` | Passou |
| `tests/gate-a-store.test.js` | Integração | Store v3 tipado, `operations`, `capabilities`, `outbox`, circuit breaker, reconciliação | Passou |
| `tests/gate-a-browser.test.js` | Integração | Isolamento de perfil (`User Data`), `.desapega.lock` + `fencingToken`, `context.on('close')`, OLX `authIndicator` | Passou |
| `tests/gate-b-whatsapp.test.js` | Unitário/Mock | `SingleActiveProviderLock`, `ExclusiveChannelFallback`, `@lid` persistido, `"Desapega,"` no Self-Chat, `515`/`428` | Passou |
| `tests/gate-c-ir-v2.test.js` | Unitário | IR v2, coalescência de `fill`, rollback persistido em SQLite, perfil 8 GB | Passou |
| `tests/gate-d-models.test.js` | Unitário | `ModelRegistry` 2026, catálogo assinado, `EvalEngine` (`GOLDEN_BENCHMARK_DATASET`) | Passou |
| `tests/gate-e-adapters.test.js` | Unitário/Mock | `operationStatus`, `detailedCapabilities`, `awaiting_verification` | Passou |
| `tests/teach-e2e.test.js` | E2E Browser Real | Chrome headless contra `/lab`: Teach Studio completo + recuperação de DOM/navegação | Passou |
| `tests/e2e-sales-flow.test.js` | E2E Browser Real | Chrome headless contra `/lab`: fluxo completo WhatsApp -> publicação -> inbox -> aprovação -> `sold` | Passou |
| `tests/persona-ux-e2e.test.js` | E2E UI Real | Chrome headless contra `frontend/dist` + `src/server.js` (8 personas) | **8/8 passaram (0 erros JS, 0px overflow)** |
