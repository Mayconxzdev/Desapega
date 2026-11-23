# 05 — Teach Studio: Ensino por Demonstração, IR e Replay Parametrizado

**Data:** 2026-11-23  
**Escopo:** Análise comparativa de ferramentas de gravação/replay, auditoria de `src/browser/teach-service.js`, `src/browser/recorder-script.js` e `src/browser/replay.js`, especificação da Representação Intermediária (IR) e resultados do laboratório de gravação e replay parametrizado.

---

## 1. Matriz Comparativa de Tecnologias de Gravação e Replay

| Ferramenta / Biblioteca | Repositório | Licença | Estratégia de Captura | Parametrização / Templates | Pontos Fortes e Limitações para o Desapega |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`rrweb`** | [`rrweb-io/rrweb`](https://github.com/rrweb-io/rrweb) | MIT | Snapshots completos de DOM + MutationObserver | Não nativa (foco em *session replay* visual) | **Excessivo/inadequado para RPA.** Gera payloads enormes de mutação DOM; não extrai intenções semânticas de formulário. |
| **`@puppeteer/replay`** | [`puppeteer/replay`](https://github.com/puppeteer/replay) | Apache-2.0 | JSON estruturado do Chrome DevTools Recorder (`steps` com `selectors` múltiplos) | Manual pós-exportação | **Excelente referência de formato.** Lista de seletores candidatos por passo (`aria/`, `css`, `xpath`, `pierce/`), mas preso ao Puppeteer/Chrome. |
| **OpenAdapt (`packages/flow`)** | [`OpenAdaptAI/OpenAdapt`](https://github.com/OpenAdaptAI/OpenAdapt) | MIT | Gravação multimodal -> compilação em código/fluxo | Sim (via LLM/compilador) | **Melhor referência arquitetural** para separar *demonstração bruta* de *procedimento compilado e parametrizável*. |
| **Automa** | [`AutomaApp/automa`](https://github.com/AutomaApp/automa) | AGPL / Comercial | Extensão Chrome (blocos visuais) | Sim (variáveis de tabela/JSON) | Bom UX de edição de blocos, mas licença AGPL e dependência de extensão MV3. |
| **Ui.Vision RPA** | [`A9T9/RPA`](https://github.com/A9T9/RPA) | AGPL / Comercial | Macro JSON (comandos `click`, `type`, `XClick` visual) | Sim (CSV/variáveis) | Bom conceito de comandos híbridos DOM + visual, porém acoplado à extensão e AGPL. |
| **Playwright Recorder (Desapega Nativo)** | `src/browser/recorder-script.js` | Interno | `addInitScript` + `exposeBinding('__desapegaRecord')` + filtro PII | Sim (`{{title}}`, `{{price}}`, etc.) | **Caminho ideal**, leve, zero dependência externa e com proteção de PII embutida, mas precisa de evoluções pontuais. |

---

## 2. Auditoria do Teach Studio Atual do Desapega

Arquivos inspecionados (somente leitura):
- `src/browser/teach-service.js`
- `src/browser/recorder-script.js`
- `src/browser/replay.js`

### Pontos Fortes
1. **Privacidade e Segurança por Design:** `recorder-script.js` bloqueia captura de valores digitados, `password`, `email`, `tel`, `autocomplete` sensível e termos de PII (`cpf`, `rg`, `token`, `senha`), removendo coordenadas `x/y` fixas em `parameterizeSteps()`.
2. **Governança de Execução (`replay.js`):** Suporta `dryRun`, bloqueia ações `critical` e `upload` em plataformas reais sem aprovação humana (`needs_human_approval`), e valida domínio via `isAllowedUrl()`.
3. **Edição de Passo Único e Rollback (`teach-service.js`):** Já implementa `editStep()`, `versionSkill()` e `rollbackSkill()`.

### Gaps Críticos Encontrados
1. **Duplicação de Eventos e Falta de *Coalescing* na Gravação:**
   - Como comprovado no laboratório, eventos `change` disparados em sequência ou por scripts da página geram múltiplos passos repetidos para o mesmo campo (18 eventos brutos capturados para apenas 5 ações lógicas). É obrigatório coalescer eventos consecutivos no mesmo elemento (`fill` no mesmo seletor).
2. **Cobertura Limitada de Eventos e Widgets Modernos (`recorder-script.js`):**
   - O listener de `click` (linha 76) filtra apenas `button,a,[role="button"],input[type="submit"],input[type="button"]`. Botões customizados em React/OLX/Facebook feitos com `<div>` ou `<span>` (como `div.cta-primary-new` no nosso lab) são **completamente ignorados**.
   - O listener de `change` (linha 79) não captura editores `contenteditable` nem *comboboxes* customizados (`[role="listbox"]` / `[role="option"]`).
   - Em `replay.js` (linha 185), `select` chama apenas `locator.selectOption({ label })`, que falha em dropdowns não-nativos (React Select, Radix, MUI).
3. **Histórico de Versões Apenas em Memória (`teach-service.js`):**
   - `this.versionHistory = new Map()` (linha 20) perde todo o histórico de versões e rollbacks ao reiniciar o processo Node.js. Deve ser persistido em SQLite (`skill_versions`).
4. **Sessão de Gravação Órfã no Fechamento Manual:**
   - `TeachService.start()` não escuta `context.on('close')`. Se o usuário fechar o navegador durante a gravação, `this.sessions` e `this.lock` ficam presos até `stop(runId)` ou reinício do app.
5. **Healing Sem Incremento de Versão:**
   - `replayLab` (linha 272) passa `onSkillHealed: () => this.#persistSkillUpdate(skill)`, salvando o seletor curado sem criar uma nova versão nem snapshot de rollback.

---

## 3. Especificação da Representação Intermediária (IR) Independente de Executor

Para eliminar o acoplamento entre gravação, Playwright e futuros executores (CDP/Desktop), o Teach Studio deve compilar demonstrações para uma **IR declarativa**:

```json
{
  "schemaVersion": "2.0",
  "skillId": "olx-publish-v2",
  "version": 3,
  "steps": [
    {
      "id": "step_1",
      "intent": "fill_product_title",
      "action": "fill",
      "targets": {
        "testId": "ad-title-input",
        "role": "textbox",
        "name": "Título do anúncio",
        "label": "Título do anúncio",
        "placeholder": "Ex: Smartphone",
        "css": "#ad-title-v1"
      },
      "visualHint": {
        "region": "top-form",
        "expectedTag": "input"
      },
      "template": "{{title}}",
      "critical": false,
      "urlPattern": "https://*.olx.com.br/anunciar*"
    }
  ]
}
```

### Ciclo de Vida do Teach Studio v2
1. **Gravar (Raw Stream):** Captura eventos com *coalescing* (agrupamento de `fill` repetidos no mesmo campo) + suporte a `div[role]`/`cursor:pointer` + redação estrita de PII.
2. **Compilar para IR (Parameterize):** Mapeia campos para `{{title}}`, `{{price}}`, `{{condition}}`, `{{description}}`, `{{location}}`, `{{photos}}`.
3. **Revisar & Dry-Run:** Valida parâmetros e pré-visualiza alvos sem efeitos colaterais.
4. **Executar com Healing Versionado:** Se um passo usar Estratégia A (semântica) ou Estratégia B (visual/layout), cria automaticamente uma nova versão (`v+1`, tag `auto-healed`) persistida em SQLite, permitindo rollback imediato.

---

## 4. Resultados do Laboratório: Gravação e Replay Parametrizado

No laboratório isolado (`%TEMP%\desapega-lab-2026-11-23\browser-lab\run_lab.mjs`), simulamos uma demonstração humana no formulário `/publish` (v1) com o Produto 1 (`iPhone 13 128GB`, `2800`, `Usado`, `Seminovo na caixa`), compilamos para IR parametrizada e executamos o replay com 2 produtos inéditos:

- **Eventos brutos capturados na demonstração:** `18` (evidenciando a necessidade de *coalescing* no `recorder-script.js` para consolidar eventos redundantes de `change` no mesmo input).
- **Templates gerados na IR:** `{{title}}`, `{{price}}`, `{{condition}}`, `{{description}}` + ação `click` em `#btn-publish-v1`.
- **Saídas reais verificadas no servidor HTTP local após replay:**
  1. Produto 2 (`Bicicleta Caloi Aro 29`, `1250`, `Novo`): **`PUBLISHED:3:Bicicleta Caloi Aro 29:1250`**
  2. Produto 3 (`Monitor Dell 27`, `980`, `Usado`): **`PUBLISHED:4:Monitor Dell 27:980`**
- **Total de anúncios publicados no servidor durante a bateria de testes:** `4` (1 do Experimento 2 em DOM mutado v2 + 1 da demonstração original + 2 do replay parametrizado).
