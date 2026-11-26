# Relatório de QA Black-Box — Rodada 2 (Fase 8 — Pós-Correções)

- **Executor:** `blackbox-qa` (estritamente caixa-preta pela interface web renderizada, sem leitura de `src/` ou `frontend/src/`, sem chamadas HTTP diretas de substituição e sem manipulação do SQLite)
- **Alvo testado:** `http://127.0.0.1:4198` (instância limpa e descartável com `DESAPEGA_DATA_DIR` temporário, encerrada e removida ao final)
- **Motores independentes executados:**
  1. **Playwright** (Chromium headless) — bateria completa de reteste + matriz responsiva 5 viewports + persistência pós-F5 e pós-reinício
  2. **`agent-browser` 0.43.0** — navegação independente, snapshot interativo e captura (`r2-agent-browser-home.png`)
  3. **`vibium` (WebDriver BiDi)** — navegação (`vibium go`, exit 0), inspeção de árvore de acessibilidade (`vibium a11y-tree`, exit 0) e captura (`vibium screenshot -o`, exit 0 -> `r2-vibium-home.png`)
- **Nota metodológica:** Testes de responsividade (**320px, 390px, 768px, 1280px e 1440px**) foram realizados via **emulação de viewport** em Chromium desktop, não em aparelhos móveis físicos.
- **Evidências:**
  - Screenshots PNG: `qa-audit/blackbox-round2/screenshots/`
  - Logs consolidados: `qa-audit/blackbox-round2/console-network-logs.json`

---

## Veredito Item a Item (Reteste da Rodada 1 + Persistência)

| ID / Item | Critério Retestado | Status | Evidência e Observação Real |
|---|---|---|---|
| **P1-01** | Layout 320px / 390px / 768px no Wizard e no painel (`Publicação real/Rascunho` e badge do Wizard não cortados, `scrollWidth <= innerWidth`) | **PASSOU** | Em **320px** e **390px**, `scrollWidth === innerWidth`, `offscreenNonTableCount === 0` e `overlapCount === 0`. No Wizard 320px, o badge `Requer homologação real` fica integralmente visível (`left=23, right=181 <= 320`). No painel, o menu superior compacto (`asideHeight=162px`) usa navegação horizontal rolável e mantém `Publicação real / Rascunho` íntegro em linha dedicada. Evidências: `r2-wizard-320px.png`, `r2-resp-320px-visao-geral.png`, `r2-resp-768px-visao-geral.png`. |
| **P1-02** | Título de 500 caracteres em `Produtos` — limite/mensagem e `scrollWidth <= innerWidth` em 1280px | **PASSOU** | Campo `Título do anúncio *` aplica `maxlength="140"` (colar/preencher 500 chars limita automaticamente para 140 chars) e o texto contínuo `XXX...` quebra corretamente dentro do card em 1280px (`scrollWidth=1280 === innerWidth=1280`, `overflowX=false`). Evidência: `r2-p1-02-long-title.png`. |
| **P1-03** | Labels programáticos em `Produtos`, `Configurações` e `Ferramentas avançadas` + nome acessível no botão atualizar na `Visão Geral` | **PASSOU** | `unlabeledInputsCount = 0` em todas as telas (`Produtos`, `Configurações`, `Ferramentas avançadas`) — todos os campos de `Produtos` foram preenchidos via `getByLabel()`. Botão atualizar (`↻`) na `Visão Geral` possui `aria-label="Atualizar painel"` e `title="Atualizar painel"`, confirmado independentemente por Playwright, `agent-browser` (`button "Atualizar painel" [ref=e6]`) e `vibium a11y-tree`. |
| **P2-01** | `Fila recente` após criar celular e preparar anúncio (nome em PT-BR + status traduzido `Preparado`) | **PASSOU** | Exibe `Preparar anúncio (FACEBOOK)` → `Preparado` e `Preparar anúncio (OLX)` → `Preparado`. Zero parênteses órfãos e zero `prepared` em inglês. Evidência: `r2-p2-01-fila-recente.png`. |
| **P2-02** | Formulário vazio e preço `<= 0` (`-500`, `0`) em `Produtos` mostram erro inline em PT-BR | **PASSOU** | Vazio exibe alerta inline `"Informe o título do anúncio com pelo menos 5 caracteres."`; preço `-500` e `0` exibem `"Informe um preço pedido válido maior que R$ 0,00."`. Evidências: `r2-p2-02-empty.png`, `r2-p2-02-negative.png`, `r2-p2-02-zero.png`. |
| **P2-03** | Checkboxes alinhados e alerta claro em `Preparar modelo local` sem consentimento (`Configurações`) | **PASSOU** | Todos os 6 checkboxes da tela estão alinhados horizontalmente (`display: flex; flex-direction: row`). Clicar em `Preparar modelo local` sem consentimento exibe alerta vermelho no topo e texto abaixo do botão: `"Autorize a instalação do runtime portátil."`. Evidência: `r2-p2-03-config.png`. |
| **P2-04** | Tabelas em `Anúncios` e `Ferramentas` navegáveis sem estourar a página em 320px/390px | **FALHOU** | Embora `scrollWidth === innerWidth` (a página não gera overflow horizontal), **visualmente a tabela em `Anúncios` é esmagada coluna a coluna em 320px e 390px**, quebrando cabeçalhos e valores letra por letra verticalmente (`P/r/o/d/u/t/o`, `Pl/a/t/a/f/o/r/m/a`, `F/A/C/E/B/O/O/K`, `iP/ho/ne/13...`). Até mesmo em 1280px (`r2-p3-03-after-vendido.png`), `FACEBOOK` quebra para `FACEBOO` / `K`. Falta largura mínima (`min-width`) na `<table>` dentro do container rolável `.table-scroll` e `white-space: nowrap` em colunas curtas. Evidências: `r2-resp-320px-anuncios.png`, `r2-resp-390px-anuncios.png`, `r2-p3-03-after-vendido.png`. |
| **Persistência (F5 + Reinício)** | Persistência de `iPhone 13 128GB bateria 87%` e anúncios OLX/Facebook após F5 e reinício do servidor no mesmo `tempDir` | **PASSOU** | Após F5 e após encerrar e reiniciar `node src/server.js` no mesmo `DESAPEGA_DATA_DIR`: não retorna ao Assistente Inicial (`showsWizard=false`), produto (`iPhone 13 128GB bateria 87%`, agora exibindo `Bateria 87%` com `%`) e anúncios OLX + FACEBOOK persistem integralmente. Evidências: `r2-post-restart-dashboard.png`, `r2-post-restart-produtos.png`, `r2-post-restart-anuncios.png`. |
| **Confirmação independente (`agent-browser`)** | Execução real contra `http://127.0.0.1:4198` | **PASSOU** | `agent-browser 0.43.0` navegou, capturou árvore interativa com todos os 7 botões de menu + `button "Atualizar painel"` e salvou `r2-agent-browser-home.png`. |
| **Confirmação independente (`vibium`)** | Execução real contra `http://127.0.0.1:4198` | **PASSOU** | `vibium` navegou via WebDriver BiDi (`go` exit 0), extraiu `a11y-tree` completo confirmando landmarks (`complementary`, `navigation`, `banner`, `main`) e `Atualizar painel` (exit 0), e salvou `r2-vibium-home.png` (`screenshot -o`, exit 0). |

---

## Itens Residuais / Observações Menores (Não Bloqueantes)

1. **[P2-04 — Ainda aberto]** Tabela `Anúncios` sem `min-width` + `overflow-wrap: anywhere` esmaga texto verticalmente letra-a-letra em **320px** e **390px** (`r2-resp-320px-anuncios.png`, `r2-resp-390px-anuncios.png`) e quebra `FACEBOO` / `K` até em **1280px** (`r2-p3-03-after-vendido.png`). Correção recomendada: definir `min-width` (ex.: `640px`) na tabela dentro de `.table-scroll` e evitar quebra no meio da palavra em colunas de cabeçalho/plataforma.
2. **[P2-05 — Inalterado, baixo impacto]** Recarregar (F5) a partir de `Produtos` preserva todos os dados, mas retorna para `Visão Geral` (`http://127.0.0.1:4198/` sem rota/hash).
3. **[P3-02 — Parcialmente corrigido]** `WhatsApp: Desconectado` e `Preparado` foram corrigidos para PT-BR; apenas o badge verde `deterministic` em `Configurações -> Inteligência Artificial` segue em inglês (`r2-p2-03-config.png`).
4. **[P3-01 e P3-03 — Confirmados corrigidos]** `Bateria 87%` exibe o `%` corretamente (`r2-j2-iphone-saved.png`), e anúncio marcado como `Vendido` remove `Preparar publicação` e desabilita `Vendido`, pausando o anúncio vinculado (`r2-p3-03-after-vendido.png`).

---

## Logs de Console e Rede (Rodada 2)

- **Console errors/warnings (Playwright):** 0
- **Exceções JS (`pageerror`):** 0
- **HTTP >= 400:** 0

## Limpeza Pós-Teste

- Servidor da porta `4198` encerrado.
- Diretório temporário `DESAPEGA_DATA_DIR` removido (`TEMP_DIR_R2_REMOVED=yes`).
- Nenhum dado real em `%LOCALAPPDATA%\Desapega` foi tocado.
