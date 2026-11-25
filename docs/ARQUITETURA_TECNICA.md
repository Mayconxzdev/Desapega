# Arquitetura Técnica — Desapega Hybrid

Este documento descreve a arquitetura implementada no repositório `desapega` (candidata de desenvolvimento `0.2.1`, registrada em `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `frontend/package.json` e `package.json`). A candidata não está publicada; consulte `quality/LOCAL_AGENT_HANDOFF.md` para seu estado de homologação.

---

## 1. Visão Geral da Stack

| Camada | Tecnologia Implementada | Arquivos Principais |
|---|---|---|
| **Shell Desktop** | Tauri v2 (Rust) com System Tray, Single Instance e controle de ciclo de vida | `src-tauri/src/lib.rs`, `src-tauri/src/main.rs`, `src-tauri/tauri.conf.json` |
| **Interface Web (UI)** | React + Vite + Lucide Icons (servida pelo sidecar em `127.0.0.1:4177`) | `frontend/src/App.jsx`, `frontend/src/api.js`, `frontend/src/components/*`, `frontend/src/views/*` |
| **Backend Sidecar** | Node.js 22+ ESM (`node:http`, `node:sqlite`) empacotado via `esbuild` | `src/server.js`, `src/config.js`, `src/worker.js` |
| **Persistência Local** | SQLite nativo do Node.js 22 (`node:sqlite` / `DatabaseSync`, modo WAL + FK) | `src/store.js` |
| **Criptografia de Sessões** | Windows DPAPI (`@primno/dpapi`, escopo `CurrentUser`) com fallback AES-256-GCM | `src/security.js` |
| **Mensageria (WhatsApp / Telegram)** | `@whiskeysockets/baileys` (`useSqliteAuthState` criptografado) e Bot API Telegram opcional | `src/channels/whatsapp.js`, `src/channels/telegram.js` |
| **Automação Web & Ensino** | Playwright (`HybridAutomationEngine`) + Teach Studio (gravação, parametrização, dry-run, rollback) | `src/automation/router.js`, `src/browser/teach-service.js`, `src/browser/replay.js`, `src/browser/recorder-script.js` |
| **Adaptadores de Marketplace** | `MarketplaceAdapter` para `olx`, `facebook` e `lab` com gates de segurança | `src/platforms/adapters.js`, `src/platforms/registry.js` |
| **Inteligência Artificial & Vendas** | Roteador adaptativo (`ollama`, `lmstudio`, `gemini`, `openai`, `anthropic`, `deterministic`) + NLP pt-BR + Motor de Negociação | `src/ai/router.js`, `src/sales/nlp.js`, `src/sales/negotiation.js`, `src/policy.js` |
| **Empacotamento Windows** | Bundle sidecar ESM + `node.exe` portátil + NSIS (`Desapega-Setup.exe`) | `scripts/build-sidecar.mjs`, `scripts/build-installer.ps1` |

---

## 2. Shell Desktop Tauri v2 (`src-tauri/`)

O binário nativo em Rust (`src-tauri/src/lib.rs`) atua como hospedeiro da aplicação no Windows:

- **Instância única:** usa `tauri_plugin_single_instance` para focar a janela existente caso o usuário tente abrir uma segunda instância.
- **Gerenciamento do Sidecar (`spawn_sidecar` / `kill_sidecar`):**
  - Em modo empacotado, resolve `sidecar/node.exe` e `sidecar/server.mjs` dentro de `resource_dir`. Em desenvolvimento, faz fallback para `node` + `src/server.js`.
  - Injeta `DESAPEGA_PACKAGED=1`, `DESAPEGA_DATA_DIR=%LOCALAPPDATA%\Desapega` e `DESAPEGA_PORT=4177`, iniciando o processo com `CREATE_NO_WINDOW` (`0x08000000`).
  - `wait_and_navigate` aguarda a porta `127.0.0.1:4177` responder via TCP antes de navegar a WebView.
  - No evento `RunEvent::Exit` e na ação `Sair` da bandeja, `kill_sidecar` executa `taskkill /F /T /PID` no Windows para encerrar toda a árvore de processos e evitar arquivos bloqueados em atualizações/desinstalações.
- **Bandeja do Sistema (`TrayIconBuilder`):**
  - Ao fechar a janela (`WindowEvent::CloseRequested`), `window.hide()` + `api.prevent_close()` mantêm o app ativo em segundo plano.
  - Menu da bandeja: **Abrir Desapega** (`open`), **Pausar / Retomar automação** (`toggle_pause` emitindo `tray-toggle-pause`) e **Sair** (`quit`).
- **Autostart Windows:** comandos Tauri `get_autostart` e `set_autostart` manipulam `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` (`Desapega`).

---

## 3. Servidor Local, Portabilidade e Segurança (`src/config.js`, `src/server.js`, `src/security.js`)

- **Bind restrito:** `src/server.js` escuta exclusivamente em `127.0.0.1` (porta padrão `4177`), valida cabeçalhos `Host`/`Origin` e exige cookie de sessão local (`HttpOnly; SameSite=Strict`) gerado aleatoriamente por execução.
- **Resolução de diretórios (`resolveDataDir` / `getAppPaths`):**
  - Quando `DESAPEGA_PACKAGED=1` (ou executando de diretórios instalados no Windows), o diretório de dados padrão é `%LOCALAPPDATA%\Desapega`.
  - Estrutura gerada dentro de `dataDir`:
    - `desapega.sqlite` — banco principal
    - `uploads/` — imagens JPG/PNG/WEBP enviadas pelo usuário ou recebidas via WhatsApp
    - `backups/` — arquivos de backup exportados (`src/backup.js`, com manifesto SHA-256 e exclusão de credenciais/sessões)
    - `logs/` — logs operacionais
    - `sessions/` — perfis persistentes de navegador por plataforma
    - `evidence/` — capturas de tela e traces de falha do Playwright
    - `desapega.lock` — lockfile com PID (`acquireInstanceLock`) para impedir corrupção por múltiplas instâncias no mesmo diretório
- **Proteção de segredos (`src/security.js`):**
  - `encryptSecret` / `decryptSecret` utilizam Windows DPAPI (`@primno/dpapi` com escopo `CurrentUser`, prefixo `dpapi:v1:`) quando em Windows.
  - Em ambientes sem DPAPI ou testes isolados, utilizam fallback AES-256-GCM (`local:v1:`) com chave em `.local-key` ou `DESAPEGA_SECRET_KEY`.
  - `redactSecrets` mascara chaves como `cookie`, `token`, `password`, `encrypted_session`, `pairing_code` e `private_key` em logs e auditoria.

---

## 4. Persistência SQLite (`src/store.js`)

Utiliza `DatabaseSync` do módulo nativo `node:sqlite` com `PRAGMA journal_mode=WAL` e `PRAGMA foreign_keys=ON`. Schema versionado via `schema_migrations` (versão atual: `3`):

- **Schema v1:** `products`, `listings` (com `UNIQUE(product_id, platform)`), `jobs` (`idempotency_key` único), `skills` (versionadas, iniciam como `draft`), `teach_runs`, `audit`, `settings`.
- **Schema v2:**
  - `accounts` — contas conectadas por plataforma (`platform` único, `encrypted_session`, `capabilities_json`).
  - `conversations` & `messages` — inbox unificada com deduplicação por `(platform, external_id)` e `(conversation_id, external_id)`.
  - `approvals` — fila de aprovações humanas (descontos, fechamento de venda, resolução de desafio).
  - `evidence` — registro de screenshots/traces gerados durante automação.
  - `whatsapp_auth` — chaves e credenciais do Baileys armazenadas criptografadas (em vez de arquivos soltos no disco).
  - `backups` — manifesto de backups locais com hash, tamanho e indicador de inclusão de sessões.
- **Schema v3:** adiciona `settings.value_type`; `operations` registra operações duráveis e idempotentes; `capabilities` separa disponibilidade técnica de permissão por ação; `outbox` mantém envios pendentes com chave de idempotência e estado persistente.

---

## 5. Canais de Mensageria, NLP e Negociação (`src/channels/`, `src/sales/`, `src/policy.js`)

- **WhatsApp (`src/channels/whatsapp.js`):**
  - Baseado em `@whiskeysockets/baileys` (`^6.7.24`).
  - Implementa `useSqliteAuthState(store, security)` para persistir credenciais criptografadas na tabela `whatsapp_auth`.
  - Suporta pareamento por **QR Code** (via `qrcode`) e **código de pareamento** por telefone.
  - Trata `fromMe` com conjunto `sentMessageIds` para evitar loops de auto-resposta, suportando comandos no próprio chat quando `dedicatedMode: false`.
  - Normaliza JIDs `@lid` vs `@s.whatsapp.net` (`resolveSenderJid`) e telefones brasileiros (`normalizePhone`, `isSamePhone` com tolerância ao 9º dígito).
  - Faz *debounce* de mensagens e fotos consecutivas (`debounceMs`) para agrupar múltiplas mídias e legenda em um único comando do vendedor, além de `hasSavedSession()` / `autoRestoreIfSaved()` na inicialização do servidor.
- **Telegram (`src/channels/telegram.js`):** desabilitado por padrão; suporte opcional via token + `chat_id` com long-polling.
- **Processamento de comandos (`src/sales/nlp.js`):**
  - `SalesNlpProcessor` agrupa fotos enviadas em janela de TTL (`photoTtlMs`) e interpreta intenções em português (`publish_product`, `check_offers`, `check_good_proposals`, `check_status`, `accept_offer`, `reject_offer`, `offer_approved`, `offer_rejected`, `pause_listings`, `resume_listings`).
  - Respostas de aprovação do vendedor enfileiram `reply-buyer` (e `update-listing` no fechamento) no `Store`.
  - Extração determinística (`extractProductFields`, `parsePriceCents`) prioriza dados explícitos sem inventar especificações.
- **Worker e Orquestração em Runtime (`src/worker.js`, `src/server.js`):**
  - `WorkerQueue` executa em segundo plano os 5 tipos de tarefa (`prepare-listing`, `publish-listing`, `sync-inbox`, `reply-buyer`, `update-listing`) com recuperação pós-queda (`recoverOnStartup`), pausa/retomada persistente, verificação de portões granulares por operação/plataforma, pré-checagem anti-duplicidade e notificação ao vendedor via WhatsApp.
  - `src/server.js` conecta `WhatsAppChannel`, `SalesNlpProcessor`, `NegotiationEngine`, `WorkerQueue` e adaptadores em loop de execução e polling periódico de `sync-inbox`, encerrando timers de forma limpa no `close()`.
- **Negociação e Regras (`src/sales/negotiation.js`, `src/policy.js`):**
  - `canCommitLiveAction` bloqueia ações externas ao vivo enquanto os gates (`livePublishingEnabled`, `approved`, `validatedAdapter`, `complianceApproved`) não forem explicitamente satisfeitos.
  - A negociação nunca fecha venda nem concede desconto sem aprovação humana registrada em `approvals`.
  - Proteção contra *prompt injection* em mensagens recebidas de compradores.

---

## 6. Motor Híbrido de Automação, Teach Studio e Adaptadores (`src/automation/`, `src/browser/`, `src/platforms/`)

- **Roteador de Automação (`src/automation/router.js`):**
  - `HybridAutomationEngine` usa Playwright como executor determinístico primário, preferindo Chrome/Edge instalados no sistema (`detectInstalledBrowsers` em `src/diagnostics.js`) com fallback para Chromium embutido.
  - Roteamento explícito por tipo de problema: `selector_changed`, `dynamic_form`, `navigation_error`, `auth_challenge` e `modal_obstruction` — escalonando de seletor determinístico para observação semântica (árvore de acessibilidade/ARIA/labels), interpretação visual/IA opcional e gravação de seletores recuperados de volta em `skills`.
  - `SessionLock` garante exclusão mútua por plataforma (apenas um executor ativo por conta/sessão).
  - `detectSecurityChallenge` identifica CAPTCHA, 2FA, `checkpoint` ou bloqueios e transiciona imediatamente para intervenção humana assistida — **nunca** tenta burlar desafios.
  - Integra `context.tracing` e captura de evidências em caso de falha.
- **Teach Studio (`src/browser/teach-service.js`, `src/browser/replay.js`, `src/browser/recorder-script.js`):**
  - Grava ações semânticas omitindo conteúdo digitado e campos de senha.
  - Parametriza templates, permite edição de passos, execução em *dry-run*, versionamento e *rollback* de habilidades (`skills`).
  - Replay em plataformas reais interrompe antes do clique final de publicação.
- **Adaptadores (`src/platforms/adapters.js`, `src/platforms/registry.js`):**
  - `MarketplaceAdapter` isola regras e seletores para `olx`, `facebook` e `lab`.
  - `isAllowedUrl` valida domínios permitidos contra URLs similares/phishing.
  - Portões granulares por plataforma e por operação (`homologatedOperations` + `livePublishingEnabled: false` por padrão): apenas operações explicitamente homologadas e autorizadas executam ao vivo; operações restritas permanecem em modo assistido/rascunho.

---

## 7. Roteamento Adaptativo de IA (`src/ai/router.js`)

`selectAdaptiveMode` escolhe o provedor conforme hardware e chaves configuradas:
1. Se a máquina possui **menos de 8 GB de RAM** (`LOW_RAM_BYTES`), evita modelos locais pesados (`ollama` / `lmstudio`) para não travar o computador do usuário.
2. Em máquinas com >= 8 GB de RAM, faz sondagens locais de status. Pedidos de inventário, inferência e provisionamento no Ollama padrão usam somente o transporte de conexão verificada; o LM Studio permanece um endpoint local separado.
3. Utiliza chaves na nuvem configuradas e criptografadas (**Gemini**, **OpenAI** ou **Anthropic**) somente quando o proprietário habilitou `cloudOptIn`.
4. Sem IA local ou na nuvem, opera em modo **`deterministic`** (`deterministicChat`, `deterministicExtractJson`), com custo zero e comportamento previsível.

**Transporte do Ollama gerenciado:** `src/runtime/managed-http.js` usa um `http.Agent` assíncrono. Antes de entregar o socket ao agente HTTP, consulta o PID da ponta servidor para o 4-tuple TCP estabelecido via `src/runtime/windows-tcp-owner.js`. Inventário, pull, chat e visão usam o mesmo socket após a verificação; o agente não envia header ou corpo antes. Requests são limitadas a 12 MiB, headers a 16 KiB e respostas têm tetos por rota; compressão/redirecionamento são rejeitados. Os observers opcionais usam SDKs com transporte próprio e permanecem bloqueados até existir broker local verificável.

---

## 8. Pipeline de Build e Empacotamento Windows (`scripts/`)

1. **`npm --prefix frontend run build`**: compila a interface React/Vite em `frontend/dist`.
2. **`scripts/build-sidecar.mjs`**:
   - Empacota `src/server.js` em `src-tauri/sidecar/server.mjs` usando `esbuild` (`platform: 'node'`, `target: 'node22'`, `format: 'esm'`), mantendo `node:sqlite`, `playwright`, `@whiskeysockets/baileys`, `@primno/dpapi`, `qrcode`, etc. como externos.
   - Ajusta o caminho de `frontendDistRoot` no bundle para `./frontend/dist`.
   - Copia `frontend/dist`, `src/ui` (fallback), o binário `node.exe` portátil atual e `node_modules` de produção (excluindo `@tauri-apps`, `esbuild`, `@esbuild` e `.bin`).
3. **`scripts/build-installer.ps1`**:
   - Executa as etapas acima, configura toolchain `stable-x86_64-pc-windows-msvc`, MSVC `cl.exe`, Windows SDK `10.0.26100.0` e NSIS no `PATH`.
   - Executa `npx tauri build --target x86_64-pc-windows-msvc`, seleciona o NSIS com nome/versão internos exatos e cria um arquivo candidato único em `releases/`, sem sobrescrever candidatos anteriores; registra SHA-256 e estado Authenticode.
