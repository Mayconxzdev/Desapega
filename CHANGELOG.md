# Changelog — Desapega Hybrid

Todas as mudanças relevantes deste repositório são registradas neste arquivo.

## [0.2.0 / Desapega Hybrid 2.0] — 2026-11-23

### Adicionado
- **Shell Desktop Tauri v2 + NSIS (`src-tauri/`, `scripts/`):** `Desapega-Setup.exe`, ícone na bandeja do sistema, instância única, autostart opcional em `HKCU`, `embedBootstrapper` para WebView2 e CSP endurecida.
- **Assistente React 19 (`frontend/`):** `SetupWizard.jsx` em 7 etapas com estados explícitos em português, polling de QR Code do WhatsApp, botão `"Terminei o login"` e painéis completos.
- **Persistência SQLite v3 & Contratos (`src/store.js`, `src/contracts.js`, `src/worker.js`):** `settings` com `value_type`, tabelas `operations`, `capabilities`, `outbox`, *circuit breaker* e `reconcileAwaitingVerification()`.
- **WhatsApp Provider & Self-Chat (`src/channels/whatsapp-provider.js`, `whatsapp.js`, `src/sales/nlp.js`):** `SingleActiveProviderLock`, `ExclusiveChannelFallback`, suporte a `@lid` no Self-Chat *"Você"* com invocação explícita `"Desapega,"`, proteção `515`/`428`, debounce de fotos e `useSqliteAuthState` criptografado com DPAPI.
- **Motor Híbrido & Teach Studio IR v2 (`src/automation/`, `src/browser/`, `src/provisioner.js`):** `BrowserCapabilityManager`, `.desapega.lock` com `fencingToken`, liberação via `context.on('close')`, bloqueio de `User Data` pessoal, IR v2 com coalescência de `fill` e rollback de versões em SQLite.
- **IA Adaptativa 2026 (`src/ai/model-registry.js`, `src/ai/eval-engine.js`, `src/ai/router.js`):** `ModelRegistry` (catálogo 2026 com proteção para < 8 GB RAM), `EvalEngine` (`GOLDEN_BENCHMARK_DATASET`) e fallback determinístico.
- **Documentação e Matrizes (`docs/`, `quality/`):** guias sem terminal, arquitetura técnica, matrizes CSV de requisitos e ferramentas, e relatórios de homologação/testes.

### Corrigido
- Aliases `encrypt`/`decrypt` em `src/security.js` para compatibilidade DPAPI entre adaptadores e WhatsApp.
- Normalização de `checkSession(null)` e remoção do limite de 15s em `connectAccount()` (`src/platforms/adapters.js`), além de pré-checagem DNS para `facebook.com`.
- Alinhamento de schema de diagnóstico e estados no `SetupWizard.jsx`.
- Remoção de `a[href*="/conta"]` público de `olx.authIndicator` e correção das URLs da OLX em `src/platforms/registry.js`.

## [0.1.0] — Entrega Inicial
- Núcleo HTTP loopback, SQLite v1 (`node:sqlite`), upload de imagens, regras comerciais básicas (`policy.js`), laboratório `/lab` e 18 testes unitários iniciais.
