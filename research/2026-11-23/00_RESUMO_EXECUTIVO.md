# 00 — Resumo Executivo — Pesquisa Técnica Independente (Desapega Hybrid)

**Data:** 2026-11-23  
**Escopo:** Auditoria completa somente leitura do repositório `Desapega Hybrid`, reprodução controlada dos 4 bugs reportados, PoCs isoladas em laboratório (WhatsApp, Browser, DOM mutado, Teach Studio, Hardware/IA) e avaliação de **57 repositórios/ferramentas** com matriz comparativa (`11_MATRIZ_REPOSITORIOS.csv`).

---

## 1. Diagnóstico do Estado Real do Projeto

O núcleo local do Desapega Hybrid é sólido (`45/45` testes unitários/locais passando em `31.0s`, `npm run doctor` OK, SQLite embutido, DPAPI no Windows, `WorkerQueue`, `policy.js` determinístico e empacotamento Tauri v2). **Entretanto, o fluxo ponta a ponta externo está bloqueado por 4 defeitos reais e lacunas de homologação:**

1. **WhatsApp (`it.trim is not a function`):** `Store.setSetting()` grava strings puras sem `JSON.stringify`, enquanto `Store.getSetting()` executa `JSON.parse()`. O telefone `'5511999999999'` retorna como **`number`**, quebrando `waSellerPhone.trim()` (`it.trim()`) em `SetupWizard.jsx`. O mesmo bug impede persistir `whatsapp_dedicated_mode = false` (`false !== 'false'`), e o polling do wizard ignora `'pairing_ready'`.
2. **OLX (`connected: true` sem login -> `session_expired`):** `PLATFORM_SELECTORS.olx.authIndicator` inclui `a[href*="/conta"]`, que já possui **`count = 3`** na homepage pública deslogada (`https://www.olx.com.br/`). `connectAccount('olx')` aprova na primeira iteração sem login; depois `checkSession('olx')` vai para `/anuncios` (URL desatualizada) e falha, além de descriptografar `restoredState` sem injetá-lo no Playwright.
3. **Facebook Marketplace (`ENOTFOUND` em `www.facebook.com`):** A interface `Ethernet` deste host usa DNS `127.0.0.1`, que resolve `www.olx.com.br` e `web.whatsapp.com` mas falha com `ENOTFOUND` para `www.facebook.com`. Trata-se de **impedimento externo de rede/DNS local**, corretamente classificado por `BrowserCapabilityManager.checkDns()`.
4. **Sessão & Adaptadores:** `browser-manager.js` não registra `context.on('close')` (fechamento manual pelo "X" trava `activeBrowsers`); `registry.js` tem URLs antigas da OLX (`/anuncios`, `/chat` em vez de `/perfil/meus-anuncios` e `chat.olx.com.br`); e `editListing`/`updateAvailability` em `adapters.js` são stubs sem ação real no Playwright.

---

## 2. Arquitetura Recomendada

- **Orquestrador Único Cooperativo** (rejeitando "5 modos isolados"): 1 única máquina de estados por sessão com `pageLease` exclusivo (`SessionLock` + `.desapega.lock` PID + `context.on('close')`), degradando na mesma aba: **Determinístico -> Modal/Nav Recovery -> Estratégia A (Semântica ARIA) -> Estratégia B (Layout/BoundingBox local ou VLM seletivo) -> HITL**.
- **WhatsApp (`Baileys` + `WhatsAppProvider` Contract):** Manter `@whiskeysockets/baileys` (~111.5 MiB RSS medido vs 400+ MB do Puppeteer), corrigindo `sock.user.lid` (gap confirmado no lab: `caseB_lidWithoutAltDropped: true`), delay antes de `requestPairingCode` (`428`), teto em `515`, e lock exclusivo de **1 único provedor ativo por conta**.
- **Navegador (`launchPersistentContext`):** Manter como padrão primário (+157.17 MB Private / +408.61 MB WorkingSet por contexto no Windows; 0 processos órfãos após `close()`), evitando `connectOverCDP` como padrão por restrições do Chrome 136+ e *version skew*.
- **Teach Studio IR v2:** Compilar gravações com *coalescing* de eventos (18 brutos -> 5 lógicos no lab), suporte a `div`/`span` clicáveis e persistência de versões (`skill_versions`) em SQLite.
- **IA Roteada por Tarefa:** `src/policy.js` 100% determinístico para preços/regras; regex/templates primeiro; `AiRouter` por `taskType` (`extract`, `chat`, `vision`, `dom_recovery`) com checagem de `os.freemem() >= 4 GB`, `ollama serve` (contornando falha de UI do tray app em RDP) e suporte a nuvem (`gpt-4o-mini` / `gemini-2.5-flash` / `Groq`, < US$ 0,001/anúncio estimado).

---

## 3. Decisões sobre Repositórios e Ferramentas (`11_MATRIZ_REPOSITORIOS.csv`)

Dos **57** repositórios/ferramentas/skills auditados:
- **Adotar agora (7):** `WhiskeySockets/Baileys`, `microsoft/playwright`, `ollama/ollama`, `lmstudio-ai/lmstudio`, `obra/superpowers@systematic-debugging`, `anthropics/skills@webapp-testing`, `nodnarbnitram/claude-code-extensions@tauri-v2`.
- **Testar em laboratório (3):** `microsoft/playwright-cli` (apenas perfil isolado), `nut-tree/nut.js` (apenas fallback Win32 extremo), `ggml-org/llama.cpp` (`llama-server`).
- **Usar como referência (21):** Ex.: `andresayac/botmesh` (Provider Contract), `obirimensah05/whatsapp-bridge` (aliasing `@lid`), `OpenAdaptAI/OpenAdapt` e `puppeteer/replay` (IR v2), `noobsplzwin/marketplace-lister-mcp` (revisão em 2 estágios), `Scratchycarl/Facebook-Marketplace-AI-Auto-Reply` (fila de inbox + HITL), `ViniciusRossmann/olx-br` (API oficial OLX Brasil PRO futura), `web-infra-dev/midscene` e `browserbase/stagehand` (apenas inspiração de fallback seletivo).
- **Descartar (26):** Repos inexistentes/privados (`LimaBrunno/olx-bot`, `Stathsh/sell-hub-public`, `Gunnerhillin/FBOT`, etc.), scrapers *buyer-side*, incompatíveis por região (`Pawikoski/olx-api-wrapper`), licenças copyleft incompatíveis (`GPL-3.0`/`AGPL`: `GeorgiKeranov`, `Automa`, `Ui.Vision`), `browser-use` (Python + LLM contínuo), e skills de risco (`pasky/chrome-cdp-skill`, `browserbase/skills`).

---

## 4. Prioridade de Execução (`13_PLANO_DE_IMPLEMENTACAO.md`)

1. **Fase 1 (Imediata):** Corrigir os 4 bugs reais (`Store.getSetting`/`it.trim` + `dedicatedMode` + `SettingsView` `accountLabel`; OLX `authIndicator` + `registry.js` + `checkSession`; `context.on('close')` + `.desapega.lock`; UX de bloqueio DNS no Facebook).
2. **Fase 2:** Endurecer Baileys (`ownLid`, fallback `@lid` em 3 camadas, delay `428`, teto `515`) e extrair `WhatsAppProvider`.
3. **Fase 3:** Unificar `HybridAutomationEngine` (Estratégia B local), evoluir Teach Studio (coalescing + `skill_versions` em SQLite) e `AiRouter` por `taskType`.
4. **Fase 4:** Substituir stubs de `adapters.js` (`listListings`, `editListing`, `updateAvailability`, `readInbox`, `sendMessage` com HITL), endurecer empacotamento Tauri v2/NSIS (`vswhere`, poda de `node_modules`, `embedBootstrapper`, porta dinâmica, `tauri-plugin-updater` + `kill_sidecar`, teste em `.wsb`) e homologar o ciclo completo WhatsApp -> Venda.

---

## 5. Índice Completo do Pacote (`research/2026-11-23/`)

- `00_RESUMO_EXECUTIVO.md` — Síntese executiva
- `01_AUDITORIA_CODIGO_ATUAL.md` — Auditoria de código e reprodução dos 4 bugs
- `02_WHATSAPP_SELF_CHAT.md` — WhatsApp, Self-Chat, Baileys e PoC
- `03_NAVEGADORES_E_SESSOES.md` — Motores de navegador, sessões e medição de RAM
- `04_AUTOMACAO_HIBRIDA.md` — Orquestrador cooperativo e PoC DOM mutado
- `05_TEACH_STUDIO.md` — Ensino por demonstração, IR v2 e PoC replay
- `06_OLX_BRASIL.md` — OLX Brasil PF vs PRO e auditoria de `adapters.js`
- `07_FACEBOOK_MARKETPLACE.md` — Facebook Marketplace, React/Lexical e HITL
- `08_INSTALADOR_E_AUTORECUPERACAO.md` — Tauri v2, NSIS, updater e Clean-VM (`.wsb`)
- `09_IA_E_DESEMPENHO.md` — Hardware medido, IA local vs nuvem e roteamento
- `10_SKILLS_E_FERRAMENTAS.md` — Auditoria `skills.sh` e supply-chain
- `11_MATRIZ_REPOSITORIOS.csv` — Matriz completa (57 itens × 19 colunas)
- `12_COMPARACAO_DE_ARQUITETURAS.md` — Comparação arquitetural nos 4 eixos
- `13_PLANO_DE_IMPLEMENTACAO.md` — Plano passo a passo priorizado
- `14_RISCOS_E_LICENCAS.md` — Licenças, anti-ban, DPAPI e empacotamento
- `15_EVIDENCIAS_DE_TESTES.md` — Evidências consolidadas (Medido vs Alegado vs Hipótese)
- `16_REVISAO_CRITICA_INDEPENDENTE.md` — Revisão crítica independente
- `MANIFEST.json` — Inventário com `bytes` e `sha256`
