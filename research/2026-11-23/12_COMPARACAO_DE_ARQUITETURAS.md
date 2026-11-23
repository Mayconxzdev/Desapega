# 12 — Comparação de Arquiteturas — Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Comparação objetiva entre a arquitetura atual do Desapega Hybrid e as opções evoluídas em quatro eixos: (1) Orquestrador Único Cooperativo vs. 5 modos isolados; (2) Contrato de Provedor WhatsApp (`WhatsAppProvider`); (3) Motores de Navegador (Playwright `launchPersistentContext` vs. `connectOverCDP` vs. Extensão MV3); e (4) Roteamento de IA Local vs. Nuvem.

---

## 1. Orquestração de Automação: Arquitetura Atual vs. Orquestrador Único Cooperativo

No código atual (`src/automation/router.js`), `HybridAutomationEngine` já implementa recuperação em 3 camadas, mas `chooseExecutor()` retorna `{ executor: 'visual', available: false }` em contradição com `CAPABILITIES.visual`, `SessionLock` existe apenas em memória, `context.on('close')` não é monitorado em `browser-manager.js`, e o healing em `teach-service.js` muta `step.healedSelector` sem criar nova versão em SQLite.

| Dimensão | Arquitetura Atual | 5 Modos Isolados (DOM / Visão / RPA / Extensão / Manual) | **Orquestrador Único Cooperativo (Recomendado)** |
| :--- | :--- | :--- | :--- |
| **Máquina de Estados** | Parcial (lock em memória sem `close` listener) | 5 máquinas independentes que competem por sessão/perfil | **1 única máquina por sessão** com `pageLease` exclusivo (`SessionLock` + `.desapega.lock` PID + `context.on('close')`) |
| **Transição entre Camadas** | Determinística -> Semântica -> IA visual (sem fallback layout local) | Requer fechar/trocar executor ou duplicar sessão | **Degradação graciosa na mesma aba:** Determinístico -> Modal/Nav Recovery -> Estratégia A (Semântica ARIA) -> Estratégia B (Layout/BoundingBox local ou VLM seletivo) -> HITL |
| **Representação de Fluxo** | `skill.steps` acoplado a seletores Playwright | Fluxos duplicados por tecnologia | **IR v2 declarativa** (`intent`, `targets: { testId, role, name, label, placeholder, css }`, `visualHint`, `template`) |
| **Healing & Versionamento** | Mutação in-place sem bump de versão | Sem trilha unificada | Cria nova versão (`v+1`, tag `auto-healed`) persistida em SQLite (`skill_versions`) com rollback |

```mermaid
flowchart TD
    Wa["WhatsApp (Self-Chat / Dedicado)"] --> Norm["Debounce + Normalização + Policy Guardrails"]
    Norm --> Queue["WorkerQueue SQLite"]
    Queue --> Orch["Orquestrador Único Cooperativo\n(SessionLock + .desapega.lock + context.on('close'))"]
    Orch --> Pre{"Pré-checagem\n(DNS, Auth, SecurityChallenge)"}
    Pre -->|CAPTCHA / 2FA / Login| HITL["Intervenção Humana na Mesma Janela"]
    Pre -->|OK| L1["Camada 1: Determinístico"]
    L1 -->|Falha| L2["Camada 2: Semântica ARIA/Label/Placeholder"]
    L2 -->|Falha| L3["Camada 3: Layout/BoundingBox Local ou VLM Seletivo"]
    L3 -->|Falha| HITL
    L1 & L2 & L3 -->|Sucesso| Verify["Verificação Pós-Publicação + Screenshot + Rollback Versionado"]
```

---

## 2. Canal WhatsApp: Implementação Acoplada vs. `WhatsAppProvider` Contract

| Dimensão | Atual (`src/channels/whatsapp.js` acoplado ao Baileys) | **Com `WhatsAppProvider` Contract (Recomendado)** | `whatsmeow` (Go+IPC) / `whatsapp-web.js` (Puppeteer) |
| :--- | :--- | :--- | :--- |
| **RAM Medida/Estimada** | ~111.5 MiB RSS / ~35.7 MiB heapUsed (medido no lab) | Mesma base (~111.5 MiB RSS) com `BaileysProvider` | `whatsmeow`: ~30–60 MB + binário Go extra; `whatsapp-web.js`: 400+ MB Chromium |
| **Acoplamento** | Lógica de sessão, `sentMessageIds`, debounce e Baileys no mesmo arquivo (904 linhas) | `WhatsAppChannel` gerencia debounce, anti-loop, policy e SQLite; `BaileysProvider` implementa `connect/disconnect/sendMessage/onMessage` | Exige reescrever ou empacotar runtime extra no Windows |
| **Resiliência `@lid` e `428`/`515`** | Bug confirmado no lab: `sock.user.lid` ignorado (`caseB_lidWithoutAltDropped: true`); `515` sem limite de tentativas | Fallback em 3 camadas (`^\d+@`, `store.contacts`, `lid-mapping-*` + `ownLid`), delay de `2–3s` antes de `requestPairingCode`, teto em `515` | `whatsapp-web.js` e `wppconnect` têm issues abertas de `@lid` (`#3604`, `#2428`) |
| **Regra de Segurança** | Lock implícito | **Lock exclusivo:** apenas 1 provedor ativo por conta (nunca rodar dois conectores juntos -> evita `440` e ban) | — |

---

## 3. Motores de Navegador e Sessão (Windows)

| Critério | **`chromium.launchPersistentContext` (Recomendado Primário)** | `chromium.connectOverCDP` (Fallback Restrito) | Extensão Chrome MV3 (Futuro Opcional) |
| :--- | :--- | :--- | :--- |
| **Fidelidade Playwright** | **100%** (auto-wait, interceptação, `setInputFiles`, `ariaSnapshot`) | Reduzida (eventos e auto-waiting degradados; apenas Chromium) | Limitada ao sandbox MV3 |
| **Restrição Chrome 136+** | Sem restrição (usa `profileDir` isolado por plataforma) | **Alta:** Chrome 136+ bloqueia `--remote-debugging-port` no perfil padrão; exige `--user-data-dir` dedicado + risco de *version skew* | Roda no perfil real do usuário, mas **sem acesso direto a SQLite/DPAPI/FS local** |
| **Consumo no Windows (Medido)** | `+157.17 MB` Private / `+408.61 MB` WorkingSet (1 ctx + 1 aba); `0` processos órfãos após `close()` | Reutiliza Chrome aberto, mas cria race conditions em `localhost:9222` | ~30–80 MB no service worker + exige Native Messaging / HTTP bridge |
| **Veredito** | **Manter como padrão único**, corrigindo `context.on('close')`, `.desapega.lock` e fallback para revisões em `%LOCALAPPDATA%\ms-playwright` | Apenas para *attach* explícito de depuração | Não adotar agora; considerar apenas se bloqueios anti-bot em Playwright tornarem inviável o uso assistido |

---

## 4. Roteamento de IA: Local vs. Nuvem vs. Híbrido por Tarefa

| Dimensão | Apenas Local (CPU-only neste host) | Apenas Nuvem | **Roteamento Híbrido por `taskType` (Recomendado)** |
| :--- | :--- | :--- | :--- |
| **Regra de Negócio / Preço Mínimo** | Nunca na IA | Nunca na IA | **100% Determinístico (`src/policy.js`)** — fronteira inviolável |
| **Extração simples / Regex PT-BR** | `deterministicExtractJson` | Desnecessário | **Determinístico primeiro** (0ms, zero token) |
| **Chat / Atendimento PT-BR** | `Qwen3 4B` / `Gemma 3 4B` (~10–20 tok/s estimados em CPU) | `gpt-4o-mini` / `gemini-2.5-flash` / `Groq` (< 0.5s–1.7s TTFT) | Local se `os.freemem() >= 4 GB` e Ollama/LM Studio ativos; senão Nuvem (com DPAPI + budget diário) ou Templates determinísticos |
| **Visão (Fotos de Produto)** | `Gemma 3 4B` / `Qwen2.5-VL 3B` (~3–8s/foto em CPU; precisa RAM >= 12 GB) | `gemini-2.5-flash` / `gpt-4o-mini` (< US$ 0,001/anúncio completo estimado) | Redimensionar foto localmente (`<= 1024px`) -> Nuvem (preferencial em PC <= 8 GB) ou Local multimodal se disponível |
| **Recuperação DOM** | Heurística semântica + layout local | VLM seletivo (custo/privacidade de screenshot) | **Determinístico -> Semântica ARIA -> Layout/BoundingBox local -> VLM/LLM seletivo** (apenas ranqueia candidatos, nunca gera código arbitrário) |
