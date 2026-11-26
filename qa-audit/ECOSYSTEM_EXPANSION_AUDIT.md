# Auditoria Expandida de Ecossistema, Extensões, Automação e Produtos — Desapega Hybrid (25/11/2026)

Consolidação técnica que amplia [`qa-audit/REPO_AUDIT_17.md`](REPO_AUDIT_17.md) com os 16 projetos adicionais de extensões/desktop/mobile/RPA e os 4 produtos comerciais pesquisados, classificando cada capacidade como **implementada**, **testada**, **homologada**, **indisponível** ou **dependente de autorização externa**.

---

## 1. Projetos de Extensão WebExtension, Replay, Desktop, RPA e Mobile (16 projetos)

| Projeto | Licença | Camada / Mecanismo Real | Avaliação Técnica | Decisão no Desapega | Estado Real |
|---|---|---|---|---|---|
| **WXT** | MIT | Framework Vite-native para WebExtensions MV3 (Chrome, Edge, Firefox, Safari) com entrypoints por arquivo | Excelente opção futura caso a extensão própria cresça em complexidade de UI | **Referência / opção de build** — extensão própria criada em JS puro MV3 (zero build extra/zero vulns) compatível com migração para WXT | **Implementada (extensão própria MV3)** · **Testada** |
| **Plasmo** | MIT | SDK React-first para extensões (base Parcel, convenções próprias) | Mais acoplado que WXT e menos necessário para uma ponte leve MV3 | **Referência** | **Indisponível** (substituído por extensão própria leve) |
| **Automa** | AGPL-3.0 / Comercial | Extensão visual de workflows por blocos com engine no service worker | Copyleft forte (AGPL-3.0) exige abertura integral de derivados; padrão arquitetural de mensageria `runtime ↔ content script` aproveitado conceitualmente | **Referência arquitetural** (AGPL não embarcada) | **Indisponível** como dependência |
| **UI.Vision RPA** | GPL / Freemium | Extensão de macros visuais + Kantu JSON | Exportador de macro de laboratório já presente (`src/integrations/uivision.js`) | **Integrada (exportador lab)** | **Implementada** · **Testada em lab** |
| **Tencent BrowserSkill** | MIT | CLI + extensão de navegador para expor skills a agentes de IA | Valida a arquitetura híbrida de extensão + serviço local/CLI | **Referência arquitetural** — padrão refletido na extensão própria + `UniversalSkillCompiler` | **Implementada (padrão próprio)** · **Testada** |
| **Full Self Browsing (FSB)** | MIT | Automação de navegador DOM-first para agentes de IA | Alinhado à prioridade determinístico/DOM-first do Desapega | **Referência** (já coberto por Playwright + DOM Testing Library + Adaptive DOM Signature) | **Implementada (camada nativa equivalente)** |
| **Browser Automation Toolkit (`browser-automation/cba`)** | Open Source (repositório) | Extensão Chrome com gravação passo-a-passo e injeção de ações | Referência de controle passo-a-passo; substituído por Skill IR v2 validada | **Referência** | **Indisponível** como dependência |
| **Step by Step** | Variável | Conceito/extensões de gravação passo-a-passo no navegador | Coberto pelo `TeachService` + `UniversalSkillCompiler` + importador Puppeteer Replay | **Implementada (fluxo próprio)** | **Implementada** · **Testada** |
| **Puppeteer Replay (`@puppeteer/replay`)** | Apache-2.0 | Formato JSON oficial do Chrome DevTools Recorder + API de replay | Interoperabilidade direta com gravações do DevTools sem dependência pesada | **Adotado (formato + compilador/importador)** em `src/browser/skill-compiler.js` | **Implementada** · **Testada** |
| **Microsoft UFO** | MIT | Agente desktop Windows (UI Automation + visão) orientado a AgentOS | Stack Python pesada; padrão de desacoplamento entre planejamento e execução UIA já refletido no núcleo | **Referência arquitetural** | **Indisponível** como runtime embarcado |
| **FlaUI** | MIT | Biblioteca .NET nativa para Microsoft UI Automation (UIA2/UIA3) no Windows | Self-contained `5.0.0` compilado e validado para diálogos nativos Windows | **Adotada e integrada** (`integrations/flaui/`, `src/automation/native-file-dialog.js`) | **Implementada** · **Testada fisicamente** |
| **nut.js** | Apache-2.0 (core) + Comercial (OCR/visão) | Controle nativo de mouse/teclado/tela em Node.js | Recursos avançados (OCR/inspeção) exigem licença comercial; não substitui UIA semântica | **Referência** (fallback opcional futuro) | **Indisponível** |
| **pywinauto** | BSD-3-Clause | Automação Windows Win32/UIA em Python | Redundante frente a FlaUI 5.0 + Win32 UIA já nativos no Windows | **Referência** | **Indisponível** (coberto por FlaUI/Win32 UIA) |
| **RPA Framework (Robocorp)** | Apache-2.0 | Bibliotecas Python/Robot Framework para RPA corporativo | Pesado para app pessoal local-first | **Referência** | **Indisponível** |
| **Maestro** | Apache-2.0 | Automação mobile declarativa em YAML via camada de acessibilidade + MCP | Excelente opção futura caso se adote automação direta de app Android via ADB/USB | **Referência / candidato mobile** | **Dependente de autorização externa / aparelho USB** |
| **Appium** | Apache-2.0 | Servidor WebDriver para automação mobile Android/iOS | Infraestrutura pesada para uso pessoal; Central de Eventos + `mobile-companion` resolve ingestão leve | **Referência** | **Indisponível** |

---

## 2. Análise de Produtos Comerciais Existentes (4 produtos)

| Produto | Proposta e Capacidades Declaradas | Padrão Arquitetural Observado | O que o Desapega Incorpora / Supera |
|---|---|---|---|
| **MarketBoot** | Automação de cross-listing e publicação em marketplaces via extensão Chrome | Extensão MV3 herdando sessão ativa do navegador + preenchimento DOM | Desapega incorpora extensão própria MV3 + Native Messaging (`extensions/desapega-companion/`) preservando arquitetura local-first (sem nuvem obrigatória), regras comerciais privadas e reconciliação pós-commit |
| **Publicador Marketplace** | Publicação assistida/acelerada no Facebook Marketplace via extensão de navegador | Content scripts injetados em `/marketplace/create` mapeando campos e fotos | Desapega combina Playwright determinístico + extensão própria + UIA nativa + IR parametrizada com verificação independente de publicação |
| **Vendoo** | Cross-listing multicanal, inventário centralizado, delist/relist automático ao vender | Backend central como fonte de verdade + extensão de navegador para sincronização | Desapega usa SQLite local-first como fonte de verdade única, cérebro comercial independente dos transportes e encerramento cruzado automático OLX ↔ Facebook após confirmação humana |
| **Marketplace Turbo** | Preenchimento rápido, reaproveitamento de templates e assistência de atendimento | Extensão Chrome com templates locais e disparo no DOM | Desapega elimina formulários manuais para o vendedor (entrada natural por WhatsApp/Telegram com fotos), aplicando negociação dentro da faixa privada e bloqueio de prompt injection |

---

## 3. Síntese dos 17 Repositórios GitHub Auditados ([`REPO_AUDIT_17.md`](REPO_AUDIT_17.md))

- **Adotadas e integradas (com testes):** `microsoft/playwright` (Apache-2.0), `statelyai/xstate` v5 (MIT), `sindresorhus/p-queue` (MIT), padrão ARIA `role="menuitem"` de `Stathsh/sell-hub-public` (MIT), `browserbase/stagehand` 4.4.0 (MIT — lab), `noobsplzwin/marketplace-lister-mcp` (MIT — lab).
- **Referência conceitual / dev:** `Waldisurfer/olx-automation` (MIT — OLX.pl OAuth), `microsoft/playwright-mcp` (Apache-2.0), `rrweb-io/rrweb` (MIT), `temporalio/sdk-typescript` (MIT — padrões outbox/leases/fencing implementados nativamente em SQLite WAL).
- **Indisponíveis em produção por licença, inatividade ou vulnerabilidades:** `LimaBrunno/olx-bot` (sem licença), `opsec-bot/facebook-mcp` (sem licença), `ad449/facebook-marketplace-extensions` (sem licença), `matthewmiglio/openclaw-facebook-marketplace` (sem licença / escopo comprador), `lavague-ai/LaVague` (inativo desde 01/2025), `web-infra-dev/midscene` (vulnerabilidades upstream / 0/1 Ollama), `browser-use/browser-use` (48 vulnerabilidades Pillow/pip).

---

## 4. Mapa de Independência Real de Transportes (`dependencyGroup`)

Dois componentes no mesmo `dependencyGroup` **não** são tratados como redundância independente. O `TransportFailoverOrchestrator` (`src/automation/transport-failover.js`) seleciona no máximo um executor por grupo na cadeia de failover automático:

| Grupo Independente (`dependencyGroup`) | Transporte / Capacidade | Mecanismo Subjacente | Estado Atual |
|---|---|---|---|
| `chromium-cdp` | `playwright-browser` (Playwright, CDP, DOM, Agent Browser, Stagehand) | Browser gerenciado via CDP | **Implementada** · **Testada** (homologação comercial externa pendente) |
| `browser-extension-native` | `webextension-companion` (`extensions/desapega-companion/` + Native Messaging Host) | Extensão MV3 (Chrome/Edge/Firefox) + stdio 4-byte framing / loopback | **Implementada** · **Testada em Chromium real + processo stdio real** |
| `olx-official-http` | `olx-official-api` (`src/platforms/olx-official-client.js`) | HTTP OAuth oficial OLX | **Implementada** · **Dependente de autorização externa (credenciais OAuth)** |
| `windows-uia` | `windows-uia-desktop` (`FlaUI 5.0` + Win32 UI Automation) | Microsoft UI Automation nativa do Windows | **Implementada** · **Testada fisicamente** |
| `mobile-companion` | `mobile-companion-relay` (`src/channels/mobile-companion.js`, WhatsApp Baileys, Telegram Bot API) | Mensageria/notificações móveis | **Implementada** · **Testada em API/fixtures** (homologação em aparelho real pendente) |
| `email-intake` | `email-notification-intake` (`src/channels/email-intake.js`) | Ingestão passiva de e-mails de notificação OLX/Facebook | **Implementada** · **Testada em API/fixtures** |

---

## 5. Classificação Consolidada das Novas Capacidades Entregues

| Capacidade | Arquivos | Estado |
|---|---|---|
| Extensão WebExtension própria MV3 (Chrome/Edge/Firefox) + comando bidirecional | `extensions/desapega-companion/{manifest.json,manifest.firefox.json,background.js,content.js,popup.html,popup.js}`, `scripts/register-extension-host.ps1` | **Implementada** · **Testada em Chromium real (`430/430` suíte integral)** · Homologação comercial em contas reais pendente |
| Native Messaging Host (protocolo stdio 4-byte uint32 LE) + Bridge | `src/integrations/native-messaging-host.mjs`, `src/integrations/extension-bridge.js` | **Implementada** · **Testada com processo filho real + sidecar** |
| Central de Eventos Unificada (`EventHub` — 8 fontes autorizadas) | `src/core/event-hub.js`, rotas `/api/events/hub` e `/api/events/ingest` | **Implementada** · **Testada (dedup SQLite, redação, circuit breaker por fonte)** |
| Mobile Companion Gateway + Email Intake Parser + Desktop Assist | `src/channels/mobile-companion.js`, `src/channels/email-intake.js`, `src/automation/desktop-assist.js` | **Implementada** · **Testada em API HTTP real** |
| Orquestrador de Failover Multi-Transporte Independente (6 grupos) | `src/automation/transport-failover.js`, rotas `/api/cooperative/transports` e `/api/cooperative/methods` | **Implementada** · **Testada e integrada no worker** |
| Interoperabilidade Puppeteer Replay ↔ Skill IR v2 | `src/browser/skill-compiler.js` | **Implementada** · **Testada** |
| Respostas naturais multi-turno com guardas comerciais | `src/sales/buyer-reply.js` (`renderNaturalBuyerReply`) | **Implementada** · **Testada** |
| Jornada comercial real em contas OLX/Facebook (`C01`–`C06`) | Fluxo completo pronto no núcleo | **Dependente de autorização externa / contas e produto reais** |
