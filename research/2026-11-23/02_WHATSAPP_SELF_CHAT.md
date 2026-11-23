# Pesquisa Técnica: WhatsApp & Self-Chat ("Você" / Note to Self) — Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Avaliação de repositórios de referência, análise crítica de [`src/channels/whatsapp.js`](file:///C:/Users/Projeto3/Desktop/MIND/desapega/src/channels/whatsapp.js), comparação arquitetural (Baileys vs alternativas, QR vs Pairing Code, Self-Chat vs Número Dedicado, contrato de provedor) e PoC isolada em laboratório.

---

## 1. Repositórios Investigados (Verificados via `search_web`)

> Nota: Apenas URLs, licenças, métricas e comportamentos observados diretamente nas buscas foram registrados. Repositórios ausentes do índice público são sinalizados explicitamente.

| Repositório | Status no Índice | Stack / Base | Licença | Stars (aprox.) | Achados Principais para Self-Chat & Ponte |
| :--- | :--- | :--- | :--- | :--- | :--- |
| [`WhiskeySockets/Baileys`](https://github.com/WhiskeySockets/Baileys) | Ativo (v6.7.x / v7.0.0-rc14) | Node.js / TypeScript (WebSocket multi-device) | MIT | ~11.7k | Base atual do Desapega (`^6.7.24` no `package.json`). Sem browser headless. Ciclo v7.0.0-rc em andamento; mudanças críticas em `@lid`, `lidMapping` e `requestPairingCode`. |
| [`andresayac/botmesh`](https://github.com/andresayac/botmesh) | Ativo | TypeScript + Baileys (multi-canal) | MIT | ~117 | Framework multi-canal (WhatsApp via Baileys, Telegram, Discord, etc.) que abstrai handlers de conversa em contrato único — boa referência para **Provider Contract**. |
| [`dngda/self-bot`](https://github.com/dngda/self-bot) | Ativo | TypeScript + Baileys + SQLite | Não especificada na raiz | ~27 | Self-bot focado exclusivamente em responder às próprias mensagens (`fromMe` / self-chat), com persistência SQLite e manipulação de mídia. |
| [`obirimensah05/whatsapp-bridge`](https://github.com/obirimensah05/whatsapp-bridge) *(ref. `xbirimensah/whatsapp-bridge`)* | Ativo | TypeScript + Baileys + Fastify + SQLite + MCP SDK | N/D (open-source) | N/D | Ponte self-hosted com pairing code, backfill de histórico, SQLite local e **aliasing automático de contato/`@lid`**. |
| [`aifunmobi/pi_whatsapp_setup`](https://github.com/aifunmobi/pi_whatsapp_setup) | Ativo | Node.js / Baileys | MIT | N/D | Ponte local conectando conta pessoal (QR ou pairing code) a agente CLI (`pi`), com allowlist de remetentes, comandos de restart e templates de serviço. |
| [`anzmage/whatsapp-ai-bot`](https://github.com/anzmage/whatsapp-ai-bot) | Ativo | Node.js + Baileys | MIT | 0–10 | Assistente pessoal com fallback de LLMs e padrão **"owner-first"** (delay antes de responder para permitir que o dono responda manualmente). |
| [`rocker1166/talky`](https://github.com/rocker1166/talky) | Encontrado | Local-first WhatsApp AI agent | N/D | N/D | Agente pessoal local-first para WhatsApp com foco em entrada de texto/voz e execução local. |
| `atakhadiviom/openbot-whatsapp-bridge` | Não encontrado no índice público | — | — | — | Usuário `atakhadiviom` existe no GitHub (ex.: `DNSTT-SSH-Panel`), mas o repo exato não apareceu (pode estar privado/removido). Equivalente comunitário próximo: `different-ai/owpenbot`. |
| `kosiXD/whatsapp_bot_joel` | Não encontrado no índice público | — | — | — | Caminho exato ausente do índice (privado/renomeado). Projetos equivalentes encontrados: `joeljamestech/JOEL-MD` / `JOEL-XMD` (bots multi-device Node.js). |

### Ecossistema Adicional (2025–2026): `whatsmeow`, `wppconnect`, `whatsapp-web.js`
- **`tulir/whatsmeow` (Go, MPL-2.0):** Usa `AddressingMode`, `SenderAlt`/`RecipientAlt` para lidar com `@lid`. Consumo de memória menor que Puppeteer, mas exige binário Go + IPC (ex.: `whatsmeow-node`) para integrar ao Node.js, adicionando complexidade de distribuição no Windows.
- **`pedroslopez/whatsapp-web.js` (Node + Puppeteer):** Para self-chat (`fromMe`), requer escutar `message_create` em vez de `message`. Sofre com alto uso de RAM (Chromium) e issues recentes (`#3604`, `#3919`) onde `getChat()` retorna `@lid` em vez de `@c.us` ("Error: No LID for user").
- **`wppconnect-team/wppconnect` (Node + Puppeteer):** Relatos em `wppconnect-server` (`#2428`, `#2510`) de mensagens enviadas para `@lid` ficarem presas em estado `pending`.

---

## 2. Issues Críticas de Protocolo (2025–2026)

1. **`@lid` vs `@s.whatsapp.net` e o Bug do Evento Fantasma `lid-mapping.update`:**
   - Issues no `WhiskeySockets/Baileys` (`#2263`, `#1768`, `#2414`) documentam que `lid-mapping.update` frequentemente **não dispara** ou não expõe o mapeamento a tempo.
   - A prática recomendada pela comunidade (Issue `#2414`) é um **fallback em 3 camadas**: (1) checar regex de telefone (`^\d+@`), (2) consultar cache local de contatos (`store.contacts`), (3) ler mapeamentos persistidos (`lid-mapping-*`) salvos no estado de autenticação.
2. **Códigos de Desconexão (`401`, `408`, `428`, `515`):**
   - `428 Precondition Required`: ocorre com frequência ao chamar `sock.requestPairingCode()` imediatamente após `makeWASocket` antes do WebSocket estabilizar (comunidade recomenda aguardar ~3000–5000 ms ou garantir socket aberto).
   - `515 Stream Restart`: esperado logo após escanear QR ou inserir pairing code; **não é `loggedOut`** — exige recriar o socket preservando as credenciais recém-gravadas.
   - `408 Timed Out`: perda de heartbeat/rede; reconectar com backoff exponencial.
   - `401 Unauthorized / loggedOut`: sessão revogada no aparelho; exige backup/limpeza do estado de autenticação e novo pareamento.
3. **`TypeError: it.trim is not a function`:**
   - Ocorre quando wrapper ou input de telefone passa `number`, `undefined`, `null` ou objeto para `.trim()` em vez de `string` sanitizada (`String(input || '').trim().replace(/\D/g, '')`).

---

## 3. Auditoria Crítica de [`src/channels/whatsapp.js`](file:///C:/Users/Projeto3/Desktop/MIND/desapega/src/channels/whatsapp.js)

A implementação atual (`904` linhas, `@whiskeysockets/baileys@^6.7.24`) já possui **excelentes fundamentos**:
- **Persistência cifrada com DPAPI em SQLite** (`useSqliteAuthState`, linhas 130–212) em vez de `useMultiFileAuthState` em texto claro.
- **Anti-loop `sentMessageIds`** (linhas 398, 754–756, 885–889) com janela FIFO de 500 IDs.
- **Debounce de fotos consecutivas e texto** (`debounceBuckets`, linhas 809–835) agrupando múltiplas mídias e legendas em um único payload.
- **RateLimiter** (linhas 233–261) com intervalo mínimo (`800 ms`) e teto por minuto (`20/min`).
- **Normalização defensiva de entrada** (`normalizePhone`, `phoneToJid`, linhas 21–43) usando `String(...)`, prevenindo `it.trim is not a function`.

### Lacunas Reais Identificadas (Reproduzidas no Lab)
1. **Gap crítico em Self-Chat `@lid` sem `remoteJidAlt` (linhas 636–638 e 758–769):**
   - Na abertura da conexão (`connection === 'open'`), `WhatsAppChannel` extrai apenas `this.connectedPhone` de `sock.user?.id`, **ignorando `sock.user?.lid`**.
   - Se uma mensagem de self-chat (`fromMe: true`) chegar com `remoteJid` no formato `@lid` sem `remoteJidAlt` e `lidMapping.getPNForLID()` retornar `null`, `senderPhone` vira os dígitos do LID e `isSelfChat` retorna `false` — **a mensagem do usuário é descartada silenciosamente**.
2. **`requestPairingCode` imediato em `connection === 'connecting'` (linhas 593–602):**
   - Chama `sock.requestPairingCode(targetDigits)` assim que `connection === 'connecting'` ou `qr` é emitido, sem atraso de estabilização. Em redes instáveis ou Baileys 6.7.x, isso aumenta o risco de `428 Precondition Required`.
3. **Loop potencial de `515` (`restartRequired`, linhas 665–668):**
   - `515` agenda `this.connect({ mode: 'qr' })` em `300 ms` **sem incrementar `reconnectAttempts`**. Se o servidor retornar `515` repetidamente, o processo entra em loop infinito de reconexão.
4. **Chave de debounce (`bucketKey = basePayload.from`, linha 809):**
   - Se duas mensagens seguidas do mesmo chat alternarem entre `@s.whatsapp.net` e `@lid` (por falta de `remoteJidAlt` em uma delas), cairão em buckets diferentes.
5. **Reconexão pós-`515` força `mode: 'qr'` (linhas 667, 673):**
   - Se o usuário iniciou via `pairing`, o restart `515` chama `connect({ mode: 'qr' })`. Como `creds` já estão registradas parcial ou totalmente, funciona na maioria dos casos, mas perde o contexto do modo original caso falhe antes de registrar.

---

## 4. Comparação Arquitetural e Decisões

| Dimensão | Opção A | Opção B | Recomendação para Desapega Hybrid |
| :--- | :--- | :--- | :--- |
| **Pareamento** | **QR Code** (padrão desktop) | **Pairing Code** (8 dígitos via telefone) | Suportar **ambos**, com QR como padrão e Pairing Code com **delay de estabilização (2–3s)** e validação estrita de string numérica. |
| **Topologia de Chat** | **Self-Chat ("Você")** (`dedicatedMode=false`, `fromMe=true` para próprio JID/LID) | **Número Dedicado** (`dedicatedMode=true`, `authorizedSellerPhone`) | Suportar **ambos**, mas corrigir `sock.user.lid` + fallback local de LIDs para que o Self-Chat ("Você") não perca mensagens `@lid`. |
| **Anti-loop** | Apenas `if (fromMe) return` | `sentMessageIds` + verificação estrita `isSelfChat` | Manter `sentMessageIds` (com persistência opcional em reinício rápido) + `isSelfChat` comparando PN **e** `ownLid`. |
| **Sessão Persistente** | `useMultiFileAuthState` (JSONs soltos) | SQLite + DPAPI (`useSqliteAuthState`) | Manter **SQLite + DPAPI** (superior em segurança no Windows e atomicidade). |
| **Compatibilidade Windows** | **Baileys** (Node puro, WebSocket) | `whatsapp-web.js` / `wppconnect` (Chromium) ou `whatsmeow` (Go+IPC) | Manter **Baileys** como engine principal (~37–117 MB RAM vs 400+ MB do Chromium; zero binário Go extra). |
| **Risco de Ban / Privacidade** | Envios em rajada / automação comercial | RateLimiter + `markOnlineOnConnect: false` + uso pessoal/assistido | Manter `RateLimiter`, `syncFullHistory: false`, `markOnlineOnConnect: false` e nunca rodar dois conectores na mesma conta. |

### Adoção de Contrato de Provedor (Provider Contract)
**Sim — recomendado adotar um `WhatsAppProvider` (interface/contrato fino)** desacoplando `WhatsAppChannel` da implementação concreta do socket (`BaileysProvider` hoje; `WhatsmeowBridgeProvider` ou `CloudApiProvider` no futuro), inspirando-se no padrão de `andresayac/botmesh`.
- **Regra operacional obrigatória:** Apenas **1 provedor ativo por vez** (lock exclusivo no Store/runtime) — nunca executar Baileys e outro conector simultaneamente na mesma conta para evitar `440 connectionReplaced` e risco de banimento.

---

## 5. Evidências da PoC Isolada em Laboratório

**Local:** `%TEMP%\desapega-lab-2026-11-23\whatsapp-lab\lab.mjs`  
**Runtime:** Node.js `v22.22.0` (`win32`), mocks sintéticos importando `src/channels/whatsapp.js` em modo somente leitura (nenhuma conta real conectada, nenhuma mensagem externa enviada).

### Resultados Exatos Observados
1. **Self-chat `fromMe` + `@lid` + anti-loop (`sentMessageIds`):**
   - `caseA_lidWithAltAccepted`: `true` (`USER_MSG_1` com `remoteJidAlt` aceita).
   - `caseB_lidWithoutAltDropped`: `true` (**confirmado bug**: `USER_MSG_2_NO_ALT` com `@lid` sem `remoteJidAlt` e sem `lidMapping` foi **descartada** porque `sock.user.lid` não é comparado).
   - `caseC_lidViaMappingAccepted`: `true` (`USER_MSG_3_LIDMAP` resolvida via `lidMapping.getPNForLID`).
   - `caseD_thirdPartyFromMeIgnored`: `true` (`OTHER_CHAT_MSG` ignorada).
   - `caseE_sentMessageIdBlocked`: `true` (`BOT_SENT_1` bloqueada pelo `sentMessageIds`).
2. **Multi-foto + debounce de mensagens consecutivas (`debounceMs: 80`):**
   - `batchedCount`: `1` (3 imagens + 1 texto subsequente agrupados).
   - `mergedText`: `"Bike aro 29\nR$ 1.200 em SP"`.
   - `mergedMediaCount`: `3` (`mock-1.jpg`, `mock-2.jpg`, `mock-3.jpg`).
3. **Máquina de estados de reconexão (`401`, `408`, `428`, `515`, `440`, `500`):**
   - `401` (`loggedOut`): `shouldReconnect: false`, `isLoggedOut: true`, `shouldBackupCreds: true`; simulação confirmou `status: "logged_out"`, `authCleared: true`, `backupCreated: true`.
   - `408` (`timedOut`): `shouldReconnect: true`.
   - `428` (`connectionClosed`): `shouldReconnect: true`.
   - `515` (`restartRequired`): `shouldReconnect: true`.
   - `440` (`connectionReplaced`): `shouldReconnect: false`.
   - `500` (`badSession`): `shouldReconnect: false`, `shouldBackupCreds: true`.
4. **Validação de entrada de pairing code (`.trim()` edge cases):**
   - Chamada ingênua `.trim()` falhou em `number` (`TypeError: item.val.trim is not a function`), `object` (`TypeError: item.val.trim is not a function`), `undefined` e `null`.
   - `normalizePhone` e `phoneToJid` converteram `5511999998888` (number) e `"(11) 99999-8888"` para `"5511999998888"` / `"5511999998888@s.whatsapp.net"` sem exceções.
   - `WhatsAppChannel.connect({ mode: 'pairing', phoneNumber: 11999998888 })` retornou `status: "pairing_ready"`, `pairingCode: "ABCD-1234"`.
5. **Uso de memória medido (`process.memoryUsage()`):**
   - `rss`: `116,887,552` bytes (~111.5 MiB)
   - `heapTotal`: `64,438,272` bytes (~61.5 MiB)
   - `heapUsed`: `37,410,672` bytes (~35.7 MiB)
   - `external`: `7,032,269` bytes (~6.7 MiB)
   - `arrayBuffers`: `3,184,313` bytes (~3.0 MiB)
