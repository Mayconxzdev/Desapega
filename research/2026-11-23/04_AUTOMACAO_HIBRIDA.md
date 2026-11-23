# 04 — Automação Híbrida Cooperativa (Desapega Hybrid)

**Data:** 2026-11-23  
**Escopo:** Comparação de frameworks de automação híbrida/IA, auditoria de `src/automation/router.js`, arquitetura de **Orquestrador Único Cooperativo** com Representação Intermediária (IR) independente de executor e resultados de laboratório com 2 estratégias de recuperação sob mutação de DOM.

---

## 1. Matriz Comparativa de Frameworks Híbridos e IA

| Projeto | Repositório | Licença | Versão / Estado | Dependência de LLM/VLM | Suporte Windows | Veredito para Desapega Hybrid |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Playwright + ARIA Snapshot** | [`microsoft/playwright`](https://github.com/microsoft/playwright) | Apache-2.0 | `v1.65.1` (2026) | **Nenhuma** no caminho feliz | Nativo | **Base obrigatória.** Latência zero, 100% offline/determinístico. |
| **Browser Use** | [`browser-use/browser-use`](https://github.com/browser-use/browser-use) | MIT | `v1.0.6` / `1.0.8` (Python) | **Alta** (loop REPL + LLM a cada passo) | Sim (Python 3.12+) | Inadequado como runtime principal (Python + alto custo/latência de tokens). |
| **Stagehand v4** | [`browserbase/stagehand`](https://github.com/browserbase/stagehand) | MIT | `v4.x` (lançado ago/2026, `v4.4`) | **Média/Alta** (cache remoto Browserbase / LLM) | Sim (Node/TS) | Bom para prototipagem, mas acopla SDK/extensão e caching externo; pior para offline-first. |
| **Midscene.js** | [`web-infra-dev/midscene`](https://github.com/web-infra-dev/midscene) | MIT | `v1.18.1` (2026) | **Alta** (VLM em quase toda ação visual) | Sim (Node/TS) | Excelente referência para fallback visual puro (canvas/UI sem semântica), caro se usado como padrão. |
| **OpenAdapt (`packages/flow`)** | [`OpenAdaptAI/OpenAdapt`](https://github.com/OpenAdaptAI/OpenAdapt) | MIT (código) + CLA | Ativo | **Compilação** (grava demo -> gera fluxo determinístico) | Sim (Python) | **Melhor referência conceitual** para transformar demonstrações em procedimentos compilados. |
| **BrowserLearn** | *(Sem repo OSS mainstream único sob esse nome)* | — | Referências dispersas / `browser-use` / `BrowserSkills` | Variável | — | Não usar como dependência; conceito coberto por Teach Studio + IR. |
| **Ui.Vision RPA** | [`A9T9/RPA`](https://github.com/A9T9/RPA) | AGPL (extensão) / Comercial | Ativo | Opcional (OCR/MCP) | Nativo (Chrome/Edge + XModules) | Licença AGPL incompatível com acoplamento direto; bom benchmark de OCR/visual fallback. |
| **Automa** | [`AutomaApp/automa`](https://github.com/AutomaApp/automa) | AGPL / Comercial | `v1.29.12+` | Nenhuma | Extensão Chrome | Bom UX de blocos visuais, mas preso ao sandbox de extensão e licença AGPL. |
| **nut.js** | [`nut-tree/nut.js`](https://github.com/nut-tree/nut.js) | Apache-2.0 (core) | `v4.2.x` | Nenhuma | Nativo Windows | Executor auxiliar apenas para diálogos nativos do SO. |
| **OpenRPA** | [`open-rpa/openrpa`](https://github.com/open-rpa/openrpa) | MPL-2.0 | Ativo | Nenhuma | Nativo (.NET) | Pesado demais e acoplado ao OpenFlow. |

---

## 2. Auditoria de `src/automation/router.js`

O arquivo `src/automation/router.js` já possui uma excelente fundação (`HybridAutomationEngine` em 3 camadas: determinística -> observação semântica -> IA visual seletiva), porém apresenta 4 gaps concretos:

1. **Inconsistência entre `chooseExecutor()` e `HybridAutomationEngine`:**
   - `chooseExecutor()` (linhas 54–56) retorna `{ executor: 'visual', available: false }`, contradizendo `CAPABILITIES.visual = 'ready-selective-snapshot'` e a implementação real de `resolveWithRecovery()` (linhas 525–570).
2. **Ausência de Fallback Visual/Layout Local quando `aiRouter` está offline:**
   - Se `this.aiRouter` não estiver configurado (modo 100% offline/local), `resolveWithRecovery` falha imediatamente após a Camada 2 sem tentar heurística visual/layout local (bounding box, posição relativa, contraste/cor de CTA).
3. **Mutação Silenciosa de Skill Sem Versionamento no Healing:**
   - Em `resolveWithRecovery` (linhas 510 e 555), `step.healedSelector` é mutado *in-place* e salvo via `onSkillHealed` (`teach-service.js` linha 272) **sem incrementar `skill.version`** e sem registrar snapshot para rollback.
4. **Falta de Estratégia explícita para Custom Widgets (`div`/`span` clicáveis sem `role`):**
   - `#semanticObserveLocator` busca `input, textarea, select, button, [role="button"]`, ignorando `div[data-action]` ou `div` estilizado com `cursor: pointer` sem atributo `role`.

---

## 3. Arquitetura de Orquestrador Único Cooperativo

Em vez de **5 modos isolados** (DOM puro, Visão pura, Desktop RPA, Extensão, Manual) que competem entre si e duplicam estado, o Desapega Hybrid deve operar com **um único Orquestrador Cooperativo**:

```mermaid
flowchart TD
    IR["Procedimento em IR Independente de Executor\n(intent + semântica + fallback + parâmetros)"] --> Orch["Orquestrador Único\n(SessionLock + Lease Exclusivo de Aba)"]
    Orch --> Guard{"Pré-checagem\n(DNS, Auth, SecurityChallenge)"}
    Guard -->|CAPTCHA / 2FA / Login| Human["Intervenção Humana Assistida\n(mesma janela/aba, lock preservado)"]
    Guard -->|OK| T1["Camada 1: Determinístico\n(healedSelector -> testId -> role+name -> label -> css)"]
    T1 -->|Falha| Classify{"Classificar Problema\n(Modal / Navegação / DOM Mutado)"}
    Classify -->|Modal seguro| Dismiss["Fechar Modal + Retry Camada 1"]
    Classify -->|URL errada| NavRec["Recover Navigation + Retry Camada 1"]
    Classify -->|DOM Mutado| T2["Camada 2: Estratégia A\n(Observação Semântica ARIA/Label/Placeholder)"]
    T2 -->|Falha| T3["Camada 3: Estratégia B\n(Layout/BoundingBox Local ou VLM Seletivo)"]
    T3 -->|Sucesso| Heal["Registrar healedSelector\n(Nova versão no Teach Studio)"]
    T2 -->|Sucesso| Heal
    T3 -->|Falha| Human
```

### Princípios da Arquitetura
1. **Sem Silos de Modo:** Existe apenas uma máquina de estados por sessão. O mesmo `pageLease` transita suavemente de Playwright determinístico para heurística semântica, visual ou pausa humana sem abrir outro navegador.
2. **Lock Exclusivo de Janela/Aba:** `SessionLock` (memória) + `.desapega.lock` (disco/PID) + `context.on('close')` (watchdog) garantem 1 único escritor por conta/plataforma.
3. **Representação Intermediária (IR) Independente de Executor:** Cada passo armazena **intenção + descritor multi-sinal** (`intent`, `action`, `targets: { testId, role, name, label, placeholder, css }`, `visualHint`, `template`, `critical`), permitindo que seja executado por Playwright, CDP, ou adaptado para Desktop/Extensão sem regravar o fluxo.

---

## 4. Resultados do Laboratório: 2 Estratégias de Recuperação sob DOM Mutado

No laboratório isolado (`%TEMP%\desapega-lab-2026-11-23\browser-lab\run_lab.mjs`), gravamos um fluxo contra `/publish` (v1) e o executamos contra `/publish?v=2`, onde:
- Todos os `id` e `name` originais foram alterados (`#ad-title-v1` -> `#field_991_a`, `#ad-price-v1` -> `#field_992_b`, etc.);
- Um modal obstrutivo (`role="dialog"`, `aria-modal="true"`) bloqueava a tela;
- O botão `#btn-publish-v1` foi substituído por um `<div class="cta-primary-new" data-action="submit-ad">` **sem `role="button"`, sem `aria-label` e com texto alterado para `"Enviar Agora"`**.

### Resultados Observados
1. **Desobstrução de Modal:** `modalDetected: true`, `modalDismissed: true` (botão `aria-label="Fechar"` clicado automaticamente).
2. **Estratégia A (Recuperação Semântica ARIA / Label / Placeholder):**
   - `#ad-title-v1` -> recuperado via `Strategy_A_Semantic_Label` (`"Título do anúncio"`) — `ok: true`
   - `#ad-price-v1` -> recuperado via `Strategy_A_Semantic_Placeholder` (`"Ex: 150,00"`) — `ok: true`
   - `#ad-cond-v1` -> recuperado via `Strategy_A_Semantic_Label` (`"Condição"`) — `ok: true`
   - `#ad-desc-v1` -> recuperado via `Strategy_A_Semantic_Label` (`"Descrição"`) — `ok: true`
3. **Estratégia B (Recuperação Visual / Layout / Coordenadas):**
   - `#btn-publish-v1` falhou na Estratégia A (custom `<div>` sem semântica e texto alterado).
   - Estratégia B capturou screenshot (`17306 bytes`) + análise de *bounding box* e estilo (`cursor: pointer`, `data-action`, posição inferior-direita do formulário), identificou `"Enviar Agora"` nas coordenadas **`(x: 431, y: 439)`** e executou `page.mouse.click(431, 439)` — `ok: true`.
4. **Evidência Final no Servidor:** `PUBLISHED_V2:1:Notebook Lenovo i7:3200`.
