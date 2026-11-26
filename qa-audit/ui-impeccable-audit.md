# Auditoria Técnica de Frontend — Desapega Hybrid (Impeccable Audit)

**Escopo inspecionado (somente leitura):**
`frontend/index.html`, `frontend/src/App.jsx`, `frontend/src/main.jsx`, `frontend/src/styles.css`, `frontend/src/api.js`, `frontend/src/components/{SetupWizard,StatusBadge,LabIntegrationsPanel,AiProvisionProgress}.jsx` e `frontend/src/views/{OverviewView,ProductsView,ListingsView,ConversationsView,ActivityView,SettingsView,AdvancedToolsView}.jsx`.

**Evidências executadas nesta auditoria:**
1. Detector determinístico `impeccable detect --json frontend/src` (estático): `0` achados primários (`[]`, exit 0).
2. Detector determinístico `impeccable detect --json --viewport 1280x800` e `390x844` contra servidor isolado em `tempDir` (Wizard e App principal): `0` achados primários (`[]`, exit 0).
3. Varredura automatizada em Chromium headless (Playwright, emulação de viewport) em `320x640`, `390x844`, `768x1024`, `1280x800` e `1440x900` em todas as 7 abas + `SetupWizard`: `ov = 0px` (sem overflow horizontal), medição de `getBoundingClientRect()` em alvos interativos e associação `element.labels` / `aria-label`.
4. Cálculo exato de razão de contraste WCAG 2.1 a partir dos tokens hexadecimais de `frontend/src/styles.css`.
5. Nota sobre WebView2/Tauri: inspeção via `--cdp 9222` no binário Tauri nativo não foi executada nesta fase de leitura; as medições renderizadas vieram do build `frontend/dist` em Chromium headless.

---

## Audit Health Score

| # | Dimension | Score | Key Finding |
|---|-----------|-------|-------------|
| 1 | Accessibility | 2/4 | 15+ controles sem `<label htmlFor>`/`aria-label`, contraste `3.68:1` no horário de `.bubble.out`, sem `prefers-reduced-motion` |
| 2 | Performance | 3/4 | Bundle único `345.10 kB` sem `React.lazy` e polling de 12s ativo mesmo com aba oculta |
| 3 | Theming | 2/4 | ~25+ cores hardcoded fora de tokens CSS e ausência de `dark mode` |
| 4 | Responsive Design | 2/4 | Overflow `0px` em 320–1440px, porém `.btn-sm` (`26–28px`) < `44px`, checkboxes `13x13px` e `.wizard-steps` consome tela em 320px |
| 5 | Implementation Integrity | 2/4 | `impeccable detect` limpo (`[]`), mas bugs reais de contrato em `OverviewView`, `ConversationsView` e tratamento ausente em botões |
| **Total** | | **11/20** | **Acceptable (significant work needed)** |

---

## Implementation Integrity Verdict

**Veredito: PASSA COM RESSALVAS (funcional no fluxo principal, com 3 defeitos de contrato/estado verificados no código).**

- **Evidências positivas de coerência:** O detector `impeccable detect` retornou `[]` em varredura estática (`frontend/src`) e em varreduras vivas (`1280x800` e `390x844` no Wizard e no App). A interface reflete fielmente o domínio real do produto (OLX, Facebook Marketplace, WhatsApp, Telegram, Pix/dinheiro em local público, rascunho local vs homologação real) sem pontuações inventadas nem conteúdo placeholder genérico.
- **Falhas reais verificadas:** Contratos camelCase vs snake_case divergentes de `src/store.js` ainda persistem em `OverviewView.jsx` e `ConversationsView.jsx` (rascunhos contados junto com publicados no KPI, ofertas multiplicadas ou zeradas, timestamps e nomes de jobs exibindo `—` ou vazio), além de botões críticos sem `try/catch` nem feedback de erro ao usuário.

---

## Executive Summary

- **Audit Health Score:** **11/20** (*Acceptable*)
- **Total de achados:** **17** (**1 P0**, **6 P1**, **8 P2**, **2 P3**)
- **Top 5 achados prioritários:**
  1. **[P0]** `OverviewView.jsx:17,57-58` soma rascunhos locais dentro do KPI `"Anúncios (OLX / FB)"`, violando o Gate 2 do `AGENTS.md`, e lê `j.type` / `ap.created_at` em vez de `j.kind` / `ap.createdAt` (`OverviewView.jsx:82,120`).
  2. **[P1]** `ConversationsView.jsx:73,121-125` não lê `m.offerAmount` (retornado em centavos por `store.js:345`) nem divide `offer_amount` por `100`, e lê `ap.requested_via` / `ap.created_at` em snake_case.
  3. **[P1]** 15 controles visíveis em `ProductsView`, `ConversationsView`, `SettingsView` e `AdvancedToolsView` (além de campos em `SetupWizard`) não possuem associação programática via `htmlFor`/`id` ou `aria-label`.
  4. **[P1]** Contraste abaixo de `4.5:1` no timestamp de `.bubble.out` (`3.68:1` — `#ffffff` com `opacity: 0.75` sobre `#0f766e`) e `.muted` sobre `--bg` (`4.40:1`), além da ausência de `@media (prefers-reduced-motion: reduce)`.
  5. **[P1]** Alvos `.btn-sm` (~26–28px de altura) e checkboxes (`13x13px`) abaixo do recomendado para touch, e `.wizard-steps` em `1fr` no mobile (`320x640`) reduz severamente a área útil de `.wizard-body`.
- **Próximos passos recomendados:** Corrigir primeiro os contratos de dados e erros silenciosos (`$impeccable harden`), depois associação de labels/contraste/reduced-motion (`$impeccable polish` / `$impeccable harden`), layout mobile do Wizard/botões (`$impeccable adapt`) e code-splitting/visibility-aware polling (`$impeccable optimize`).

---

## Detailed Findings by Severity

### P0 — Blocking

#### [P0] KPI de anúncios mistura rascunhos com publicados e oculta `kind`/`createdAt` na Visão Geral
- **Location:** `frontend/src/views/OverviewView.jsx:17,57-58,82,120`
- **Category:** Implementation Integrity
- **Impact:** O vendedor vê rascunhos locais contabilizados como se fossem anúncios ativos nas plataformas (violação direta do Gate 2 em `AGENTS.md`: não confundir rascunho com publicação), vê ` (olx)` sem o tipo da tarefa em "Fila recente" (`j.type` é `undefined` porque `store.js:256` retorna `j.kind`) e vê `—` na data das pendências (`ap.created_at` vs `ap.createdAt` em `store.js:365`).
- **WCAG/Standard:** `AGENTS.md` Gate 2 & `docs/REGRAS_OPERACIONAIS_LEGADO_4_0_12.md`
- **Recommendation:** Separar `publishedListings` (`l.status === 'published'`) e `draftListings` (`l.status === 'draft' || l.status === 'prepared'`) no KPI; atualizar para `j.kind ?? j.type` e `ap.createdAt ?? ap.created_at`.
- **Suggested command:** `$impeccable harden`

---

### P1 — Major

#### [P1] Formatação incorreta de oferta (`offerAmount`) e metadados em `ConversationsView.jsx`
- **Location:** `frontend/src/views/ConversationsView.jsx:73,121-125`
- **Category:** Implementation Integrity
- **Impact:** Como `inflateMessage` (`src/store.js:345`) retorna `offerAmount` em centavos (`integer`), a expressão `m.offerAmountCents != null ? m.offerAmountCents / 100 : m.offer_amount` resulta em `undefined` (`formatBRL(undefined)` exibe `R$ 0,00` ao vendedor mesmo quando o comprador enviou uma proposta real), e se `offer_amount` estiver presente em centavos não é dividido por `100`. Na lista de aprovações, `ap.requested_via` e `ap.created_at` também falham contra `requestedVia` e `createdAt`.
- **WCAG/Standard:** Integridade de contrato financeiro (valores monetários inteiros em centavos)
- **Recommendation:** Calcular `const cents = m.offerAmount ?? m.offer_amount ?? m.offerAmountCents; const offerValue = cents != null ? Number(cents) / 100 : null;` e ler `ap.requestedVia ?? ap.requested_via` e `ap.createdAt ?? ap.created_at`.
- **Suggested command:** `$impeccable harden`

#### [P1] Controles de formulário sem associação programática (`htmlFor`/`id` ou `aria-label`)
- **Location:**
  - `frontend/src/views/ProductsView.jsx:105-156` (11 campos sem `htmlFor`/`id`)
  - `frontend/src/views/ConversationsView.jsx:143-150` (input de resposta sem `<label>`/`aria-label`)
  - `frontend/src/views/SettingsView.jsx:239-248,263-267,277-289` (`<select>` modo de IA e inputs de nuvem/llama.cpp)
  - `frontend/src/views/AdvancedToolsView.jsx:147,152` (2 `<select>` no Teach Studio)
  - `frontend/src/components/SetupWizard.jsx:948-967,1030-1032,1045-1052,1074-1077`
- **Category:** Accessibility
- **Impact:** Leitores de tela anunciam campos como apenas "caixa de texto" ou "caixa de combinação" sem nome acessível; clicar no texto do `<label>` não foca o `<input>` correspondente. Confirmado em Chromium: `11` unlabelled em Produtos, `1` em Conversas, `1` em Configurações, `2` em Ferramentas avançadas.
- **WCAG/Standard:** WCAG 2.1 SC 1.3.1 (Info and Relationships) & SC 4.1.2 (Name, Role, Value)
- **Recommendation:** Adicionar `id` únicos e `htmlFor` nos `<label>` correspondentes (ou aninhar o controle dentro de `<label>`) e adicionar `aria-label` nos `<select>`/`<input>` sem rótulo visível.
- **Suggested command:** `$impeccable harden`

#### [P1] Contraste insuficiente (WCAG AA < 4.5:1) em timestamp de `.bubble.out` e `.muted` sobre `--bg`
- **Location:** `frontend/src/views/ConversationsView.jsx:133` e `frontend/src/styles.css:8,390-392,640-644`
- **Category:** Accessibility
- **Impact:** Em `.bubble.out`, `#ffffff` com `opacity: 0.75` sobre `#0f766e` gera `#bfd9d7` sobre `#0f766e`, com razão de contraste **3.68:1** (abaixo de `4.5:1` para texto 10px). Em cards sobre `--bg` (`#f4f6f9`), `--text-muted` (`#64748b`) tem razão **4.40:1** (abaixo de `4.5:1`).
- **WCAG/Standard:** WCAG 2.1 SC 1.4.3 Contrast (Minimum)
- **Recommendation:** Usar `opacity: 0.92` (ou `#f0fdfa`) no timestamp de `.bubble.out` (`>= 4.8:1`) e escurecer `--text-muted` para `#475569` (`7.0:1` sobre `#ffffff` e `6.5:1` sobre `#f4f6f9`).
- **Suggested command:** `$impeccable colorize`

#### [P1] Ausência de tratamento `@media (prefers-reduced-motion: reduce)`
- **Location:** `frontend/src/styles.css:114,259,436`
- **Category:** Accessibility
- **Impact:** Usuários com sensibilidade vestibular ou configuração de movimento reduzido no Windows continuam recebendo transições CSS animadas (`.nav-item`, `.btn`, `.progress-fill`).
- **WCAG/Standard:** WCAG 2.1 SC 2.3.3 / `prefers-reduced-motion`
- **Recommendation:** Adicionar bloco `@media (prefers-reduced-motion: reduce)` reduzindo durações de transição apenas nas classes animadas (`.nav-item`, `.btn`, `.progress-fill`) preservando mudança imediata de estado.
- **Suggested command:** `$impeccable animate`

#### [P1] Alvos de toque abaixo de 44×44px (`.btn-sm` e checkboxes) e empilhamento vertical de `.wizard-steps` no mobile
- **Location:** `frontend/src/styles.css:293-296,646-661`, `frontend/src/views/SettingsView.jsx:251-261,296-302,345-351`, `frontend/src/views/AdvancedToolsView.jsx`
- **Category:** Responsive Design
- **Impact:** Botões `.btn-sm` medem ~26–28px de altura e botões `.btn` medem 38px (abaixo de 44×44px para toque confortável); checkboxes nativos medem `13x13px` (mitigado parcialmente por estarem dentro de `<label className="row">`, mas o controle visual isolado tem `< 24px`). Além disso, em `320x640` (emulação Playwright), `.wizard-steps` vira 1 coluna vertical com 7 botões empilhados, reduzindo a área visível de `.wizard-body` (`bodyScroll: 881px` dentro de `shellH: 608px`).
- **WCAG/Standard:** WCAG 2.2 SC 2.5.8 Target Size (Minimum) & Apple/Material 44px touch guidance
- **Recommendation:** Aumentar área clicável/altura mínima de `.btn` e `.btn-sm` em `@media (pointer: coarse)` / mobile (`min-height: 44px` ou `min-height: 36px` com espaçamento `>= 8px`), aplicar `width: 18px; height: 18px; accent-color: var(--primary)` em checkboxes com `min-height: 36px` no `<label>`, e usar faixa horizontal scrollável (`grid-auto-flow: column`) para `.wizard-steps` em `<= 640px`.
- **Suggested command:** `$impeccable adapt`

#### [P1] Ações sem `try/catch` nem feedback de resultado real (`AdvancedToolsView`, `OverviewView`, `ListingsView`, `SettingsView`)
- **Location:**
  - `frontend/src/views/AdvancedToolsView.jsx:202-209` (`reviewSkill`, `testSkill` exibindo sempre `"Dry-run concluído."` sem mostrar `ok`/`errors`, `rollbackSkill`)
  - `frontend/src/views/OverviewView.jsx:19-28` (`toggleWorker`, `handleRunQueue`)
  - `frontend/src/views/ListingsView.jsx:58` (`Processar fila` chama `api.runJobs()` sem `try/catch` — HTTP 409 `"Fila já está em processamento."` vaza sem alerta)
  - `frontend/src/views/SettingsView.jsx:217,221` (`Conectar`/`Desconectar`)
- **Category:** Implementation Integrity
- **Impact:** Erros do backend (como 409 ou falha de validação) resultam em *unhandled promise rejections* silenciosas e botões ficam sem estado `disabled` durante a operação. Em `AdvancedToolsView`, testar uma skill inválida ainda exibe mensagem enganosa de sucesso.
- **WCAG/Standard:** Prevenção de erros e feedback claro de estado (Nielsen #1 / `AGENTS.md` Gate 2)
- **Recommendation:** Envolver todas as chamadas assíncronas com `try/catch/finally`, gerenciar estado `busy` e exibir `{ ok, mode, errors }` retornados por `api.testSkill(sk.id)`.
- **Suggested command:** `$impeccable harden`

---

### P2 — Minor

#### [P2] Botão de atualizar somente-ícone sem `aria-label` em `OverviewView.jsx`
- **Location:** `frontend/src/views/OverviewView.jsx:47`
- **Category:** Accessibility
- **Impact:** Leitores de tela anunciam apenas "botão" sem propósito.
- **WCAG/Standard:** WCAG 2.1 SC 4.1.2
- **Recommendation:** Adicionar `aria-label="Atualizar dados"` e `title="Atualizar"` no `<button>` com `<RefreshCw size={15} aria-hidden="true" />`.
- **Suggested command:** `$impeccable polish`

#### [P2] Falta de `aria-current="page"` na navegação e salto de hierarquia de headings (`h1 -> h3`)
- **Location:** `frontend/src/App.jsx:146-156,175` e `frontend/src/views/*.jsx` (`<h3 className="card-title">`)
- **Category:** Accessibility
- **Impact:** Usuários de leitores de tela não recebem indicação programática da aba ativa via `aria-current="page"` e encontram `<h3>` logo após `<h1>` sem `<h2>` intermediário.
- **WCAG/Standard:** WCAG 2.1 SC 1.3.1 & SC 2.4.6
- **Recommendation:** Adicionar `aria-current={activeTab === item.id ? 'page' : undefined}` nos botões de `nav-list` e usar `<h2>` com classe `.card-title` para títulos principais de cards.
- **Suggested command:** `$impeccable polish`

#### [P2] Bundle monolítico de 345.10 kB sem `React.lazy`
- **Location:** `frontend/src/App.jsx:12-20`
- **Category:** Performance
- **Impact:** Usuários que abrem apenas `Visão Geral` ou `Produtos` baixam e parseiam todo o código de `SetupWizard` (53 KB), `AdvancedToolsView` (24 KB) e `SettingsView` (18 KB) no carregamento inicial.
- **Recommendation:** Carregar `SetupWizard`, `AdvancedToolsView` e `SettingsView` sob demanda com `React.lazy` + `<Suspense fallback={...}>`.
- **Suggested command:** `$impeccable optimize`

#### [P2] Polling global a cada 12s sem pausa quando a janela está oculta
- **Location:** `frontend/src/App.jsx:71-73` (e `SettingsView.jsx:64`, `SetupWizard.jsx:269`)
- **Category:** Performance
- **Impact:** Mesmo com o aplicativo minimizado para a bandeja do sistema (comportamento padrão do `lib.rs` ao fechar janela), o WebView continua disparando 5 requisições HTTP locais a cada 12s e re-renderizando `App` inteiro.
- **Recommendation:** Pular `refreshAll` quando `document.visibilityState === 'hidden'` e disparar uma atualização ao receber evento `visibilitychange` para `'visible'`.
- **Suggested command:** `$impeccable optimize`

#### [P2] Cores hardcoded fora de tokens CSS e ausência de tema escuro (`dark mode`)
- **Location:** `frontend/src/styles.css:56-138,289-473,615,636`, `frontend/src/App.jsx:164`, `frontend/src/components/SetupWizard.jsx:647,755`, `frontend/src/views/OverviewView.jsx:75`, `frontend/src/views/AdvancedToolsView.jsx:282,522`
- **Category:** Theming
- **Impact:** Manutenção visual inconsistente (~25+ valores hex literais fora de `:root`) e impossibilidade de respeitar preferência de tema escuro do sistema (`prefers-color-scheme: dark`).
- **Recommendation:** Mover cores de sidebar, alertas, badges e blocos `<pre>` para tokens semânticos em `:root` e adicionar variante `@media (prefers-color-scheme: dark)` (ou seletor de tema).
- **Suggested command:** `$impeccable colorize`

#### [P2] Sidebar mobile em faixa horizontal com scroll e ausência de breakpoint intermediário de tablet
- **Location:** `frontend/src/styles.css:646-661`
- **Category:** Responsive Design
- **Impact:** Entre `640px` e `960px`, todas as grades (`.grid-4`, `.grid-3`, `.grid-2`, `.chat-layout`) colapsam abruptamente para 1 coluna; em `320–480px`, `.sidebar` mantém marca + 7 botões + rodapé lado a lado numa única linha rolável.
- **Recommendation:** Adicionar breakpoint intermediário (`@media (max-width: 960px)` com `grid-template-columns: repeat(2, minmax(0, 1fr))` para `.grid-4`/`.grid-2`, e `@media (max-width: 640px)` para `1fr`), ocultando ou reorganizando `.brand-sub`/`.sidebar-footer` no header compacto mobile.
- **Suggested command:** `$impeccable adapt`

#### [P2] Botão "Ir para o Painel Principal" sem estado de carregamento e prop inútil em `SetupWizard.jsx`
- **Location:** `frontend/src/components/SetupWizard.jsx:718,1119`
- **Category:** Implementation Integrity
- **Impact:** Linha `718` tem `label={c.detail ? undefined : undefined}` (código morto); linha `1119` não desabilita durante `handleFinishWizard`, permitindo cliques duplos se a requisição demorar.
- **Recommendation:** Remover a prop redundante na linha `718` e adicionar estado `finishing` ao botão na linha `1119`.
- **Suggested command:** `$impeccable polish`

#### [P2] `ProductsView.jsx:166` usa `alt="Foto"` genérico nas miniaturas do formulário
- **Location:** `frontend/src/views/ProductsView.jsx:166`
- **Category:** Accessibility
- **Impact:** Múltiplas fotos enviadas são anunciadas de forma idêntica ("Foto") para leitores de tela.
- **WCAG/Standard:** WCAG 2.1 SC 1.1.1 Non-text Content
- **Recommendation:** Usar `alt={\`Pré-visualização da foto ${idx + 1}\`}`.
- **Suggested command:** `$impeccable polish`

---

### P3 — Polish

#### [P3] Miniaturas `<img>` sem `loading="lazy"` e `decoding="async"`
- **Location:** `frontend/src/views/ProductsView.jsx:166,197`
- **Category:** Performance
- **Impact:** Impacto mínimo com poucos produtos, mas degrada decodificação quando há muitos aparelhos com várias fotos.
- **Recommendation:** Adicionar `loading="lazy" decoding="async"` nas tags `<img>` de `.thumb`.
- **Suggested command:** `$impeccable optimize`

#### [P3] Ícones decorativos em botões sem `aria-hidden="true"`
- **Location:** `frontend/src/App.jsx:152`, `frontend/src/views/*.jsx` (ícones `lucide-react` dentro de botões com texto)
- **Category:** Accessibility
- **Impact:** Baixo impacto pois `lucide-react` gera SVGs sem `<title>`, mas `aria-hidden="true"` garante silêncio em todos os leitores de tela.
- **Recommendation:** Passar `aria-hidden="true"` nos ícones decorativos em botões que já possuem rótulo textual.
- **Suggested command:** `$impeccable polish`

---

## Patterns & Systemic Issues

1. **Desalinhamento sistêmico snake_case vs camelCase entre Store e Views legadas:** `OverviewView.jsx` (`created_at`, `j.type`) e `ConversationsView.jsx` (`offer_amount`, `requested_via`, `created_at`) ainda usam nomes antigos enquanto `src/store.js` entrega camelCase.
2. **Controles de formulário desvinculados de `<label>` em 5 arquivos JSX:** Quase todos os `<label>` nos formulários não usam `htmlFor`/`id` nem envolvem o input diretamente (`ProductsView`, `SettingsView`, `SetupWizard`, `ConversationsView`, `AdvancedToolsView`).
3. **Handlers `onClick` inline sem `try/catch` nem estado `busy`:** Padrão recorrente em botões secundários (`OverviewView`, `ListingsView`, `SettingsView`, `AdvancedToolsView`), causando rejeições não tratadas quando o backend retorna 400/409.
4. **Cores literais espalhadas e falta de mídia de acessibilidade (`prefers-reduced-motion`, `dark mode`):** Concentradas em `styles.css` e estilos inline pontuais.

---

## Positive Findings

- **Zero overflow horizontal real (`ov = 0px`)** medido em Chromium headless em **todas as 7 abas** e no **SetupWizard** em todas as resoluções (`320x640`, `390x844`, `768x1024`, `1280x800`, `1440x900`), com `.table-wrap { overflow-x: auto }` protegendo tabelas largas.
- **`impeccable detect` limpo (`0` achados)** tanto estaticamente em `frontend/src/` quanto em renderização viva (`1280x800` e `390x844`).
- **Semântica de landmarks sólida em `App.jsx`:** Uso correto de `<aside>`, `<nav>`, `<header>`, `<main>`, botões `<button type="button">` (sem `<div>` clicável) e foco visível via `:focus-visible` (`styles.css:439-446`).
- **Separação honesta de estado comercial e modo assistido:** `ListingsView.jsx` (pacote assistido somente-leitura, confirmação em `handleSold`), `LabIntegrationsPanel.jsx`, `SetupWizard.jsx` (Etapa G `readiness`, tradução de erros técnicos para PT-BR) e `AdvancedToolsView.jsx` (Núcleo Cooperativo com dados reais sem métricas inventadas) demonstram excelente integridade de produto.

---

## Recommended Actions

1. **[P0] `$impeccable harden`**: Corrigir `OverviewView.jsx` (separar publicados vs rascunhos no KPI, usar `j.kind ?? j.type`, `ap.createdAt ?? ap.created_at`), `ConversationsView.jsx` (`offerAmount` em centavos `/ 100`, `requestedVia`, `createdAt`) e envolver todos os botões assíncronos em `OverviewView`, `ListingsView`, `SettingsView` e `AdvancedToolsView` com `try/catch` + `busy` + resultado real de `testSkill`.
2. **[P1] `$impeccable harden`**: Associar todos os `<input>`, `<select>` e `<textarea>` aos seus `<label>` via `htmlFor`/`id` ou `aria-label` em `ProductsView`, `ConversationsView`, `SettingsView`, `AdvancedToolsView` e `SetupWizard`.
3. **[P1] `$impeccable colorize`**: Corrigir contraste de `.bubble.out` timestamp (`>= 4.5:1`) e `--text-muted` (`#475569`), e consolidar tokens CSS com suporte a `prefers-color-scheme: dark`.
4. **[P1] `$impeccable animate`**: Adicionar `@media (prefers-reduced-motion: reduce)` em `frontend/src/styles.css`.
5. **[P1] `$impeccable adapt`**: Melhorar `.wizard-steps` no mobile (`<= 640px`), tamanho de toque de botões/checkboxes e adicionar breakpoint intermediário de tablet.
6. **[P2] `$impeccable optimize`**: Aplicar `React.lazy` em `SetupWizard`, `AdvancedToolsView` e `SettingsView`, pausar polling quando `document.visibilityState === 'hidden'` e adicionar `loading="lazy"` nas miniaturas de `ProductsView`.
7. **[P2] `$impeccable polish`**: Adicionar `aria-current="page"` na sidebar, `aria-label` no botão de refresh de `OverviewView`, corrigir hierarquia `h1 -> h2` e `alt` descritivo em `ProductsView`.

> You can ask me to run these one at a time, all at once, or in any order you prefer.
>
> Re-run `$impeccable audit` after fixes to see your score improve.
