# 16 — Revisão Crítica Independente — Desapega Hybrid

**Data:** 2026-11-23  
**Postura:** Crítica técnica honesta e baseada em evidências. O objetivo deste documento é expor **onde suposições anteriores falharam, onde o código atual engana quem olha apenas para os testes, e quais ideias da pesquisa inicial devem ser rejeitadas**.

---

## 1. Por que `45/45` testes passando esconderam `it.trim` e o falso positivo da OLX?

O resultado **`45/45` passando** (`node --test`) criou uma **falsa sensação de prontidão**. Na auditoria independente, ficou claro por quê:
1. **Testes em ilhas isoladas sem contrato real Frontend-Backend:**
   - `store.test.js` e `sales-channels.test.js` não testaram o ciclo completo: `WhatsAppChannel.setAuthorizedSellerPhone('5511999999999')` -> persistência em SQLite -> **nova instância** de `WhatsAppChannel` -> `GET /api/whatsapp/status` -> `SetupWizard.jsx` chamando `.trim()`.
   - Como `Store.setSetting` grava strings sem `JSON.stringify` e `Store.getSetting` usa `JSON.parse`, qualquer string puramente numérica (`'5511999999999'`) ou booleana (`'false'`) muda silenciosamente de tipo ao ser recarregada do banco. Isso também quebrou `whatsapp_dedicated_mode` (`false !== 'false'` -> `true`) e passou despercebido pelos 45 testes.
   - Da mesma forma, `SettingsView.jsx:98` lê `acc?.account_label` enquanto `store.js:254` retorna `accountLabel`, erro invisível porque não há teste E2E real no `frontend/dist` servido pelo `server.js`.
2. **Mocks otimistas no lugar do DOM real da OLX:**
   - Os testes de adaptadores rodaram contra `/lab` ou mocks locais onde `a[href*="/conta"]` só aparecia logado. Bastou abrir `https://www.olx.com.br/` em um Chrome limpo para provar que `a[href*="/conta"]` já tem **`count = 3`** na homepage deslogada — tornando `connectAccount('olx')` um falso positivo imediato.

**Lição:** Nunca considerar cobertura de mocks como validação de integração externa. É obrigatório adicionar testes de contrato `Store -> Channel -> API -> Frontend` e smoke tests contra snapshots HTML reais (sanitizados) de páginas deslogadas.

---

## 2. Por que "5 modos isolados" de automação falhariam na prática?

A hipótese inicial de separar a automação em **5 modos isolados** (DOM puro, Visão pura, RPA Desktop, Extensão Chrome, Manual) é arquiteturalmente ruim para o Desapega por três razões medidas:
1. **Custo de memória proibitivo no Windows:** Medimos no laboratório que 1 contexto + 1 aba do Chromium consome **`+157.17 MB` de memória privada** (`+408.61 MB` WorkingSet) e **`+9` processos**. Abrir navegadores distintos ou manter processos paralelos de RPA/extensão para a mesma plataforma esgotaria rapidamente PCs de 8 GB RAM.
2. **Concorrência e `SingletonLock`:** Dois executores tentando operar a mesma conta/perfil colidem no lock do Chromium (`SingletonLock`) e aumentam o risco de checkpoint/banimento por comportamento anômalo.
3. **Perda de contexto na falha:** Se o modo DOM falha no passo 4 de 6 (ex.: botão customizado `<div>` sem `role`, como reproduzido no lab), um modo isolado obrigaria o usuário a recomeçar do zero em outro modo. No **Orquestrador Único Cooperativo**, a mesma aba/sessão transita de Camada 1 -> Estratégia A -> Estratégia B (`(431, 439)`) -> HITL sem perder o formulário já preenchido.

---

## 3. Por que `Stagehand`, `Midscene.js` e `browser-use` NÃO devem ser carregados permanentemente?

1. **`browser-use`:** Exige Python 3.12+ e loop REPL de LLM a cada ação. Introduziria um segundo runtime pesado no instalador Windows e latência/custo inaceitáveis para tarefas repetitivas.
2. **`Stagehand v4`:** Excelente para prototipagem, mas acopla o fluxo a SDK/caching externo do ecossistema Browserbase, indo contra o princípio **local-first / offline-first** do Desapega.
3. **`Midscene.js`:** Enviar screenshots frequentes para VLMs em cada etapa tem custo financeiro, latência alta e **risco de privacidade** (expor dados pessoais da tela do vendedor). Como provado no laboratório, uma heurística local leve de *bounding box* + estilo (`cursor: pointer`, `data-action`) resolveu o botão mutado `<div>` em **0 tokens** e milissegundos. VLMs devem ficar restritos a fallback seletivo sob demanda.

---

## 4. Crítica direta às lacunas de `registry.js` e `adapters.js`

A auditoria do código atual revelou dívidas técnicas que precisam ser reconhecidas sem eufemismo:
1. **URLs da OLX erradas em `src/platforms/registry.js`:** `sellingUrl` aponta para `https://www.olx.com.br/anuncios` e `inboxUrl` para `https://www.olx.com.br/chat`. Na OLX Brasil atual, o painel de gerenciamento fica em `https://www.olx.com.br/perfil/meus-anuncios` e o chat oficial roda em `https://chat.olx.com.br/`.
2. **`editListing` e `updateAvailability` são stubs:** Nas linhas `636–730` de `adapters.js`, ambos apenas validam portões e retornam `{ status: 'updated' }` / `{ status: 'availability_updated' }` **sem tocar no Playwright**. Manter esses stubs sem sinalizar claramente `not_implemented` na UI enganaria o usuário achando que o anúncio foi editado ou encerrado na plataforma.
3. **`checkSession` descriptografa estado e o joga fora:** `adapters.js:347` descriptografa `restoredState` via DPAPI, mas nas linhas `398–402` nunca o injeta no contexto do Playwright, dependendo cegamente do diretório de perfil do Chrome.
4. **Verificação pós-publicação desconectada da realidade:** `#verifyPublishedEvidence` espera URL imediata de anúncio (`/d/...` ou `/marketplace/item/<id>`), quando na prática a OLX envia para fila de moderação/upsell e o Facebook redireciona para `/marketplace/you/selling`.

---

## 5. Crítica ao Ambiente de Hardware e Instalador Windows

1. **Ollama em Windows Server / RDP:** A medição real neste host (`Windows Server 2025`, `Xeon E5-2680 v4`, `63.86 GB RAM`, **sem GPU**) mostrou que `ollama list` falhou porque o tray app (`app_windows.go`) tentou subir a UI desktop em sessão RDP. O Desapega não pode assumir que o tray app do Ollama funcionará — deve verificar diretamente `127.0.0.1:11434` e orientar/gerenciar `ollama serve`.
2. **Empacotamento atual:** `scripts/build-installer.ps1` tem caminhos hardcoded de MSVC/SDK que quebram em qualquer outro PC ou CI, e `scripts/build-sidecar.mjs` copia `node_modules` inteiro sem poda, inflando desnecessariamente o instalador NSIS.
