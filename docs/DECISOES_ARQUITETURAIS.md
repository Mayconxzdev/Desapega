# Registros de decisões (ADRs)

## ADR-001 — Núcleo sem Docker e sem N8N obrigatório
**Status:** aceito e implementado. O aplicativo atende a um vendedor com poucos produtos e notebook possivelmente limitado. SQLite embutido (`node:sqlite`) e Node.js 22 permitem iniciar sem múltiplos serviços externos. n8n, Docker e orquestradores externos não são dependências.

## ADR-002 — Automação por contrato e orquestrador híbrido
**Status:** aceito e implementado (`src/automation/router.js`). Playwright atua como executor determinístico primário (preferindo Chrome/Edge instalados no sistema com fallback para Chromium embutido). Sob falha determinística, o motor aplica roteamento explícito por tipo de problema (`selector_changed`, `dynamic_form`, `navigation_error`, `auth_challenge`, `modal_obstruction`), com observação semântica (árvore de acessibilidade/ARIA/labels), interpretação visual/IA opcional, `SessionLock` exclusivo por sessão e gravação de trace/evidências.

## ADR-003 — Ensino parametrizado em vez de macro por coordenadas
**Status:** implementado (`src/browser/teach-service.js`, `src/browser/replay.js`, `src/browser/recorder-script.js`). A captura registra descritores semânticos omitindo valores digitados e campos de senha. O Teach Studio parametriza templates, executa *dry-run*, permite edição de passos individuais, versionamento e *rollback*. Procedimentos iniciam como rascunho (`draft`) e exigem revisão; o replay em plataformas reais interrompe antes do clique final de publicação.

## ADR-004 — Separação dos marketplaces
**Status:** aceito e implementado (`src/platforms/registry.js`, `src/platforms/adapters.js`). Produtos e políticas pertencem ao Core. Cada plataforma (`olx`, `facebook`, `lab`) possui registro de domínios permitidos (`isAllowedUrl`), adaptador isolado, status de homologação e portões granulares por operação (`homologatedOperations`).

## ADR-005 — Ações irreversíveis bloqueadas até homologação
**Status:** aceito e implementado (`src/policy.js`, `src/platforms/adapters.js`, `src/worker.js`). Ações externas ao vivo permanecem bloqueadas (`livePublishingEnabled: false` e portões por operação/plataforma) até homologação explícita. A negociação nunca fecha venda nem concede desconto sem aprovação humana registrada em `approvals`.

## ADR-006 — Segurança local e proteção de credenciais
**Status:** implementado (`src/server.js`, `src/security.js`, `src/backup.js`). O servidor vincula exclusivamente a `127.0.0.1`, valida `Host`/`Origin` e exige cookie `HttpOnly; SameSite=Strict`. Sessões, tokens e credenciais do WhatsApp (`whatsapp_auth`) são criptografados com Windows DPAPI (`@primno/dpapi`, escopo `CurrentUser`) com fallback AES-256-GCM. Backups possuem manifesto SHA-256 e excluem sessões privadas.

## ADR-007 — Transparência dos testes
**Status:** aceito e aplicado em `docs/RELATORIO_DE_HOMOLOGACAO.md`. Separa explicitamente: teste unitário/integração com mocks, teste E2E em navegador real (Chrome headless contra `/lab`), teste do instalador/sidecar empacotado, homologação em conta real e bloqueios externos.

## ADR-008 — Shell Desktop Tauri v2 + Sidecar Node.js 22 + WhatsApp Baileys
**Status:** aceito e implementado (`src-tauri/src/lib.rs`, `scripts/build-sidecar.mjs`, `scripts/build-installer.ps1`, `src/channels/whatsapp.js`). O app Windows empacota o frontend React/Vite, o backend Node.js 22 como sidecar silencioso com bandeja do sistema (*System Tray*) e instância única, dados portáveis em `%LOCALAPPDATA%\Desapega`, instalador NSIS (`Desapega-Setup.exe`) e canal WhatsApp via `@whiskeysockets/baileys` com autenticação criptografada no SQLite.
