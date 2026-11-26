# Auditoria Integral dos 17 Repositórios GitHub (25/11/2026)

Auditoria realizada diretamente via GitHub API (`gh api`) sobre metadados, licenças SPDX, datas de manutenção, árvores de arquivos e código-fonte real. Nenhuma integração foi promovida apenas pelo README ou popularidade.

## 1. Integrações específicas de marketplace (7 repositórios)

| Repositório | Licença | Linguagem / Último Push | Mecanismo real no código-fonte | Decisão | Estado no Desapega |
|---|---|---|---|---|---|
| `LimaBrunno/olx-bot` | **NONE** (direitos reservados) | Python · 2026-04-10 | `streamlit` + `playwright-stealth` + scraping em massa (até 300/dia, 9 abas) focado em prospecção | **REJEITADO** (sem licença + stealth anti-bot + scraping) | Indisponível / não adotado |
| `opsec-bot/facebook-mcp` | **NONE** (direitos reservados) | JS · 2026-11-02 | MCP experimental pessoal em branch `claude/marketplace-mcp`, sem licença nem garantias | **REJEITADO** (sem licença) | Indisponível / não adotado |
| `noobsplzwin/marketplace-lister-mcp` | **MIT** | TypeScript · 2026-08-24 | MCP Playwright para `/marketplace/create/item` + agrupamento temporal de fotos (`secondsAfterPrevious`) | **ADAPTADO (lab + padrão)** | Cliente MCP testado em lab (`src/integrations/local-mcp.js`); não homologado comercialmente |
| `Stathsh/sell-hub-public` | **MIT** | TypeScript · 2026-09-24 | Next.js/Docker + `fb-worker/post.mjs` usando Playwright `getByLabel`, `role="option"` e **`role="menuitem"`** | **ADAPTADO (padrão DOM)** | Suporte a `role="menuitem"` incorporado ao `src/browser/target-verifier.js`; stack Next/Docker rejeitado |
| `ad449/facebook-marketplace-extensions` | **NONE** (direitos reservados) | JS · 2026-10-08 | Coleção de 5 extensões Chrome soltas sem licença, sem testes e sem controle de versão | **REJEITADO** (sem licença + risco de segurança) | Indisponível / não adotado |
| `matthewmiglio/openclaw-facebook-marketplace` | **NONE** (direitos reservados) | Python · 2026-10-27 | Agente **comprador** (busca e pontua anúncios para comprar), sem licença | **REJEITADO** (sem licença + escopo oposto) | Indisponível / não adotado |
| `Waldisurfer/olx-automation` | **MIT** | Vue/TS/Postgres · 2026-06-16 | **OLX.pl (Polônia)** usando OAuth 2.0 Partner API oficial + Claude API + Cheerio | **REFERÊNCIA** (região/stack incompatíveis) | Confirma arquitetura OAuth oficial já presente em `src/platforms/olx-official-client.js` |

## 2. Capacidades complementares (10 repositórios)

| Repositório | Licença | Linguagem / Último Push | Auditoria técnica real | Decisão | Estado no Desapega |
|---|---|---|---|---|---|
| `microsoft/playwright` | Apache-2.0 | TS · 2026-11-26 | Executor determinístico principal, contextos persistentes, File Chooser, trace | **ADOTADA** | Implementada e testada (homologação comercial externa pendente) |
| `browserbase/stagehand` | MIT | TS · 2026-11-25 | `4.4.0` instalado em `%LOCALAPPDATA%\Desapega\external-observers\stagehand` (`0` vulns) com broker local | **ADOTADA (lab)** | Implementada e testada em lab (aguarda IA visual homologada) |
| `web-infra-dev/midscene` | MIT | TS · 2026-11-25 | `1.18.2` apresentou 13 vulnerabilidades na árvore original e 0/1 no smoke multimodal Ollama | **BLOQUEADA EM PRODUÇÃO** | Indisponível em produção até correção upstream |
| `browser-use/browser-use` | MIT | Python · 2026-11-26 | `1.0.8` reprovado em auditoria (48 vulnerabilidades Pillow/pip) e conflito de constraints | **REJEITADA EM PRODUÇÃO** | Indisponível em produção |
| `microsoft/playwright-mcp` | Apache-2.0 | TS · 2026-11-18 | MCP oficial para dev/diagnóstico; redundante para vendedor final (já há `agent-browser 0.44.0` + CDP) | **REFERÊNCIA DEV** | Não embarcado no app final |
| `lavague-ai/LaVague` | Apache-2.0 | Python · **2025-01-21** | Inativo há ~22 meses, stack Python/Selenium pesado | **REJEITADA** (descontinuado) | Não adotada |
| `rrweb-io/rrweb` | MIT | TS · 2026-11-25 | Gravação DOM; sobrepõe Playwright `context.tracing` com risco adicional de injeção em sites externos | **REFERÊNCIA** | Substituído por Playwright Trace + redação |
| `statelyai/xstate` | **MIT** | TS/ESM · 2026-11-26 | `0` vulns em `npm audit --omit=dev`; máquina de estados formal com garantia de invariante pós-commit | **ADOTADA E INTEGRADA** | Implementada e testada em `src/core/operation-state-machine.js` + `src/worker.js` |
| `sindresorhus/p-queue` | **MIT** | TS/ESM · 2026-10-16 | Zero dependências, `0` vulns; fila com prioridade e `concurrency: 1` por plataforma | **ADOTADA E INTEGRADA** | Implementada e testada em `src/worker.js` (`WorkerQueue`) |
| `temporalio/sdk-typescript` | MIT | TS · 2026-11-26 | Exige servidor Temporal/Docker/DB externo — incompatível com app desktop pessoal leve | **REFERÊNCIA CONCEITUAL** | Conceitos (outbox, leases, fencing, reconciliação) nativos no SQLite WAL + `WorkerQueue` |

## 3. Mapa de dependências compartilhadas (sem falsa redundância)

| Grupo de dependência (`dependencyGroup`) | Componentes que compartilham o mesmo ponto de falha | Independência real |
|---|---|---|
| `chromium-cdp` | Playwright, CDP, Agent Browser `0.44.0`, Stagehand `4.4.0`, extensão própria | **Não são redundantes entre si** quando há crash do Chromium ou bloqueio WAF na porta de entrada; bulkheads isolam por grupo |
| `chromium-dom` | DOM Testing Library, Bounded Form Observer, Adaptive DOM Signature | Independentes de IA/LLM (zero inferência), mas dependem de página carregada no Chromium |
| `windows-uia` | FlaUI `5.0.0` (self-contained), Win32 UI Automation | Independentes do DOM para diálogos nativos do Windows |
| `local-llm` | Ollama local (11 modelos compactos), LM Studio, llama.cpp | Fallback automático para motor determinístico (`0` dependência de IA) |
| `channels` | WhatsApp (Baileys) ↔ Telegram Bot API | **Redundância real independente** (protocolos e servidores distintos) |
| `marketplace-transport` | Browser-first (Facebook / OLX) ↔ API oficial OLX (`olx-official-client.js`) | **Redundância real independente** apenas quando houver credencial oficial OAuth da OLX |
