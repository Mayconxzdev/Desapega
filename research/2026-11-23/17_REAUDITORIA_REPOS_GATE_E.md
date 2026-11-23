# Gate E.1 — Re-auditoria de Repositórios de Marketplaces (23/11/2026)

**Data:** 23/11/2026  
**Escopo:** Re-auditoria direta via API pública do GitHub (`api.github.com/repos/*` e `README.md`) dos 5 repositórios listados no Gate E.1 do Blueprint 2.0, após relato de inacessibilidade no dossiê anterior.

---

## Resumo Executivo

Todos os **5 repositórios estão públicos e acessíveis** em 23/11/2026 (`HTTP 200`).  
Porém, apenas **2** possuem licença permissiva explícita (`MIT`: `noobsplzwin/marketplace-lister-mcp` e `Stathsh/sell-hub-public`); os outros **3** (`Gunnerhillin/FBOT`, `opsec-bot/facebook-mcp`, `LimaBrunno/olx-bot`) **não possuem licença declarada** (`license: null` — portanto, **todos os direitos reservados por padrão**, não podendo ter código copiado). Além disso, nenhum dos 5 substitui a homologação real no Desapega Hybrid: o único focado em OLX (`LimaBrunno/olx-bot`) é voltado a **abordar vendedores** (comprador/prospecção), e `opsec-bot/facebook-mcp` declara explicitamente que suas rotas autenticadas ainda não foram executadas contra conta real.

---

## Tabela Comparativa Verificada

| Repositório | URL | Licença | Último Push (`pushed_at`) | Linguagem | Stars | Foco Principal |
|---|---|---|---|---|---:|---|
| `noobsplzwin/marketplace-lister-mcp` | https://github.com/noobsplzwin/marketplace-lister-mcp | **MIT** | `2026-08-24T05:27:24Z` | TypeScript | 6 | Publicação no Facebook Marketplace via MCP + Playwright a partir de fotos |
| `Stathsh/sell-hub-public` | https://github.com/Stathsh/sell-hub-public | **MIT** | `2026-09-24T19:14:57Z` | TypeScript | 0 | Painel Next.js 15 multi-marketplace (eBay, Etsy, Facebook) + inbox unificado |
| `Gunnerhillin/FBOT` | https://github.com/Gunnerhillin/FBOT | **Nenhuma (`null`)** | `2026-03-04T05:18:42Z` | TypeScript | 0 | Auto-poster, auto-reply e renovação no Facebook Marketplace (automotivo) |
| `opsec-bot/facebook-mcp` | https://github.com/opsec-bot/facebook-mcp | **Nenhuma (`null`)** | `2026-11-02T00:22:55Z` | JavaScript | 1 | Servidor MCP para busca, inbox e criação de anúncios no Facebook Marketplace |
| `LimaBrunno/olx-bot` | https://github.com/LimaBrunno/olx-bot | **Nenhuma (`null`)** | `2026-04-10T20:09:08Z` | Python | 0 | Scraper + envio de mensagens na OLX (foco em comprador/prospecção) |

---

## Análise Individual (Evidências Comprovadas vs Reivindicadas)

### 1. `noobsplzwin/marketplace-lister-mcp`
- **Metadados:** `MIT`, TypeScript, `pushed_at: 2026-08-24T05:27:24Z`, `updated_at: 2026-10-27T22:36:42Z`, 6 stars.
- **Recursos reivindicados no README:**
  - Servidor MCP para Claude Code com Node.js 18+ e Chrome/Edge via Playwright.
  - Fluxo de login separado (`fb_login` em janela isolada, suportando 2FA sem expor senha).
  - Preenchimento do formulário do Facebook Marketplace a partir de pasta de fotos, exigindo aprovação do usuário antes de publicar.
- **Comprovado vs Reivindicado:** Projeto pequeno/pessoal; documenta claramente a separação entre preenchimento e confirmação humana, mas depende de Claude Code/MCP e não possui suíte de homologação contínua documentada para mudanças de DOM do Facebook.
- **Implicações de segurança/anti-bot:** Bom padrão de referência arquitetural (perfil isolado + login manual assistido + aprovação antes de publicar). Licença MIT permite estudo e eventual adaptação respeitando atribuição.

### 2. `Stathsh/sell-hub-public`
- **Metadados:** `MIT`, TypeScript, `pushed_at: 2026-09-24T19:14:57Z`, `updated_at: 2026-09-24T19:15:02Z`, 0 stars.
- **Recursos reivindicados no README:**
  - Painel Next.js 15 (App Router) + `better-sqlite3` + adaptadores por plataforma (`MarketplaceAdapter`).
  - eBay e Etsy via APIs oficiais (OAuth); **Facebook Marketplace via Playwright sidecar** (publicação + leitura de lista de conversas e histórico de threads).
  - Criptografia de tokens/cookies em repouso com AES-256-GCM.
- **Comprovado vs Reivindicado:** Arquitetura muito alinhada ao Desapega (`MarketplaceAdapter` + Playwright sidecar + SQLite + criptografia de sessão), porém para Facebook usa importação de cookies de sessão e não apresenta evidência pública de testes E2E contínuos contra o Facebook real.
- **Implicações de segurança/anti-bot:** Importar cookies exportados manualmente é mais frágil que perfil persistente + login assistido; além disso, o uso de Docker e Next.js server-side foge ao perfil leve desktop do Desapega. Licença MIT permite uso como referência de interface de adaptadores.

### 3. `Gunnerhillin/FBOT`
- **Metadados:** Sem licença (`null`), TypeScript, `pushed_at: 2026-03-04T05:18:42Z`, 0 stars.
- **Recursos reivindicados no README:**
  - Auto-poster automotivo (*Newby Buick GMC*) com Playwright, auto-resposta a mensagens não lidas com templates e renovação (*bump*) de anúncios.
  - Limite codificado de até 27 posts/dia por vendedor com intervalos de 10–15 minutos.
  - Login manual via `fb-login.bat` (fechar navegador salva sessão).
- **Comprovado vs Reivindicado:** Voltado a concessionária de veículos nos EUA, não a celulares usados no Brasil. Sem testes automatizados documentados no README.
- **Implicações de segurança/anti-bot e licença:** **Não reutilizar código** (sem licença). O padrão de fechamento de janela para salvar sessão é um anti-padrão para o Desapega (o usuário pode fechar sem completar o login). Auto-bump e postagem em massa aumentam risco de restrição de conta no Facebook.

### 4. `opsec-bot/facebook-mcp`
- **Metadados:** Sem licença (`null`), JavaScript, `pushed_at: 2026-11-02T00:22:55Z`, `updated_at: 2026-11-21T21:27:41Z`, 1 star.
- **Recursos reivindicados no README:**
  - Ferramentas MCP para busca, inspeção, mensagens (`marketplace_list_conversations`, `marketplace_read_conversation`, `marketplace_reply`) e venda (`marketplace_create_listing` sem publicar, `marketplace_publish_listing`, `marketplace_update_listing`).
- **Comprovado vs Reivindicado:** O próprio README adverte explicitamente: *"Everything that needs your login (listing pages, sellers, saved items, messages, selling) has not run against your real account yet"* — foi testado apenas contra um mock do Facebook e leituras deslogadas.
- **Implicações de segurança/anti-bot e licença:** **Não reutilizar código** (sem licença) e **não confiar em seletores não validados** contra conta real. Confirma a decisão do Desapega de separar preenchimento (`create`) de publicação (`publish`) e exigir verificação real.

### 5. `LimaBrunno/olx-bot`
- **Metadados:** Sem licença (`null`), Python, `pushed_at: 2026-04-10T20:09:08Z`, 0 stars.
- **Recursos reivindicados no README:**
  - Interface Streamlit + Playwright (Edge) + SQLite + Ollama (Llama 3.1 8B) + notificações Telegram.
  - Módulo 1: scraper de anúncios OLX e envio de mensagens em massa com delays.
  - Módulo 2 (em desenvolvimento): extração de histórico de chat (`chat_extractor.py`) e resposta via LLM local.
- **Comprovado vs Reivindicado:** O caso de uso é **abordar vendedores na OLX** (prospecção/compra), não publicar anúncios do vendedor nem atender compradores no inbox do vendedor. O Módulo 2 está marcado como *em desenvolvimento*.
- **Implicações de segurança/anti-bot e licença:** **Não reutilizar código** (sem licença). Confirma que o uso de Playwright com Edge e LLM local (Ollama) + Telegram é viável na OLX Brasil, mas exige delays e não elimina necessidade de homologação real do fluxo de **vendedor** (`olx.com.br` publicação e chat).

---

## Conclusão para o Gate E do Desapega Hybrid 2.0

1. **Referências válidas de arquitetura (MIT):** `noobsplzwin/marketplace-lister-mcp` (fluxo de login isolado + aprovação pré-publicação) e `Stathsh/sell-hub-public` (contrato `MarketplaceAdapter` + inbox unificado).
2. **Sem cópia de código proprietário/sem licença:** `FBOT`, `facebook-mcp` e `olx-bot` não têm licença open source (`null`).
3. **Nenhuma evidência externa substitui o Gate E.2–E.4:** Nenhum dos 5 repositórios comprova publicação + atendimento real estável para venda de celulares no Brasil (OLX + Facebook Marketplace). Os adaptadores próprios do Desapega devem manter portões granulares por operação e exigir homologação humana explícita em conta real antes de liberar ações automáticas externas.
