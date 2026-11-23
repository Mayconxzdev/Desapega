# Pesquisa Técnica: Automação de Vendedor na OLX Brasil (`olx.com.br`) para o Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Automação *seller-side* (publicação, edição, encerramento, inbox/chat), auditoria de repositórios e comparação crítica com `src/platforms/adapters.js` e `src/platforms/registry.js` do Desapega Hybrid.  
**Regra de Conformidade:** Nenhuma técnica de contorno de CAPTCHA, Cloudflare/anti-bot, MFA/SMS ou bloqueio de conta é proposta. Fluxos sensíveis utilizam **modo assistido (Human-in-the-Loop)**.

---

## 1. Realidade da Plataforma: OLX Brasil (`olx.com.br`) vs. OLX Europa (`olx.pl` / Naspers-Prosus)

Um erro recorrente em pesquisas sobre automação OLX é confundir a infraestrutura da **OLX Brasil** com a da **OLX Europa/Ásia Central** (`olx.pl`, `olx.pt`, `olx.ro`, `olx.ua`, `olx.bg`, `olx.kz`):

| Dimensão | OLX Brasil (`olx.com.br`) | OLX Europa (`olx.pl`, `olx.pt`, etc.) |
| :--- | :--- | :--- |
| **Plataforma / Stack** | Infraestrutura brasileira isolada (joint venture histórica Naspers/Schibsted; ecossistema Grupo OLX Brasil) | Plataforma unificada OLX Group / Prosus Partner API v2 |
| **API Oficial** | **Portal de Integração OLX Brasil** (`apps.olx.com.br/autoupload` + `auth.olx.com.br/oauth`) | OLX Partner API v2 (`developer.olx.pl` / `olx.pt`) |
| **Compatibilidade de Wrappers** | Wrappers como `Pawikoski/olx-api-wrapper` (Python) **NÃO funcionam** no Brasil | Suportado por `Pawikoski/olx-api-wrapper` |
| **Público da API Oficial** | **Contas Profissionais (PRO) / Integradores / Lojistas** (requer `client_id` aprovado e plano ativo) | Desenvolvedores registrados no portal europeu |

**Conclusão arquitetural:** Para o caso de uso principal do Desapega (vendedor Pessoa Física / C2C desapegando itens pessoais), a API oficial `apps.olx.com.br` **não está disponível sem conta PRO/integrador homologado**. Ainda assim, documentar a API oficial é essencial caso o Desapega evolua para suportar contas PRO.

---

## 2. API Oficial da OLX Brasil (Escopo PRO / Integradores)

Para contas profissionais e integradores autorizados, a OLX Brasil oferece APIs REST + OAuth 2.0 + Webhooks:

- **Autenticação OAuth 2.0:** `https://auth.olx.com.br/oauth` com escopos `basic_user_info`, `autoupload`, `autoservice`, `chat`.
- **Publicação / Edição / Remoção em lote (Autoupload):**
  - `PUT https://apps.olx.com.br/autoupload/import` (`Content-Type: application/json`, UTF-8, máx. **1 MB** por requisição, `Authorization: Bearer <token>`).
  - Consulta de processamento assíncrono: `POST https://apps.olx.com.br/autoupload/import/{token}`.
  - Tabelas de referência: `/car_info`, `/moto_info`, `/cellphone_info`, além de `/balance` (saldos do plano profissional) e `PUT /autoupload/v1/bump/ad/{list_id}` (destaques).
- **Chat Oficial (CRM → OLX / OLX → CRM):**
  - Registrar webhook: `POST https://apps.olx.com.br/autoservice/v1/chat` com `{"webhook": "https://..."}` (IP de saída documentado da OLX: `54.162.151.93`).
  - Desativar webhook: `DELETE https://apps.olx.com.br/autoservice/v1/chat`.
  - Payload recebido: `{ "chatId": "{msg.publicId}", "message": "{msg.message}", "senderType": "buyer" }`.
  - Enviar resposta: `POST https://apps.olx.com.br/autoservice/v1/chat/send` com `textMessage`, `messageId`, `chatId`.

---

## 3. Auditoria de Repositórios Avaliados (OLX)

> **Nota de Verificação:** Separação estrita entre o que foi comprovado em código/documentação pública vs. o que é apenas alegado, inexistente ou *buyer-side* (scraper).

| Repositório / Projeto | URL | Licença | Última Atividade / Status | Escopo Real (Comprovado vs. Alegado) | Recomendação para Desapega |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`LimaBrunno/olx-bot`** | Não encontrado publicamente (`devbrunnolima` existe, repo não indexado) | N/A | Inexistente / Privado / Removido | **Não verificável.** Não há código público comprovando automação *seller-side* na OLX Brasil. | **Descartar** (referência inválida/privada). |
| **`olx-brasil/olx-api-client`** | https://github.com/olx-brasil/olx-api-client | MIT | **Arquivado** (read-only em 20/06/2020) | **Comprovado:** Cliente PHP legado da API oficial de parceiros da OLX Brasil (OAuth2 + Autoupload). **Não** atende PF/browser. | **Referência histórica** apenas (arquivado). |
| **`ViniciusRossmann/olx-br`** | https://github.com/ViniciusRossmann/olx-br | MIT | Ativo / Público | **Comprovado:** Pacote TypeScript comunitário para consumir endpoints da API oficial da OLX Brasil (status de anúncios, listagens via token de integrador). | **Referência útil** caso o Desapega suporte contas PRO no futuro. |
| **`hudson-bruno/olx-bot`** | https://github.com/hudson-bruno/olx-bot | Verificar no repo | Legado | **Comprovado:** Scraper *buyer-side* em Python para monitorar novos anúncios publicados na OLX. **Não publica**, não edita e não responde chat. | **Descartar** (foco comprador, não vendedor). |
| **`tarcisio-marinho/olx-bot`** | https://github.com/tarcisio-marinho/olx-bot | Verificar no repo | Legado | **Comprovado:** Bot/scraper *buyer-side* em Python para extração/monitoramento de busca na OLX Brasil. Sem automação *seller-side*. | **Descartar** (foco comprador, não vendedor). |
| **`omkarcloud/olx-brazil-scraper`** | https://github.com/omkarcloud/olx-brazil-scraper | Open-source | Mantido | **Comprovado:** Scraper de dados públicos da OLX Brasil. Não realiza autenticação ou operações de vendedor. | **Descartar** (apenas scraping de leitura). |
| **`Pawikoski/olx-api-wrapper`** | https://github.com/Pawikoski/olx-api-wrapper | Open-source | Ativo | **Comprovado:** Wrapper Python para OLX Partner API v2 (**Europa:** PL, PT, RO, UA, BG, KZ). **Incompatível com `olx.com.br`.** | **Descartar** (região incompatível). |

**Achado crítico do ecossistema:** Praticamente todos os bots open-source populares com nome `olx-bot` no GitHub são **monitores/scrapers de comprador** (alertas de preço no Telegram/Discord), e **não** automações de vendedor PF. Não existe nenhum repositório open-source confiável e mantido para publicar anúncios PF ou responder chat PF via browser na `olx.com.br`.

---

## 4. Mapeamento Completo do Ciclo de Vida do Vendedor (OLX Brasil PF)

| Operação | Fluxo Real na `olx.com.br` (Web) | Restrições e Armadilhas da Plataforma | Fallback Seguro / Modo Assistido |
| :--- | :--- | :--- | :--- |
| **1. Autenticação / Sessão** | Login em `https://conta.olx.com.br/` (e-mail/Google/Apple + possível verificação SMS/OTP/CAPTCHA). | Cloudflare/anti-bot ativo; sessões headless puras são frequentemente desafiadas. | Abrir janela visível (`headless: false`) via `connectAccount()`, aguardar login manual do usuário e persistir `storageState` criptografado com DPAPI. |
| **2. Publicar (`publish`)** | `https://www.olx.com.br/anunciar` — wizard dinâmico onde a escolha da **Categoria** altera os campos obrigatórios seguintes. | **Limites gratuitos PF por categoria** (ex.: Imóveis: 1/3 meses; Autos: 1/6 meses; Eletrônicos/Geral: cota mensal). Deletar anúncio **não** restaura a cota antes do prazo; excedentes vão para "Acima do Limite". | Preencher campos comuns via `prepareForm` (com `skill.steps` validado), **parar antes do clique final de envio/pagamento**, exibir resumo e exigir confirmação humana explícita. |
| **3. Fotos (`uploadPhotos`)** | Input `<input type="file">` no wizard de `/anunciar`. | Limite de fotos varia por categoria/plano; compressão e upload assíncrono no cliente podem demorar antes do botão "Enviar anúncio" habilitar. | Aguardar conclusão de todos os uploads (indicadores de progresso no DOM) antes de avançar; se o seletor falhar, instruir upload manual no modo assistido. |
| **4. Preço (`price`)** | Campo numérico em BRL (R$). Algumas categorias (ex.: Serviços) permitem "A combinar". | Formatação de máscara monetária em React pode ignorar `.fill()` direto se houver máscara de centavos. | Digitar com eventos reais ou validar o valor formatado lido de volta do input antes de prosseguir. |
| **5. Categoria (`category`)** | Seleção hierárquica (Categoria -> Subcategoria -> Atributos específicos como marca, modelo, CEP, estado). | Cada subcategoria injeta campos obrigatórios distintos (ex.: estado de conservação, voltagem, CEP). | Sem mapeamento completo por categoria, usar `assisted_required` para seleção de categoria/atributos específicos pelo usuário. |
| **6. Condição (`condition`)** | Novo / Usado (disponível em categorias de bens físicos, não em todas). | Pode ser `<select>`, radio button ou chips customizados dependendo da categoria. | Incluir na descrição via `createDraft()` como fallback seguro e preencher seletor apenas se presente na categoria. |
| **7. Descrição (`description`)** | `<textarea>` com limite de caracteres e moderação automática. | OLX bloqueia links externos, telefones no texto em certas categorias ou palavras proibidas pela política. | `prepareListingCopy()` sanitiza e formata em PT-BR; exibir prévia ao usuário antes do envio. |
| **8. Localização (`location`)** | CEP (8 dígitos) que resolve Estado/Cidade/Bairro automaticamente. | CEP inválido ou não preenchido trava a publicação. | Exigir CEP válido no produto local; preencher CEP e aguardar resolução do endereço no DOM. |
| **9. Verificação Pós-Publicação** | Após enviar, a OLX redireciona para tela de confirmação / moderação / oferta de planos pagos ("Turbinar"), **não** imediatamente para `/d/...-<id>`. | O anúncio entra em fila de moderação antes de ficar público na URL `/d/...`. | **Não depender apenas da URL `/d/...` imediata.** Verificar redirecionamento para confirmação + checar em `https://www.olx.com.br/perfil/meus-anuncios` (abas Ativos / Em análise / Acima do limite) + salvar screenshot. |
| **10. Listar Anúncios (`listListings`)** | Painel oficial em `https://www.olx.com.br/perfil/meus-anuncios` (possui abas: Ativos, Aguardando aprovação, Expirados, Inativos). | URL antiga `/anuncios` não é a rota principal atual do painel de vendedor. | Navegar para `https://www.olx.com.br/perfil/meus-anuncios`, extrair ID do anúncio, título, preço, status da aba e link. |
| **11. Editar (`editListing`)** | Botão "Editar" no card do anúncio em `meus-anuncios` abre o wizard pré-preenchido. | Edição pode disparar nova moderação ou exigir reconfirmação de campos. | Sem fluxo homologado, abrir o anúncio no navegador em modo assistido (`assisted_required`) para edição guiada. |
| **12. Marcar como Vendido / Pausar (`updateAvailability`)** | No menu do anúncio em `meus-anuncios`: opções "Excluir / Desativar" com motivo ("Já vendi na OLX", "Vendi fora da OLX", etc.). | **Atenção:** Excluir um anúncio **não libera cota gratuita** antes do ciclo de renovação da categoria. | Exigir confirmação humana antes de encerrar/excluir; alertar sobre impacto na cota mensal PF. |
| **13. Ler Inbox (`readInbox`)** | Chat web dedicado em `https://chat.olx.com.br/`. | Domínio separado (`chat.olx.com.br`), renderização SPA/WebSocket; pode exigir sessão válida compartilhada no subdomínio `.olx.com.br`. | Usar `https://chat.olx.com.br/` (permitido por `allowedHosts: ['olx.com.br']`), ler lista de threads com seletor homologado ou abrir para leitura assistida. |
| **14. Responder Comprador (`sendMessage`)** | Abrir thread em `chat.olx.com.br`, digitar no input e enviar. | Anti-spam rigoroso; envio automático sem revisão humana pode violar termos ou enviar respostas erradas. | Exigir aprovação do rascunho pelo vendedor (HITL) e confirmar visualmente a bolha da mensagem no DOM após envio. |
| **15. Mapeamento Conversa -> Anúncio** | Cada thread no `chat.olx.com.br` exibe um cabeçalho/card com o título, preço e miniatura/link do anúncio relacionado. | O mesmo comprador pode abrir chats para anúncios diferentes. | Extrair `listingTitle` e `listingId`/`listingUrl` do cabeçalho da thread e vincular ao registro local do Desapega antes de sugerir resposta. |

---

## 5. Crítica Direta ao Código Atual do Desapega (`adapters.js` e `registry.js`)

Inspeção somente leitura de `src/platforms/registry.js` e `src/platforms/adapters.js`:

### O que é REAL e sólido hoje
- **Governança e Segurança:** `registry.js` marca corretamente `olx` como `publishing: 'not-validated'`, `inbox: 'not-validated'`, `automaticCommit: false`.
- **Allowlist de URLs (`isAllowedUrl`):** Bloqueia HTTP inseguro e domínios de phishing; aceita subdomínios de `olx.com.br` (logo `conta.olx.com.br` e `chat.olx.com.br` já passam na validação).
- **Sessão Criptografada e Modo Assistido:** `connectAccount()` abre navegador visível (`headless: false`), detecta desafios (`detectSecurityChallenge`) e salva `storageState` criptografado com DPAPI.
- **Portões Granulares:** `isOperationHomologated()` impede execução live acidental sem homologação explícita.

### O que é PLACEHOLDER, incorreto ou frágil hoje
1. **URLs desatualizadas em `registry.js`:**
   - `sellingUrl` está como `https://www.olx.com.br/anuncios` (o painel real de gerenciamento é `https://www.olx.com.br/perfil/meus-anuncios`).
   - `inboxUrl` está como `https://www.olx.com.br/chat` (o chat oficial web roda em `https://chat.olx.com.br/`).
2. **`editListing` e `updateAvailability` são stubs vazios (`adapters.js:636-730`):** Validam portão/domínio e retornam `{ status: 'updated' }` / `{ status: 'availability_updated' }` **sem interagir com o Playwright (`page`)**.
3. **`prepareForm` sem `skill.steps` é no-op (`adapters.js:443-448`):** Apenas retorna o rascunho em memória sem preencher nenhum campo na página.
4. **Verificação pós-publicação frágil (`#verifyPublishedEvidence`):** Espera `page.url()` casar imediatamente com `/olx\.com\.br\/(?:.*-)?(\d{6,})/`, o que falha quando a OLX redireciona para tela de confirmação/moderação ou upsell de destaque.
5. **Seletores especulativos (`PLATFORM_SELECTORS.olx`):** Seletores como `[data-testid="chat-thread"]`, `.olx-ad-card`, `textarea[name="message"]` não foram validados contra o DOM real atual da `olx.com.br` e `chat.olx.com.br`.
6. **`sendMessage` ignora `threadId` e `readInbox` não mapeia anúncio:** Não há navegação para a conversa alvo nem extração de `listingId`/`listingTitle` da conversa.

---

## 6. Arquitetura Recomendada para o Desapega Hybrid (OLX Brasil)

1. **Curto Prazo (PF / C2C Seguro):** Manter **Playwright com sessão persistida + Modo Assistido (HITL)**, corrigindo `sellingUrl` e `inboxUrl` no `registry.js`, implementando captura de confirmação na fila de moderação/meus-anuncios e mantendo confirmação humana antes do clique final de publicação e antes do envio de mensagens.
2. **Médio Prazo (Mapeamento Conversa -> Anúncio):** Atualizar `readInbox` para capturar `{ threadId, buyerName, listingTitle, listingUrl, lastMessagePreview }` do cabeçalho do chat em `chat.olx.com.br` e fazer `sendMessage` navegar explicitamente para `threadId`.
3. **Longo Prazo (Opcional para Lojistas PRO):** Caso o Desapega passe a atender contas PRO com CNPJ, implementar um adaptador secundário via **API Oficial (`apps.olx.com.br/autoupload` + `/autoservice/v1/chat`)** usando OAuth 2.0, eliminando fragilidade de DOM para esse perfil.
