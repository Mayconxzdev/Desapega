# Relatório de QA Black-Box Independente — Desapega Hybrid (Fases 3, 4 e 5)

- **Executor:** `blackbox-qa` (teste estritamente caixa-preta via navegador, sem leitura de código-fonte, sem chamadas HTTP diretas de substituição e sem manipulação de banco SQLite)
- **Alvo testado:** `http://127.0.0.1:4197` (instância isolada e descartável com `DESAPEGA_DATA_DIR` temporário, encerrada e removida ao término)
- **Ferramenta:** Playwright (Chromium headless, Windows 11 x64, Node v22.23.2)
- **Nota metodológica (Fase 5):** Todos os testes responsivos (**320px, 390px, 768px, 1280px e 1440px**) foram executados por **emulação de viewport** no Chromium desktop, **não** em aparelhos móveis físicos.
- **Evidências:**
  - Screenshots (58 arquivos PNG): `qa-audit/blackbox/screenshots/`
  - Logs consolidados de console e rede: `qa-audit/blackbox/console-network-logs.json`

---

## Resumo de Classificação das Jornadas e Fases

| Fase / Jornada | Critério Avaliado | Status | Resumo Objetivo |
|---|---|---|---|
| **Fase 3 — Jornada 1 (Persona Iniciante)** | Percorrer Assistente Inicial (Etapas A–G), compreender instruções, confirmar regras e chegar ao painel | **PASSOU** *(com ressalvas P3)* | Fluxo completo sem erros JS/HTTP; telas explicam claramente segurança e modo rascunho. Ressalvas de polimento: termo `deterministic` na Etapa G, botão colado no texto, `Concluir depois` redundante na Etapa G e banner da Etapa B persistindo nas etapas C–F. |
| **Fase 3 — Jornada 2 (Persona Operador/Vendedor)** | Cadastrar celular pela UI, confirmar em Produtos e Anúncios, F5 e persistência após reinício do servidor no mesmo `tempDir` | **PASSOU** | Cadastro do `iPhone 13 128GB bateria 87%` (R$ 1.900 / mín. R$ 1.750), geração dos rascunhos OLX + Facebook, F5 e reinício completo do servidor preservaram 100% dos dados sem retornar ao Assistente Inicial. Ressalva menor: exibição `Bateria 87` sem `%`. |
| **Fase 3 — Jornada 3 (Persona Explorador)** | Navegar pelas 7 abas e testar botões interativos visíveis | **PASSOU** *(com defeitos P2/P3)* | Todas as 7 abas carregam sem exceções. Pausar/retomar automação, salvar preferências, salvar IA, criar backup SHA-256, criar rascunho de lab, benchmark EvalEngine, diagnóstico completo (leva ~2–3s) e baixa por venda (pausando anúncio vinculado) funcionam. Defeitos encontrados: `Fila recente` exibe `(facebook)`/`(olx)` sem nome de tarefa e `prepared` em inglês; checkboxes desalinhados em `Configurações`; botão `Vendido` permanece ativo após venda. |
| **Fase 4 — Adversarial pela UI** | Entradas vazias, preço negativo/zero/texto, mínimo > preço, título 500 chars, cliques repetidos, XSS e F5 durante navegação | **FALHOU** | Bloqueio de vazio/negativo/zero/texto funciona, mínimo > preço exibe erro claro em PT-BR (`Limite de negociação inválido.`), 3 cliques rápidos criam apenas 1 registro e XSS é escapado. **Falhas:** título de 500 chars é aceito sem limite e quebra o layout desktop com overflow horizontal (`scrollWidth=1476 > 1280`); vazio/negativo/zero dependem de tooltip HTML5 nativo (em inglês em browser en-US) sem mensagem inline PT-BR; F5 perde a aba ativa. |
| **Fase 5 — Responsividade & Acessibilidade** | 320px, 390px, 768px, 1280px e 1440px (emulação de viewport): overflow, corte, sobreposição e teclado (Tab) | **FALHOU** | Em 1280px e 1440px o layout base não tem overflow horizontal e o foco de teclado (`Tab`) tem anel visível (`2px solid`, 0 elementos sem foco). **Falhas:** em 320px/390px/768px o cabeçalho/menu ocupa >50% da altura da tela sem colapsar e em **320px** corta `Publicação real / Rascunho` (`right=356px`) e o badge `Requer homologação real` no Wizard; tabelas em `Anúncios`/`Ferramentas` deixam ações fora da tela em 320px/390px; **11 inputs em `Produtos` e 3 `<select>`** não têm associação programática de `<label>`; botão de atualizar (`↻`) em `Visão Geral` não tem nome acessível. |

---

## Inventário de Achados (P0–P3)

### P0 — Crítico / Bloqueador
Nenhum achado P0 identificado. Não houve crashes, telas em branco, exceções JS não tratadas (`pageerror`), erros HTTP 5xx ou perda de dados em recarregamento/reinício do servidor.

---

### P1 — Alto

#### [P1-01] Layout mobile/tablet quebrado no cabeçalho/menu (320px, 390px e 768px) e badge cortado no Assistente Inicial (320px)
- **Onde:** Todas as telas principais em `<= 768px` e Assistente Inicial em `320px` (emulação de viewport).
- **Observado:** Em vez de um menu recolhível (hambúrguer), o menu lateral vira uma faixa horizontal superior com 3 colunas fixas contendo o logo à esquerda, os 7 itens empilhados verticalmente ao centro (~350px de altura) e `Publicação real / Rascunho` à direita.
  - Em **320px**, `Publicação real` e `Rascunho` ultrapassam a borda direita (`right=356px > innerWidth=320px`), ficando visualmente cortados (`Publica...`, `Rasc...`).
  - Em **320px** no Assistente Inicial, o badge amarelo `Requer homologação real` é cortado à direita (`Requer homologação re...`) e há 1 sobreposição detectada.
  - Em **768px**, a barra superior ainda ocupa ~330px de altura e `Publicação real` encosta no item ativo `Visão Geral`.
- **Evidências:**
  - `qa-audit/blackbox/screenshots/05-resp-320px-visao-geral.png`
  - `qa-audit/blackbox/screenshots/05-resp-390px-visao-geral.png`
  - `qa-audit/blackbox/screenshots/05-resp-768px-visao-geral.png`
  - `qa-audit/blackbox/screenshots/05-resp-320px-wizard.png`

#### [P1-02] Título de 500 caracteres aceito sem validação e quebra o layout com overflow horizontal no desktop
- **Onde:** `Produtos -> Cadastrar celular -> Título do anúncio *`.
- **Observado:** Submeter `Smartphone Ultra ` + 483 caracteres `X` (500 chars) foi aceito com `"Celular cadastrado com sucesso."`. Na lista `Celulares cadastrados`, o texto contínuo não sofre quebra de linha (`overflow-wrap: anywhere` / `word-break`), atravessa a borda do card e provoca overflow horizontal na página desktop em **1280px** (`scrollWidth = 1476px > innerWidth = 1280px`), deixando a barra superior branca desalinhada à direita.
- **Evidência:** `qa-audit/blackbox/screenshots/04-adv-long-title-500.png`

#### [P1-03] Acessibilidade: campos de formulário sem `<label>` programático e botão de ícone sem nome acessível
- **Onde:** `Produtos` (11 campos), `Configurações` (1 `<select>`), `Ferramentas avançadas` (2 `<select>`), `Visão Geral` (botão `↻`).
- **Observado:**
  - Todos os 11 campos visíveis de `Cadastrar celular` em `Produtos` não possuem `<label for="...">`, encapsulamento em `<label>` ou `aria-label`. Leitores de tela não anunciam o propósito dos campos.
  - O mesmo ocorre em 1 `<select>` de `Configurações` (`Modo de operação`) e 2 `<select>` do `Teach Studio` em `Ferramentas avançadas`.
  - Na `Visão Geral`, o botão de atualizar (`↻`) ao lado de `Pausar automação` renderiza apenas `<svg>` sem texto, `aria-label` ou `title`.
- **Evidências:** `qa-audit/blackbox/screenshots/01-dashboard-after-onboarding.png`, `qa-audit/blackbox/screenshots/03-tab-produtos.png`

---

### P2 — Médio

#### [P2-01] Card `Fila recente` exibe título de tarefa ausente (`(facebook)` / `(olx)`) e status em inglês (`prepared`)
- **Onde:** `Visão Geral -> Fila recente` (após criar rascunhos de anúncios).
- **Observado:** Os itens da fila são exibidos como `(facebook)` e `(olx)` — faltando o nome/tipo da tarefa antes dos parênteses — e o selo de status aparece em inglês como `prepared`.
- **Evidência:** `qa-audit/blackbox/screenshots/05-resp-1280px-visao-geral.png`

#### [P2-02] Validações de campos vazios e preço negativo/zero dependem apenas de tooltip nativo HTML5 (sem erro inline em PT-BR)
- **Onde:** `Produtos -> Cadastrar celular`.
- **Observado:** Ao clicar em `Salvar celular` com formulário vazio, preço `-500` ou preço `0`, o envio é bloqueado pelo navegador, mas não há banner/mensagem inline própria da aplicação em português (em ambiente Chromium `en-US`, o navegador expõe `"Please fill out this field."`). Em contraste, `mínimo (2000) > preço pedido (1000)` aciona validação de backend (`HTTP 400`) e exibe mensagem clara em PT-BR (`"Limite de negociação inválido."`).
- **Evidências:** `qa-audit/blackbox/screenshots/04-adv-empty-submit.png`, `qa-audit/blackbox/screenshots/04-adv-negative-price.png`, `qa-audit/blackbox/screenshots/04-adv-zero-price.png`, `qa-audit/blackbox/screenshots/04-adv-min-gt-price.png`

#### [P2-03] Checkboxes desalinhados e feedback ausente ao tentar `Preparar modelo local` sem autorização
- **Onde:** `Configurações -> Inteligência Artificial -> Preparar IA local automaticamente`.
- **Observado:** Os dois checkboxes (`Autorizar instalação portátil do Ollama...` e `Preparar modelo com visão...`) aparecem empilhados acima do próprio texto, em desacordo visual com os checkboxes alinhados horizontalmente logo acima na mesma seção. Além disso, clicar em `Preparar modelo local` sem marcar a autorização recebe `{"state":"blocked","reason":"runtime_consent_required"}` do servidor, mas não exibe um banner claro de alerta no topo da tela explicando que é preciso marcar a caixa primeiro.
- **Evidência:** `qa-audit/blackbox/screenshots/03-tab-configuracoes.png`

#### [P2-04] Colunas de ação em tabelas ficam fora da área visível em viewports móveis (320px e 390px)
- **Onde:** `Anúncios` e `Ferramentas avançadas` em `320px` e `390px`.
- **Observado:** Embora `documentElement.scrollWidth === innerWidth` (tabelas contidas em container rolável), as colunas finais com botões de ação (`Preparar publicação`, `Editar`, `Retomar` até `right=559px` em `Anúncios`; `Testar MCP`, `Testar`, `Compatível` até `right=491px` em `Ferramentas avançadas`) ficam ocultas fora da viewport inicial sem dica visual de rolagem horizontal nem adaptação em cards.
- **Evidência:** `qa-audit/blackbox/screenshots/05-resp-320px-anuncios.png`

#### [P2-05] Recarregar a página (F5) sempre retorna para `Visão Geral`
- **Onde:** Navegação geral do painel (`http://127.0.0.1:4197/`).
- **Observado:** Trocar de aba não atualiza URL ou hash. Pressionar F5 em `Produtos`, `Anúncios` ou `Configurações` preserva os dados salvos, mas redireciona sempre para `Visão Geral`.

---

### P3 — Baixo

#### [P3-01] Exibição da saúde da bateria omite o símbolo `%`
- **Onde:** `Produtos -> Celulares cadastrados`.
- **Observado:** O campo `Saúde da bateria` traz placeholder `85%`. Ao preencher `87%`, o card salvo renderiza `R$ 1.900,00 • 128GB • Bateria 87` (sem `%`).
- **Evidência:** `qa-audit/blackbox/screenshots/02-produto-saved.png`

#### [P3-02] Mistura de termos em inglês e capitalização inconsistente na UI em PT-BR
- **Onde:** Múltiplas telas.
- **Observado:**
  - Cabeçalho global: `WhatsApp: Off` (enquanto os cards usam `Desconectado`).
  - Assistente Inicial Etapa G (`IA: deterministic`) e `Configurações` (selo verde `deterministic`), enquanto `Ferramentas avançadas` traduz como `Determinístico`.
  - `Ferramentas avançadas -> Núcleo Cooperativo`: `healthy` e `(fixture)`.
  - `Anúncios -> Publicação assistida`: botão `Copiar preço (r$)` com `r$` minúsculo.
  - `Configurações -> Contas Conectadas`: `FACEBOOK` em caixa alta (vs. `Facebook Marketplace` na `Visão Geral`).
- **Evidências:** `qa-audit/blackbox/screenshots/01-onboarding-etapa-G.png`, `qa-audit/blackbox/screenshots/03-tab-configuracoes.png`, `qa-audit/blackbox/screenshots/03-action-anuncio-preparar.png`

#### [P3-03] Anúncio já marcado como `Vendido` mantém botões `Preparar publicação` e `Vendido`
- **Onde:** `Anúncios`.
- **Observado:** Ao clicar em `Vendido` e confirmar o diálogo nativo, o anúncio `FACEBOOK` muda corretamente para `Vendido` e o anúncio `OLX` vinculado é pausado automaticamente (`Pausado`). Contudo, a linha do anúncio `FACEBOOK` já vendido continua exibindo os botões `Preparar publicação` e `Vendido`.
- **Evidência:** `qa-audit/blackbox/screenshots/03-action-anuncio-vendido.png`

#### [P3-04] Polimento de UX no Assistente Inicial, Anúncios, Produtos e ações silenciosas
- **Observado:**
  1. **Etapa G (`Conclusão`):** botão `Concluir depois` continua no rodapé ao lado de `Ir para o Painel Principal`, e `Ir para o Painel Principal` fica colado sem espaçamento vertical abaixo do texto `Canal do vendedor...` (`01-onboarding-etapa-G.png`).
  2. **Etapas C–F:** banner azul `"Todos os componentes locais foram preparados com sucesso."` disparado na Etapa B permanece visível ao avançar pelas etapas C, D, E e F (`01-onboarding-etapa-F.png`).
  3. **`Anúncios -> Publicação assistida`:** campos de linha única (`Título`, `Preço (R$)`, URL) usam `<textarea>` com alça de redimensionamento, e os painéis `Editar anúncio` e `Publicação assistida` podem ficar abertos simultaneamente empilhados (`03-action-anuncio-preparar.png`).
  4. **`Produtos`:** oferece `Preparar OLX + Facebook` e `Só OLX`, sem botão equivalente `Só Facebook`.
  5. **`Visão Geral`:** contador `Anúncios (OLX / FB)` mostrou `1` quando havia 1 anúncio em `Rascunho` e 1 `Pausado` (enquanto `Anúncios` listava `(2)`), sem explicitar que exclui pausados.
  6. **Feedback silencioso:** clicar em `Executar fila agora` (com fila vazia) na `Visão Geral` ou em `Salvar autorizações` em `Ferramentas avançadas` não apresentou toast/banner claro confirmando a ação; em `Executar diagnóstico completo`, o resultado JSON leva ~2–3s e aparece sem indicador de carregamento perceptível na parte inferior.

---

## Matriz de Medições — Fase 5 (Emulação de Viewport)

| Viewport (emulado) | Aba / Tela | `scrollWidth` / `innerWidth` | `overflowX` (página) | Elementos fora da viewport (`right > innerWidth`) | Sobreposições | Botões sem rótulo | Inputs sem `<label>` | Foco `Tab` sem anel |
|---|---|---|---|---:|---:|---:|---:|---:|
| **320x640** | Visão Geral | 320 / 320 | Não | 2 (`Publicação real`, `Rascunho` em `right=356`) | 0 | 1 | 0 | 0 / 18 |
| **320x640** | Produtos | 320 / 320 | Não | 2 (`Publicação real`, `Rascunho`) | 0 | 0 | 11 | — |
| **320x640** | Anúncios | 320 / 320 | Não | 9 (header + botões de tabela até `right=559`) | 0 | 0 | 0 | — |
| **320x640** | Configurações | 320 / 320 | Não | 2 (`Publicação real`, `Rascunho`) | 0 | 0 | 1 | — |
| **320x640** | Ferramentas avançadas | 320 / 320 | Não | 89 (header + tabelas até `right=491`) | 0 | 0 | 2 | — |
| **320x640** | Assistente Inicial | 320 / 320 | Não | 0 (badge cortado visualmente no card) | 1 | 0 | 0 | — |
| **390x844** | Visão Geral / Produtos / Config. | 390 / 390 | Não | 0 | 0 | 1 (VG) | 11 (Prod) / 1 (Cfg) | 0 / 18 |
| **390x844** | Anúncios / Ferramentas | 390 / 390 | Não | 5 (`right=559`) / 62 (`right=491`) | 0 | 0 | 0 / 2 | — |
| **768x1024** | Todas as 5 abas | 768 / 768 | Não | 0 (mas menu superior ocupa ~330px) | 0 | 1 (VG) | 11 / 1 / 2 | 0 / 18 |
| **1280x800** | Todas as 5 abas (dados normais) | 1280 / 1280 | Não | 0 *(com título 500 chars: **1476 / 1280 = SIM**)* | 0 | 1 (VG) | 11 / 1 / 2 | 0 / 18 |
| **1440x900** | Todas as 5 abas | 1440 / 1440 | Não | 0 | 0 | 1 (VG) | 11 / 1 / 2 | 0 / 18 |

---

## Logs de Console e Rede (Resumo)

- **Exceções JS (`pageerror`):** 0 em todas as fases.
- **Erros HTTP 5xx:** 0 em todas as fases.
- **Erros HTTP 4xx registrados (ambos validações esperadas com feedback na UI):**
  1. `POST /api/sales/live-mode` → `400 Bad Request` ao tentar ativar modo real sem conta conectada (UI exibiu banner vermelho claro em PT-BR).
  2. `POST /api/products` → `400 Bad Request` (`{"error":"Limite de negociação inválido."}`) ao enviar mínimo `2000` > preço pedido `1000` (UI exibiu banner claro em PT-BR).
- **Detalhes completos:** `qa-audit/blackbox/console-network-logs.json`.

---

## Limpeza Pós-Teste

- Processo do servidor na porta `4197` encerrado.
- Diretório temporário isolado (`DESAPEGA_DATA_DIR`) removido integralmente (`TEMP_DIR_REMOVED=yes`).
- Nenhum dado real em `%LOCALAPPDATA%\Desapega` foi acessado ou modificado.
