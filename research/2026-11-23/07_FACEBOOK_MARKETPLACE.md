# Pesquisa Técnica: Automação de Vendedor no Facebook Marketplace para o Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Automação *seller-side* (publicação, edição, encerramento, inbox/Messenger), auditoria de repositórios MCP/Playwright/Extensões Chrome/Crosslisters e comparação crítica com `src/platforms/adapters.js` e `src/platforms/registry.js` do Desapega Hybrid.  
**Regra de Conformidade:** Nenhuma técnica de contorno de CAPTCHA, anti-bot, MFA/2FA ou bloqueio de conta é proposta. Fluxos sensíveis operam em **modo assistido (Human-in-the-Loop)**.

---

## 1. Realidade da Plataforma: Por que não existe API Pública para Vendedor PF

A Meta **não disponibiliza uma API pública oficial** para vendedores individuais (C2C / Pessoa Física) publicarem, editarem, marcarem como vendido ou responderem mensagens de compradores no Facebook Marketplace.
- **API oficial de Commerce / Catalog:** Restrita a lojas comerciais aprovadas (Commerce Manager / Page Shops) e **não** cobre anúncios pessoais em `facebook.com/marketplace/create/item` nem conversas pessoais do Marketplace Inbox.
- **Consequência prática:** Todo o ecossistema de automação *seller-side* (tanto ferramentas comerciais como **Vendoo, Crosslist, Flyp, List Perfectly** quanto projetos open-source) divide-se em duas arquiteturas:
  1. **Extensão Chrome (Manifest V3) injetada na aba autenticada do usuário** — padrão dominante em crosslisters comerciais porque reutiliza a sessão, fingerprint e IP residencial reais do navegador do vendedor, reduzindo drasticamente bloqueios.
  2. **Automação local via Playwright/Selenium com perfil persistente** — viável para operação local assistida, porém mais sensível a mudanças de DOM do React e a limites de taxa (*rate limits*) se rodar sem pausas humanas.
  3. **Replay de GraphQL privado (`POST /api/graphql/` com `doc_id` + cookies)** — extremamente frágil (`doc_id` muda frequentemente) e de alto risco para a conta.

---

## 2. Auditoria de Repositórios Avaliados (Facebook Marketplace)

> **Nota de Verificação:** Separação estrita entre repositórios encontrados e verificados publicamente vs. identificadores não indexados/privados/inexistentes, e entre capacidades **comprovadas** vs. **alegadas**.

| Repositório / Projeto | URL | Licença | Última Atividade / Status | Escopo Real (Comprovado vs. Alegado) | Recomendação para Desapega |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`noobsplzwin/marketplace-lister-mcp`** | https://github.com/noobsplzwin/marketplace-lister-mcp | Não especificada explicitamente no root (`LICENSE` ausente/não verificada nos índices) | Ativo (**2025–2026**) | **Comprovado:** Servidor MCP em TypeScript + Playwright. Ferramentas: `fb_login`, `fb_login_status`, `scan_items` (fotos locais), `search_comps` (pesquisa de preços), `create_listing` (preenche formulário e **para na etapa de revisão com screenshot para aprovação humana**), `publish_listing` (só publica após confirmação explícita) e `list_my_listings`. **Não faz inbox/chat.** | **Alta relevância (Referência Arquitetural).** Valida o padrão *stage + screenshot + human approval* que o Desapega já adota, embora sem licença OSI clara (não copiar código diretamente). |
| **`Stathsh/sell-hub-public`** | Não encontrado no GitHub | N/A | Inexistente / Privado / Removido | **Não verificável.** Nenhuma indexação pública encontrada para `Stathsh/sell-hub-public`. | **Descartar** (repo inacessível/inexistente). |
| **`Gunnerhillin/FBOT`** | Não encontrado no GitHub | N/A | Inexistente / Privado / Removido | **Não verificável.** Nenhuma indexação pública encontrada para `Gunnerhillin/FBOT`. | **Descartar** (repo inacessível/inexistente). |
| **`opsec-bot/facebook-mcp`** | Não encontrado com esse nome exato (`opsec-bot` existe, repo `facebook-mcp` não indexado) | N/A | Inexistente / Privado | **Não verificável.** Outros `facebook-mcp` públicos (como `HasData/facebook-mcp` e `Livia-Zaharia/just_facebook_mcp`) são para páginas públicas/Graph API, **não** para Marketplace seller. | **Descartar** (não atende Marketplace seller). |
| **`ad449/facebook-marketplace-extensions`** | Não encontrado no GitHub | N/A | Inexistente / Privado / Removido | **Não verificável.** Nenhuma indexação pública encontrada para `ad449/facebook-marketplace-extensions`. | **Descartar** (repo inacessível/inexistente). |
| **`jdcodes1/facebook-marketplace-mcp`** | https://github.com/jdcodes1/facebook-marketplace-mcp | Verificar no repo | Ativo (2025–2026) | **Comprovado:** Servidor MCP Node.js 20+ que usa replay de GraphQL (`POST /api/graphql/` com `doc_id`) e extração de cookies do Chrome no macOS Keychain. Ferramentas: `search_listings`, `get_listing`, `monitor_search`. **Apenas leitura/busca (*buyer-side*); NÃO publica nem responde chat.** | **Descartar para escrita/seller** (serve apenas como referência de leitura GraphQL, e depende de macOS Keychain). |
| **`Scratchycarl/Facebook-Marketplace-AI-Auto-Reply`** | https://github.com/Scratchycarl/Facebook-Marketplace-AI-Auto-Reply | Verificar no repo | Ativo | **Comprovado:** Bot *seller-side* em Python + Playwright + SQLite (`bot_memory.db`) + LLM (Gemini) + **aprovação humana via Telegram** para negociação de preço/encontro. Agrupa mensagens rápidas do comprador e responde no inbox. **Não publica anúncios.** | **Alta relevância (Padrão de Inbox/HITL).** Excelente referência de arquitetura para fila de mensagens, memória SQLite e aprovação humana antes de negociar. |
| **`GeorgiKeranov/facebook-marketplace-bot`** | https://github.com/GeorgiKeranov/facebook-marketplace-bot | **GPL-3.0** | Não arquivado, mas **legado / quebrado com frequência** | **Comprovado:** Script Python + Selenium que lê CSV para deletar e republicar anúncios. Issues relatam quebras constantes de seletores e falha em cookies. | **Descartar** (Selenium frágil + licença GPL-3.0 copyleft). |
| **`bhlewka/Marketplace`** (`Facebook-marketplace-autolister`) | https://github.com/bhlewka/Marketplace | **Apache-2.0** | Legado | **Comprovado:** Auto-lister em Python/Selenium via CSV. Sofre da mesma fragilidade de seletores do React no Facebook. | **Referência secundária** apenas (Apache-2.0, mas Selenium legado). |
| **`aronk254/Facebook-Marketplace-Auto-Poster`** | https://github.com/aronk254/Facebook-Marketplace-Auto-Poster | **Sem licença explícita** | Ativo/Recente | **Comprovado:** Automação local usando perfil/sessão do Chrome já logada para publicar múltiplos itens e fotos sem pedir senha. | **Apenas referência conceitual** (sem licença open-source explícita). |
| **`tas33n/facebook-api-mcp`** | https://github.com/tas33n/facebook-api-mcp | **Sem licença publicada** | Recente | **Comprovado:** Wrapper Node.js + MCP para protocolos não oficiais de Messenger/Facebook via cookies. Não focado em publicação no Marketplace. | **Descartar** (sem licença e risco de protocolo não oficial no Messenger). |

---

## 3. Padrões Técnicos Críticos de Automação no Facebook Marketplace

### 3.1. Por que inputs comuns falham no React do Facebook
O frontend do Facebook Marketplace é construído em **React** com sistema próprio de eventos sintéticos (*SyntheticEvent*) e Fiber tree (além de editores ricos/Lexical no Messenger).
- Atribuir `el.value = texto` ou disparar `new Event('input')` simples **não atualiza o estado interno do React** — o campo parece preenchido na tela, mas o botão "Avançar"/"Publicar" permanece desabilitado.
- **Padrão técnico comprovado (Playwright / Extensão):**
  - Em Playwright, preferir `locator.fill()` ou `locator.pressSequentially()` (simula digitação real); quando um componente customizado ignorar `.fill()`, usar o *native prototype value setter* (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set`) seguido de `new InputEvent('input', { bubbles: true, inputType: 'insertText', data: value })` + `change` + `blur`.
  - No Messenger (`[role="textbox"][contenteditable="true"]`), usar foco + digitação simulada (`keyboard.type` / `pressSequentially`) em vez de `.fill()`, pois `contenteditable` gerenciado por Lexical/Draft.js frequentemente ignora `input.value`.

### 3.2. Arquitetura de Crosslisters Comerciais (Vendoo, Crosslist, Flyp)
Crosslisters comerciais evitam automação headless em servidor para Facebook Marketplace porque a Meta bloqueia IPs de datacenter e sessões sem histórico. O padrão consolidado é:
- **App/Painel local ou web** gerencia o catálogo mestre (fotos, título, descrição, preço).
- **Extensão Chrome (Manifest V3)** executa dentro da aba real do usuário já autenticada no Facebook, preenche o formulário de `/marketplace/create/item`, realiza upload de fotos e **pausa para revisão humana** antes da publicação final ou quando há campos específicos de categoria/localização.

---

## 4. Mapeamento Completo do Ciclo de Vida do Vendedor (Facebook Marketplace)

| Operação | Fluxo Real no Facebook Web | Restrições e Armadilhas da Plataforma | Fallback Seguro / Modo Assistido |
| :--- | :--- | :--- | :--- |
| **1. Autenticação / Sessão** | Login em `facebook.com` (com 2FA/MFA, aprovação de dispositivo, possível checkpoint). | Contas novas ou sem 2FA sofrem bloqueio/limite rápido; headless sem perfil persistente dispara checkpoint. | Janela visível (`headless: false`) via `connectAccount()`, aguardar login manual + 2FA e salvar `storageState` criptografado com DPAPI. |
| **2. Publicar (`publish`)** | `https://www.facebook.com/marketplace/create/item` — formulário React em etapas (Fotos -> Título/Preço/Categoria/Condição/Descrição -> Localização -> Opções de entrega/grupos -> Publicar). | **Rate limits ("Limit Reached"):** contas novas ou postagens em rajada sofrem restrição de 24h a 7+ dias. | Padrão `marketplace-lister-mcp`: preencher campos, **capturar screenshot de revisão**, exigir confirmação humana explícita antes de clicar em "Publicar". |
| **3. Fotos (`uploadPhotos`)** | `<input type="file">` (aceita múltiplas imagens; limite padrão de até 10 fotos em itens comuns). | Upload assíncrono com miniaturas; publicar antes de todas as miniaturas renderizarem envia anúncio incompleto. | Aguardar contagem de miniaturas renderizadas no DOM corresponder à quantidade enviada antes de avançar. |
| **4. Preço (`price`)** | Input numérico em moeda local (BRL no Brasil). | Máscaras React; valor `0` ou vazio pode ser rejeitado ou marcado como "Grátis". | Preencher com `fill()`/`pressSequentially()` e reler `inputValue()` para confirmar consistência. |
| **5. Categoria (`category`)** | Dropdown/combobox pesquisável dinâmico em React. | Subcategorias mudam dinamicamente os campos obrigatórios (ex.: Marca, Tamanho, Modelo). | Selecionar por texto visível com espera explícita; se não encontrado, pausar em `assisted_required` para seleção manual. |
| **6. Condição (`condition`)** | Dropdown/combobox ("Novo", "Usado - estado de novo", "Usado - bom estado", "Usado - razoável"). | Rótulos variam conforme idioma da conta (PT-BR vs EN). | Mapear enum interno do Desapega para rótulos PT-BR e EN, com fallback para seleção assistida. |
| **7. Descrição (`description`)** | `<textarea>` opcional, mas recomendada. | Links externos suspeitos ou palavras-chave proibidas pelas Políticas de Comércio causam rejeição pós-publicação. | `prepareListingCopy()` gera texto limpo em PT-BR sem links externos. |
| **8. Localização (`location`)** | Campo de autocomplete de cidade/bairro (ex.: "São Paulo, SP"). | Exige selecionar uma sugestão da lista suspensa; apenas digitar o texto não salva a localização. | Digitar cidade, aguardar popup de sugestões e clicar na primeira opção compatível. |
| **9. Verificação Pós-Publicação** | Após clicar em "Publicar", o Facebook geralmente redireciona para `https://www.facebook.com/marketplace/you/selling` (e **não** para `/marketplace/item/<id>`). | O anúncio pode passar por análise ("Em análise") antes de ganhar visibilidade pública. | **Não depender apenas da URL `/marketplace/item/<id>` no redirect imediato.** Recarregar `/marketplace/you/selling`, localizar o título recém-publicado na lista e extrair o `href` `/marketplace/item/<id>` + screenshot. |
| **10. Listar Anúncios (`listListings`)** | `https://www.facebook.com/marketplace/you/selling` | Classes CSS ofuscadas; cards são renderizados dinamicamente e podem usar virtualização/scroll infinito. | Usar seletores semânticos (`a[href*="/marketplace/item/"]`) e parser robusto de título/preço/status, evitando depender de `innerText.split('\n')[0]`. |
| **11. Editar (`editListing`)** | Em `/marketplace/you/selling`, abrir menu `...` do item -> "Editar classificado". | Glitches frequentes da UI do Facebook ao salvar edições; edições frequentes podem disparar rate limit. | Abrir item específico e usar modo assistido se o salvamento falhar ou disparar revisão. |
| **12. Marcar como Vendido (`updateAvailability`)** | Botão "Marcar como vendido" / "Marcar como pendente" no card em `/marketplace/you/selling` (seguido de modal perguntando onde vendeu). | Bugs conhecidos da UI onde "Marcar como vendido" falha silenciosamente (usuários alternam para "Fora de estoque" ou mobile). | Implementar fluxo com confirmação humana; se o modal não confirmar mudança de status, sinalizar falha recuperável para ação manual. |
| **13. Ler Inbox (`readInbox`)** | `https://www.facebook.com/marketplace/inbox` (ou integrado ao Messenger em `facebook.com/messages/t/...`). | Conversas podem redirecionar para `messenger.com` ou abrir em painel lateral do Messenger; PIN de criptografia ponta a ponta (E2EE) do Messenger pode bloquear leitura histórica! | Manter `messenger.com` fora ou documentado caso haja redirect; detectar prompt de PIN E2EE como `assisted_required` (nunca pedir PIN no Desapega). |
| **14. Responder Comprador (`sendMessage`)** | Caixa `contenteditable` em Lexical/React + Enter ou botão Enviar. | Mensagens automáticas em massa disparam bloqueio anti-spam rapidamente; perguntas comuns ("Ainda está disponível?") exigem contexto antes de negociar. | Adotar padrão `Scratchycarl`: agrupar mensagens, gerar rascunho de resposta e exigir aprovação humana (HITL) antes do envio + verificar bolha no DOM. |
| **15. Mapeamento Conversa -> Anúncio** | Threads do Marketplace Inbox exibem o título da conversa no formato `"Nome do Comprador · Título do Anúncio"` e um card superior com link para `/marketplace/item/<id>`. | Conversas antigas ou iniciadas fora do card podem perder o cabeçalho se roladas. | Extrair `listingUrl` (`/marketplace/item/<id>`) e `listingTitle` do cabeçalho da thread antes de vincular ao estoque local do Desapega. |

---

## 5. Crítica Direta ao Código Atual do Desapega (`adapters.js` e `registry.js`)

Inspeção somente leitura de `src/platforms/registry.js` e `src/platforms/adapters.js`:

### O que é REAL e sólido hoje
- **Postura de Segurança:** `registry.js` mantém `facebook` como `publishing: 'not-validated'`, `inbox: 'not-validated'`, `automaticCommit: false`.
- **Proteção contra Sessão/Credenciais:** `connectAccount()` exige login manual em janela visível, detecta desafios (`detectSecurityChallenge`) e cifra o `storageState` via DPAPI.
- **Anti-duplicidade e Evidência:** `publish()` prevê checagem de duplicidade em `retryAfterFailure` e captura screenshot em `#verifyPublishedEvidence`.

### O que é PLACEHOLDER, incorreto ou frágil hoje
1. **`editListing` e `updateAvailability` são stubs (`adapters.js:636-730`):** Retornam sucesso simulado (`{ status: 'updated' }`, `{ status: 'availability_updated' }`) sem executar nenhuma ação no Playwright.
2. **`prepareForm` sem `skill.steps` é no-op (`adapters.js:443-448`):** Não preenche nenhum campo do formulário.
3. **`publishedUrlPattern` incompatível com o fluxo real pós-publicação (`adapters.js:42, 932`):** O Facebook normalmente redireciona para `/marketplace/you/selling` após publicar, e **não** para `/marketplace/item/<id>`. Hoje `#verifyPublishedEvidence` lançaria erro (`Publicação executada sem confirmação de URL/ID`) mesmo quando o anúncio foi publicado com sucesso!
4. **Input de mensagem (`sendMessage`, `adapters.js:44, 826`):** `input.fill(cleanText)` em `[role="textbox"][contenteditable="true"]` do Messenger (Lexical) frequentemente falha ou não habilita o botão Enviar; além disso, `sendMessage` **ignora `threadId`** (não navega para a conversa).
5. **`listListings` frágil (`adapters.js:610-630`):** Tenta ler `data-listing-id` (atributo inexistente no DOM público do FB) e usa `innerText.split('\n')[0]` como título (que no card do FB pode ser o preço ou badge "Em análise" em vez do título).
6. **Ausência de mapeamento Conversa -> Anúncio em `readInbox`:** Retorna apenas `{ index, preview }`, sem `threadId`, `listingId`, `listingTitle` ou detecção de prompt de PIN E2EE do Messenger.

---

## 6. Arquitetura Recomendada para o Desapega Hybrid (Facebook Marketplace)

1. **Publicação Assistida em 2 Estágios (inspirada no `marketplace-lister-mcp`):**
   - Estágio 1: `prepareForm` preenche campos compatíveis (usando `pressSequentially` / native setter fallback para React) e pausa antes de "Publicar", capturando screenshot.
   - Estágio 2: Usuário revisa categoria/localização na janela visível e confirma; pós-publicação verifica o novo anúncio em `/marketplace/you/selling` para capturar o `/marketplace/item/<id>` real.
2. **Inbox com Mapeamento + HITL (inspirado no `Scratchycarl/Facebook-Marketplace-AI-Auto-Reply`):**
   - `readInbox` extrai `{ threadId, buyerName, listingTitle, listingId, preview }` do cabeçalho da thread em `/marketplace/inbox`.
   - `sendMessage` navega explicitamente para `threadId`, digita via `pressSequentially()` no `contenteditable`, e só envia após aprovação humana no Desapega.
3. **Respeito estrito a Rate Limits:** Nunca implementar loops de *delete & relist* automático (como `GeorgiKeranov/facebook-marketplace-bot`), pois são a principal causa de bloqueios de conta no Marketplace.
