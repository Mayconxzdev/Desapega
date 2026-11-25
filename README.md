# Desapega Hybrid

Assistente desktop local-first para revenda de celulares e eletrônicos usados (OLX Brasil e Facebook Marketplace), controlado por interface própria e WhatsApp.

> **Estado de homologação (24/11/2026):** a branch `hybrid-3-resilience` está em desenvolvimento na versão **0.2.1 candidata**; não é release estável. A suíte integral mais recente passou **286/286 testes**, sem falhas, cancelamentos ou ignorados, em 79 arquivos. Python passou 3/3; `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib` passou 3/3; o build do frontend passou. Consulte `quality/LOCAL_AGENT_HANDOFF.md` para evidências e limites por ambiente.
>
> O instalador candidato mais recente, seu nome, versão interna, SHA-256 e resultado de extração estão registrados em `quality/LOCAL_AGENT_HANDOFF.md`. A candidata não tem assinatura Authenticode e não passou pelo ciclo completo de instalação, atualização e desinstalação. O sidecar extraído foi iniciado com dados isolados de QA; a interface Tauri/NSIS não foi iniciada nem instalada. Não distribua como release.
>
> Publicação em contas reais de OLX ou Facebook Marketplace continua não homologada e desabilitada por padrão. A IA local também não foi homologada no PC de destino. Os pedidos Node ao Ollama gerenciado verificam o PID do lado servidor na conexão TCP estabelecida antes de enviar headers ou corpo e usam esse mesmo socket. Diagnósticos ainda podem fazer GET de status somente leitura. Os observers opcionais permanecem bloqueados até existir um broker verificável para seus SDKs.

---

## Documentação Principal

- **Usuário final (sem terminal):** [`docs/PRIMEIRO_USO_SEM_TERMINAL.md`](docs/PRIMEIRO_USO_SEM_TERMINAL.md) e [`docs/GUIA_INSTALACAO.md`](docs/GUIA_INSTALACAO.md)
- **Arquitetura & Segurança:** [`ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/ARQUITETURA_TECNICA.md`](docs/ARQUITETURA_TECNICA.md) e [`SECURITY.md`](SECURITY.md)
- **Estado, Capacidades & Mudanças:** [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md), [`CAPABILITY_MATRIX.md`](CAPABILITY_MATRIX.md), [`CHANGELOG.md`](CHANGELOG.md)
- **Homologação & Qualidade:** relatório e evidências datados de 23/11 são snapshots históricos ([`docs/RELATORIO_DE_HOMOLOGACAO.md`](docs/RELATORIO_DE_HOMOLOGACAO.md), [`quality/TESTES_AUTOMATIZADOS.md`](quality/TESTES_AUTOMATIZADOS.md), [`quality/TESTES_WINDOWS.md`](quality/TESTES_WINDOWS.md)); estado corrente em [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) e [`quality/LOCAL_AGENT_HANDOFF.md`](quality/LOCAL_AGENT_HANDOFF.md). Restrições externas: [`quality/HOMOLOGACAO_EXTERNA.md`](quality/HOMOLOGACAO_EXTERNA.md).
- **Contribuição & Licenças:** [`CONTRIBUTING.md`](CONTRIBUTING.md), [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md)

---

## O que está implementado

- **Aplicativo Desktop Windows (Tauri v2):** janela WebView2 (`src-tauri/src/lib.rs`) com CSP endurecida, instância única, ícone na bandeja do sistema (*Abrir Desapega*, *Pausar / Retomar automação*, *Sair*) e encerramento da árvore do sidecar via `taskkill /F /T /PID`.
- **Interface React 19 + Vite 6 (`frontend/`):** assistente inicial de 7 etapas (`SetupWizard.jsx`) com estados explícitos em português e painéis de Visão Geral, Produtos, Anúncios, Conversas, Atividades, Ferramentas Avançadas e Configurações.
- **Backend Sidecar Node.js 22 (`src/`):** servidor HTTP loopback (`127.0.0.1:4177`), validação de `Host`/`Origin` e cookie `HttpOnly; SameSite=Strict`.
- **Persistência SQLite v3 (`src/store.js`):** `node:sqlite` (`DatabaseSync`, WAL + FK), `settings` tipado, `operations`, `capabilities`, `outbox`, `whatsapp_auth`, `approvals`, `evidence` e `backups`.
- **Segurança (`src/security.js`, `src/backup.js`):** criptografia com Windows DPAPI (`@primno/dpapi`, `CurrentUser`) e fallback AES-256-GCM, redação de segredos e backups SHA-256 sem sessões privadas.
- **WhatsApp (`src/channels/whatsapp.js`, `whatsapp-provider.js`):** `@whiskeysockets/baileys` (`6.7.24`) com `SingleActiveProviderLock`, `ExclusiveChannelFallback`, `@lid` self-chat (`"Desapega, ..."`), `fromMe` anti-loop, `515`/`428` tratados e `useSqliteAuthState` criptografado.
- **Motor Híbrido & Teach Studio (`src/automation/`, `src/browser/`, `src/platforms/`):** Playwright determinístico primário, perfis isolados (`.desapega.lock` + `context.on('close')`), Teach Studio IR v2 com rollback em SQLite e adaptadores `olx`/`facebook`/`lab` com portões granulares.
- **IA Adaptativa (`src/ai/`):** `ModelRegistry` (catálogo 2026 com proteção para < 8 GB RAM), `EvalEngine` (`GOLDEN_BENCHMARK_DATASET`) e modo determinístico sem IA.
- **Runtime local gerenciado:** cada pedido Node de inventário, pull, chat ou visão ao Ollama padrão exige confirmação do PID associado à conexão TCP que transportará a requisição. Respostas de comprador também exigem identidade do modelo e digest aprovado. Quando a verificação falha, o Desapega conserva o modo determinístico.
- **Instalador Windows:** NSIS (`currentUser`, `PortugueseBR`, `embedBootstrapper` para WebView2), armazenando dados em `%LOCALAPPDATA%\Desapega`. A candidata atual é experimental e não assinada; o ciclo completo de instalação ainda está pendente.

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
