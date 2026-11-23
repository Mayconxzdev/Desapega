# Desapega Hybrid

Assistente desktop local-first para revenda de celulares e eletrônicos usados (OLX Brasil e Facebook Marketplace), controlado por interface própria e WhatsApp.

> **Aviso de transparência:** Este projeto **não** está homologado para publicação automática em contas reais de OLX ou Facebook Marketplace. Ações ao vivo permanecem bloqueadas por padrão (`livePublishingEnabled: false` e `homologatedOperations`). Na verificação independente final (`node --test --test-concurrency=1 tests/*.test.js`), **77/77 testes passaram e 0 falharam** (incluindo **8/8 personas** em UI real no Chrome headless). Artefato Windows: `releases/Desapega-Setup.exe` (**37.437.143 bytes / 35,70 MiB**, SHA-256 `1AA7EBF76BE1DB5B5825289C7AAAC43D157927AD29BE20B81387B4910641485C`).

---

## Documentação Principal

- **Usuário final (sem terminal):** [`docs/PRIMEIRO_USO_SEM_TERMINAL.md`](docs/PRIMEIRO_USO_SEM_TERMINAL.md) e [`docs/GUIA_INSTALACAO.md`](docs/GUIA_INSTALACAO.md)
- **Arquitetura & Segurança:** [`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/ARQUITETURA_TECNICA.md`](docs/ARQUITETURA_TECNICA.md) e [`SECURITY.md`](SECURITY.md)
- **Estado, Capacidades & Mudanças:** [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md), [`CAPABILITY_MATRIX.md`](CAPABILITY_MATRIX.md), [`CHANGELOG.md`](CHANGELOG.md)
- **Homologação & Qualidade:** [`docs/RELATORIO_DE_HOMOLOGACAO.md`](docs/RELATORIO_DE_HOMOLOGACAO.md), [`quality/TESTES_AUTOMATIZADOS.md`](quality/TESTES_AUTOMATIZADOS.md), [`quality/TESTES_WINDOWS.md`](quality/TESTES_WINDOWS.md), [`quality/HOMOLOGACAO_EXTERNA.md`](quality/HOMOLOGACAO_EXTERNA.md)
- **Contribuição & Licenças:** [`CONTRIBUTING.md`](CONTRIBUTING.md), [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)

---

## O que está implementado

- **Aplicativo Desktop Windows (Tauri v2):** janela WebView2 (`src-tauri/src/lib.rs`) com CSP endurecida, instância única, ícone na bandeja do sistema (*Abrir Desapega*, *Pausar / Retomar automação*, *Sair*) e encerramento da árvore do sidecar via `taskkill /F /T /PID`.
- **Interface React 19 + Vite 6 (`frontend/`):** assistente inicial de 7 etapas (`SetupWizard.jsx`) com estados explícitos em português e painéis de Visão Geral, Produtos, Anúncios, Conversas, Atividades, Ferramentas Avançadas e Configurações.
- **Backend Sidecar Node.js 22 (`src/`):** servidor HTTP loopback (`127.0.0.1:4177`), validação de `Host`/`Origin` e cookie `HttpOnly; SameSite=Strict`.
- **Persistência SQLite v3 (`src/store.js`):** `node:sqlite` (`DatabaseSync`, WAL + FK), `settings` tipado, `operations`, `capabilities`, `outbox`, `whatsapp_auth`, `approvals` e `evidences`.
- **Segurança (`src/security.js`, `src/backup.js`):** criptografia com Windows DPAPI (`@primno/dpapi`, `CurrentUser`) e fallback AES-256-GCM, redação de segredos e backups SHA-256 sem sessões privadas.
- **WhatsApp (`src/channels/whatsapp.js`, `whatsapp-provider.js`):** `@whiskeysockets/baileys` (`6.7.24`) com `SingleActiveProviderLock`, `ExclusiveChannelFallback`, `@lid` self-chat (`"Desapega, ..."`), `fromMe` anti-loop, `515`/`428` tratados e `useSqliteAuthState` criptografado.
- **Motor Híbrido & Teach Studio (`src/automation/`, `src/browser/`, `src/platforms/`):** Playwright determinístico primário, perfis isolados (`.desapega.lock` + `context.on('close')`), Teach Studio IR v2 com rollback em SQLite e adaptadores `olx`/`facebook`/`lab` com portões granulares.
- **IA Adaptativa (`src/ai/`):** `ModelRegistry` (catálogo 2026 com proteção para < 8 GB RAM), `EvalEngine` (`GOLDEN_BENCHMARK_DATASET`) e modo determinístico sem IA.
- **Instalador Windows (`releases/Desapega-Setup.exe`):** NSIS (`currentUser`, `PortugueseBR`, `embedBootstrapper` para WebView2), armazenando dados em `%LOCALAPPDATA%\Desapega`.

---

## Executar em modo de desenvolvimento

Requisitos: **Node.js >= 22.13.0** (observado `v22.22.0`).

```bash
npm install
npm --prefix frontend install
npm --prefix frontend run build
node --test --test-concurrency=1 tests/*.test.js
npm run doctor
npm start
```

Gerar o instalador Windows (requer Rust MSVC, Windows SDK e NSIS):

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1
```
