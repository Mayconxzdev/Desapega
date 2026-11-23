# Revisão Independente e Veredito Adversarial — Desapega Hybrid 2.0

**Revisor:** `critic-qa` (Agente Independente de QA & Auditoria Estrutural — não autor do código de produção)  
**Data:** 23/11/2026 (Verificação Final — Rodada 3)  
**Branch auditada:** `audit/desapega-2.0-qa`  
**Escopo:** Código-fonte (`src/`, `frontend/src/`, `src-tauri/src/`), build real `frontend/dist`, suíte automatizada completa (`tests/*.test.js`) e testes Playwright reais de 8 personas.

---

## 1. Veredito Geral

**STATUS:** **APROVADO PARA PRÉ-HOMOLOGAÇÃO LOCAL (`0 P0`, `0 P1`, `77/77` TESTES VERDES) — AGUARDANDO HOMOLOGAÇÃO EXTERNA EM CONTAS E AMBIENTES REAIS.**

Todas as objeções P1 levantadas nas Rodadas 1 e 2 foram corrigidas e comprovadas em execução independente:
- **Suíte completa (`node --test --test-concurrency=1 tests/*.test.js`):** **77/77 passaram, 0 falharam** (`68,7s`, exit code `0`).
- **Suíte Playwright real de 8 Personas (`tests/persona-ux-e2e.test.js`):** **8/8 subtestes passaram** em Chrome headless real contra `src/server.js` + `frontend/dist`, com **0 erros JS (`pageerror`)** e **0 px de overflow horizontal** em `1366×768`, `1920×1080`, `125%` e `150%`, além de foco funcional por teclado (`Tab`).
- **Defeitos críticos:** **0 P0**, **0 P1** (12/12 P1 resolvidos, incluindo a regressão `P1-12` de `/api/ai/models` e a persistência de metadados em `P1-06b`).

---

## 2. O Que Está Genuinamente Provado

1. **Arquitetura e Integridade de Código:**
   - 0 dependências circulares em `src/` e `frontend/src/`.
   - 0 vulnerabilidades em `npm audit` (raiz e `frontend/`); 0 segredos vazados no histórico Git.
   - Loopback estrito (`Host`/`Origin` allowlist + cookie `HttpOnly SameSite=Strict`) e criptografia DPAPI no Windows.
2. **Núcleo Local, Persistência e Resiliência:**
   - SQLite WAL com migrações v1→v3 + `metadata_json` em `products`, transações com savepoint, idempotência de tarefas/mensagens, backup SHA-256 sem vazar cookies e validação de uploads (magic bytes + anti path traversal).
   - Recuperação pós-queda (`recoverOnStartup`), reconciliação `awaiting_verification`, circuit breaker, lockfile durável `.desapega.lock` com `fencingToken`, fallback determinístico de IA e classificação de desconexões WhatsApp (`401/408/428/515`).
3. **Interface Real (8/8 Personas no Chrome Headless):**
   - Wizard inicial Etapas A–G (`skipped` distinto de `done`), alternância WhatsApp pessoal (`Você` / `Desapega,`) vs número dedicado, cadastro de múltiplos celulares com persistência completa, tabela `Anúncios` com título/data, `Conversas` com comprador real + aprovações + resposta manual enfileirada, alternância `Pausar`/`Retomar automação`, persistência do modo de IA, `ModelRegistry` + `EvalEngine` + `Capacidades` em `Ferramentas avançadas`, e criação/exibição real de backups.

---

## 3. Pendências Não-Bloqueantes Remanescentes (P2/P3)

- **P2-08:** `POST /api/listings/:id/pause` atualiza apenas o SQLite local sem enfileirar `update-listing` (dependente de homologação externa de `updateAvailability`).
- **P2-09:** `/api/whatsapp/connect` ignora string vazia `""` ao limpar `authorizedSellerPhone`.
- **P3-01 a P3-03:** Polimentos menores de tradução no Wizard (`win32`, `Bot Token`, `Chat ID`), alinhamento residual de `ActivityView.jsx:27` / `SetupWizard.jsx:715`, e remoção de código morto/legado (`src/ui/index.html`, `workAll`).

---

## 4. O Que Permanece NÃO Homologado Externamente (Impedimentos Reais)

Conforme diretriz de transparência rigorosa, o projeto **não** deve ser declarado "100% homologado em produção" enquanto não forem executados e validados os itens externos abaixo:

1. **WhatsApp físico real:** Pareamento via QR Code / Pairing Code com smartphone real, recebimento de fotos/comandos reais e verificação de `@lid` em produção com Baileys `6.7.24`.
2. **Conta real da OLX Brasil:** Login manual na janela dedicada, validação da área restrita `perfil/meus-anuncios`, gravação/replay de skill no DOM vivo da OLX e verificação pós-publicação.
3. **Conta real do Facebook Marketplace:** Resolução do DNS local (`www.facebook.com`), login manual, tratamento de checkpoints/2FA e validação do DOM real de publicação/inbox.
4. **Windows limpo (VM sem dev tools) + Assinatura de Código:** Instalação limpa do `releases/Desapega-Setup.exe` em VM Windows virgem com SmartScreen ativo (binário atualmente sem certificado Authenticode/EV).
5. **LLM Local em execução real (Ollama / LM Studio):** O `ModelRegistry`, o `EvalEngine` e o fallback determinístico foram provados, mas não havia servidor Ollama/LM Studio rodando neste host durante a auditoria.
