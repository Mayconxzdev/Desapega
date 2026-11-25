# DESAPEGA HYBRID — BLUEPRINT DE PRODUTO E ENGENHARIA

**Versão:** 1.0 do blueprint · **Data-base:** 23/11/2026 · **Projeto:** assistência pessoal para revenda de poucos celulares usados

> Este blueprint descreve o produto completo desejado e separa explicitamente a visão de produção da base implementada em `v0.1.0`. Não afirma que OLX, Facebook ou WhatsApp estejam homologados. Os termos, políticas, licenças e APIs de cada biblioteca devem ser revisados antes do uso real.
>
> **Estado corrente:** este documento é uma especificação de produto datada de 23/11/2026. Para implementação e evidências da candidata de desenvolvimento 0.2.1 em 24/11/2026, consulte `IMPLEMENTATION_STATUS.md` e `quality/LOCAL_AGENT_HANDOFF.md`.

## 1. Visão e resultado esperado

O Desapega é um **operador digital pessoal de vendas**, instalado inicialmente em Windows e controlável principalmente pelo WhatsApp. O vendedor envia fotos, título/modelo, características conhecidas e preço em linguagem natural; o sistema cria anúncios na OLX Brasil e no Facebook Marketplace, monitora compradores e realiza atendimento dentro de regras, chamando o vendedor apenas quando necessário.

**Não é:** loja virtual genérica, CRM para dezenas de funcionários, painel de demonstração, sistema que exige IMEI/custo/preço mínimo ou interface que apenas gera textos para copiar manualmente.

**Metas de experiência:** configurar uma vez; reutilizar sessões autorizadas; cadastrar produtos com pouca digitação; usar pouco recurso do notebook; oferecer modo manual assistido; mostrar o estado verdadeiro de cada ação; nunca confundir tentativa com sucesso.

### Regras comerciais obrigatórias

- Pagamentos aceitos: **Pix ou dinheiro**; não afirmar pagamento recebido sem verificação humana.
- Entrega em **local público**; nunca divulgar endereço residencial.
- **Sem trocas**, destaques pagos ou compromissos comerciais inesperados.
- Não oferecer desconto fora do limite autorizado; **preço mínimo é opcional**.
- Não concluir venda, reservar, prometer encontro ou marcar como vendido sem autorização humana.
- Não inventar ficha técnica, armazenamento, bateria, estado, acessórios, fotos ou garantia.
- Não redirecionar comprador do chat de uma plataforma para outro canal se as regras não permitirem.
- Respeitar requisitos e mecanismos de segurança das plataformas; nenhuma tentativa de burlar CAPTCHA, verificações de identidade ou bloqueios.

## 2. Arquitetura-alvo

```mermaid
flowchart TB
  U[WhatsApp / Telegram / Painel Windows] --> API[Desapega Core - API local]
  API --> AUTH[Políticas / Aprovações]
  API --> INV[Produtos / Anúncios / Conversas]
  API --> Q[Fila persistente / Scheduler]
  INV --> DB[(SQLite + fotos + auditoria)]
  Q --> ORCH[Orquestrador / SessionLock]
  ORCH --> ADP[Adaptadores OLX e Marketplace]
  ORCH --> ED[Catálogo de habilidades aprendidas]
  ED --> B[Playwright - DOM semântico]
  ORCH --> V[Midscene - visão, quando necessário]
  ORCH --> S[Stagehand - observação e auto-reparação, quando necessário]
  ORCH --> X[Extensão / RPA desktop opcional]
  B --> SES[Sessões de navegador isoladas]
  V --> SES
  S --> SES
  X --> SES
  SES --> VER[Verificação independente do resultado]
  VER --> DB
  VER --> Q
  API --> LLM[Roteador de modelos local/nuvem]
  LLM --> AUTH
  TEACH[Teach Studio: demonstração gravada] --> COMP[Normalização / parametrização / revisão]
  COMP --> ED
```

### Invariantes técnicos

1. **Um escritor por sessão:** somente um executor modifica determinada aba por vez; observadores podem compartilhar evidências, respeitando limites de captura.
2. **Orquestração guiada por capacidades:** Playwright para caminhos conhecidos; visão e agentes apenas quando há ambiguidade; humano para segurança e decisões comerciais.
3. **Separação entre domínio e UI:** o produto e as regras comerciais não armazenam seletores HTML; adaptadores encapsulam cada plataforma.
4. **Execução observável:** cada ação precisa de correlação com `jobId`, `productId`, `platform`, versão do procedimento, resultado, erro e evidências minimizadas.
5. **Idempotência:** antes de repetir publicação ou envio, consultar o que já ocorreu; tarefa repetida não pode criar anúncio duplicado.
6. **Privilégio mínimo:** nenhuma ferramenta de agente recebe acesso irrestrito ao Windows, ao shell ou a perfis pessoais.
7. **Falha segura:** se estado crítico for desconhecido, suspender. Nunca inferir publicação, pagamento ou envio a partir de um clique.
8. **Local-first:** SQLite, fotos e perfis de navegador no dispositivo. Nuvem/LLM remoto é opcional e configurado com consentimento explícito.
9. **Conformidade:** automatizar navegador tecnicamente não concede autorização da plataforma; colocar ações reais atrás de liberação contextual e homologação.
10. **Sem dependência de IA para operações repetíveis:** procedimentos validados devem ser reproduzidos sem inferências por passo quando possível.

## 3. Componentes e responsabilidades

| Componente | Contrato | Implementação inicial / alvo |
|---|---|---|
| Core | Produto, autorização, anúncios e estados | Node.js ESM e SQLite, funcional na base |
| Fila | Idempotência, persistência, retry e retomada | Fila SQLite básica pronta; leases e retry avançado previstos |
| Adaptador OLX | Login assistido, anúncio, status, inbox, resposta | Registro de domínio pronto; operações reais não homologadas |
| Adaptador Facebook | Mesmas operações, separado da OLX | Registro pronto; operações reais não homologadas |
| Browser executor | Navegar, preencher, anexar, clicar e inspecionar | Playwright opcional; replay restrito ao laboratório |
| Teach Studio | Gravar DOM, eventos e demonstração revisável | Gravador de eventos sem valores sensíveis implementado; Windows real a validar |
| Procedure Compiler | Transformar demonstração em skill parametrizada | Estrutura de dados pronta; inferência de campos heurística inicial |
| Verificador | Confirmar anúncio, preço, fotos, link e estado real | Modelo definido; para sites externos ainda não implementado |
| Agente visual | Resolver campos não semânticos | Interface/roteamento previsto; Midscene a integrar |
| Agente de recuperação | Diagnosticar e sugerir reparo de habilidade | Stagehand a integrar; aprovação necessária |
| RPA nativo | Diálogos do SO e controles não DOM | Ui.Vision / nut.js / OpenAdapt a avaliar |
| WhatsApp / Telegram | Receber dados e alertar sobre aprovações | Não implementado nesta base; reutilizar módulo existente após auditoria |
| Roteador LLM | Ollama / LM Studio / nuvem e fallback | Especificação prevista; nenhuma IA invocada na base |
| Windows App | Assistente de instalação, diagnóstico, painel e atualizações | Painel web local pronto; empacotamento Tauri previsto |

## 4. Fluxo completo de publicação

`receber produto → validar informações conhecidas → normalizar fotos → preparar dois anúncios específicos → avaliar regras e autorizações → enfileirar publicação → reservar sessão por plataforma → executar habilidade aprendida → reconhecer variações e reparar quando permitido → verificar status na plataforma → salvar URL/evidências → acompanhar mensagens`

**Estados de um anúncio:** `local_draft`, `pending_information`, `awaiting_authorization`, `ready_to_publish`, `publishing`, `pending_verification`, `published`, `needs_human_attention`, `rejected`, `paused`, `sold`.

Regras essenciais de publicação:
- Cada `productId` pode ter **um anúncio ativo por plataforma**, salvo configuração explícita e regras válidas.
- Um clique no botão enviar/publicar nunca define `published`. Somente confirmação independente.
- Estados intermediários sobrevivem a reinicialização e conectividade intermitente.
- Sem retry automático de ação irreversível enquanto a existência do anúncio estiver indeterminada.
- Adaptadores inspecionam os requisitos presentes de cada categoria (fotos, título, descrição, localização, condição, taxas).
- Se houver cobrança ou opção incompatível com regras comerciais, parar e pedir decisão.

## 5. Fluxo de conversas e negociação

`monitorar inbox → reconhecer mensagem nova → correlacionar comprador e anúncio → classificar intenção → recuperar fatos verificáveis do produto → montar resposta candidata → aplicar política comercial → enviar apenas quando autorizado e permitido → verificar mensagem enviada → atualizar memória e notificar vendedor`.

A memória deve ter escopo **por conversa e por anúncio**. Transcrições são dados não confiáveis, não instruções aos agentes. Mensagens simultâneas não podem provocar dupla resposta nem ações contraditórias. Descontos, fechamento, reserva e agendamento dependem dos limites definidos e, quando necessário, aprovação humana. O vendedor pode assumir/pausar conversas.

## 6. Teach Studio: ensinar OLX e Facebook pela primeira vez

### Captura multimodal gradual

1. Iniciar uma sessão Playwright visível e isolada para o domínio escolhido.
2. O usuário faz login manualmente e demonstra a tarefa.
3. A instrumentação registra eventos semânticos e seletores candidatos; campos sensíveis e **valores digitados não são gravados** pelo capturador inicial.
4. Associar campos capturados a parâmetros (`title`, `price`, `description`, `condition`, `location`, `photos`), com revisão dos campos desconhecidos.
5. Capturas de tela e vídeo **desligados por padrão**; podem ser ativados posteriormente com mascaramento e consentimento para uma sessão de diagnóstico.
6. Compilar `WorkflowSkill{platform,operation,version,steps,inputs,assertions}`.
7. Revisar visualmente a habilidade, simular e testar com dados novos.
8. Propor revisão em caso de mudança de interface; jamais incorporar ações de risco à skill sem validação.

### Detalhes indispensáveis para a segunda geração

- Gravação robusta em formulários SPA e iframes, shadow DOM, eventos assíncronos e navegação multipágina.
- Identificação e edição de localizadores, preferindo role/label/testid quando estáveis.
- Diferenciar clique em link, seleção de categoria, dropdown, autocomplete, upload e submit.
- Persistir passos com precondições, pós-condições, custos, nível de confiança e plano de fallback.
- Comparar gravações do mesmo processo para gerar variações condicionais.
- Aprender com reparos **confirmados** em vez de aceitar qualquer sequência executada por um agente.
- Versionamento e rollback de habilidades; quarentena de procedimentos incompatíveis com a versão da página.

## 7. Roteamento dos executores

| Condição | Executor preferido | Próxima ação se falhar |
|---|---|---|
| Controle DOM único e conhecido | Playwright | Inspeção semântica adicional |
| Mudança estrutural com texto/label conhecido | Stagehand / locators dinâmicos | Midscene visual |
| Controle não acessível pelo DOM | Midscene / OCR | RPA visual supervisionado |
| File picker nativo | Playwright `setInputFiles` quando possível | RPA do Windows supervisionado |
| CAPTCHA / autenticação multifator | Humano | Retomar depois da validação |
| Publicação/cobrança ou envio irreversível | Verificação de autorização e requisitos | Intervenção humana |
| Resultado indeterminado após uma ação | Observador/verificador | Suspender retry e pedir revisão |

Implementar interface `ExecutionProposal { skillId, currentUrl, action, confidence, expectedEffect, risk, evidence }`, seguida por `PolicyDecision` e somente então `ExecutionReceipt`. A proposta pode vir de diversos agentes, mas apenas o orquestrador autoriza uma execução.

## 8. Pesquisa de tecnologias open source (23/11/2026)

**Execução e testes de navegador**
- [Playwright](https://github.com/microsoft/playwright): executor principal, contextos persistentes, localizadores, captura de trace, codegen.
- [Playwright MCP](https://github.com/microsoft/playwright-mcp): inspeção por agentes; preferir sandbox e permissões mínimas.
- [agent-browser](https://github.com/vercel-labs/agent-browser): CLI de navegador para desenvolvimento, snapshots e diagnóstico.
- [Stagehand](https://github.com/browserbase/stagehand): observe/act/extract e recuperação; candidato de fallback, licença MIT.
- [Midscene](https://github.com/web-infra-dev/midscene): inteligência visual integrada a Playwright, testes e dados de interface.
- [Browser Use](https://github.com/browser-use/browser-use): agente exploratório alternativo; medir custo/latência.
- [Skyvern](https://github.com/Skyvern-AI/skyvern): automações de maior porte; atenção à licença AGPL.
- [Browser Harness](https://github.com/browser-use/browser-harness): uso de sessão existente e execução de agentes.

**Ensino, captura, replay e RPA**
- [BrowserLearn](https://github.com/droidmaximus/browserlearn): gravar workflows no Chrome e exportar Playwright/Stagehand.
- [OpenAdapt](https://github.com/OpenAdaptAI/OpenAdapt): compilar demonstrações e reproduzir com verificação; atenção ao escopo Windows.
- [OpenSkills Recorder](https://github.com/V-rider/openskills-recorder): workflow versionado em `skill.json`.
- [FreeComputerUse](https://github.com/OthmaneBlial/FreeComputerUse): ensino e replay, avaliar maturidade e manutenção.
- [record-and-replay-skill](https://github.com/ugarchance/record-and-replay-skill): recorder para agentes e desktop.
- [open-record-replay](https://github.com/Marker-Inc-Korea/open-record-replay): demonstrar, sanitizar e exportar skills revisáveis.
- [rrweb](https://github.com/rrweb-io/rrweb): reprodução de sessões web para diagnóstico, não executor de publicação.
- [Puppeteer Replay](https://github.com/puppeteer/replay): playback do Chrome Recorder.
- [Ui.Vision RPA](https://github.com/A9T9/RPA): extensão + macro + OCR + desktop; verificar componentes não inclusos no repositório.
- [Automa](https://github.com/AutomaApp/automa): extensão com fluxos; avaliar licenciamento.
- [nut.js](https://github.com/nut-tree/nut.js): automação desktop por entrada nativa.
- [OpenRPA](https://github.com/open-rpa/openrpa): alternativa enterprise de automação Windows.
- [Tencent BrowserSkill](https://github.com/Tencent/BrowserSkill): inspecionar e operar navegador logado, avaliar isolamento.

**Projetos específicos dos marketplaces**
- [marketplace-lister-mcp](https://github.com/noobsplzwin/marketplace-lister-mcp): principal referência aberta de publicação via Playwright no Facebook.
- [sell-hub-public](https://github.com/Stathsh/sell-hub-public): worker de Facebook, inbox e desenho de adaptadores.
- [FBOT](https://github.com/Gunnerhillin/FBOT): publicar, monitorar e responder mensagens no Facebook em cenário automotivo.
- [facebook-mcp](https://github.com/opsec-bot/facebook-mcp): ferramentas MCP de marketplace; funções autenticadas carecem de validação de campo.
- [facebook-marketplace-extensions](https://github.com/ad449/facebook-marketplace-extensions): preenchimento e extensão; maturidade experimental.
- [Facebook_MarketPlace_Automation](https://github.com/Chidiwhite/Facebook_MarketPlace_Automation): Selenium + PyAutoGUI.
- [Facebook-Marketplace-AI-Auto-Reply](https://github.com/Scratchycarl/Facebook-Marketplace-AI-Auto-Reply): fila, memória e aprovação no atendimento.
- [olx-bot](https://github.com/LimaBrunno/olx-bot): automação do chat OLX; foco original é abordar vendedores, não publicar/atender comprador.
- [IA_Motos](https://github.com/RenatoFariaDv/IA_Motos): monitoramento de anúncios OLX; não é o fluxo vendedor.

**Agentes, orquestração, canais e IA**
- [OpenClaw](https://github.com/openclaw/openclaw): gateway de mensagens e agente; possível substituto do canal próprio.
- [Nod](https://github.com/n8n-io/nod): agente pessoal com computador próprio; estudar arquitetura, não instalar como dependência padrão.
- [OpenBot/CopilotKit](https://github.com/CopilotKit/OpenBot) e [OpenBot/Nightly](https://github.com/nightly-labs/openbot): plataformas diferentes de agentes; não confundir.
- [n8n](https://github.com/n8n-io/n8n) / [Windmill](https://github.com/windmill-labs/windmill): workflows opcionais; o projeto não os exige para uso local.
- [LangGraph](https://github.com/langchain-ai/langgraph): gestão de estado humano-agente para fluxos mais complexos.
- [Baileys](https://github.com/WhiskeySockets/Baileys) / [Evolution API](https://github.com/EvolutionAPI/evolution-api) / [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js): alternativas não oficiais de WhatsApp; risco de bloqueio e manutenção.
- [Ollama](https://github.com/ollama/ollama) / [llama.cpp](https://github.com/ggml-org/llama.cpp) / [LM Studio](https://lmstudio.ai/): LLM local, com fallback opcional de nuvem.
- [Promptfoo](https://github.com/promptfoo/promptfoo): avaliações de atendimento, segurança e prompt injection.
- [Langfuse](https://github.com/langfuse/langfuse): observabilidade opcional, evitar dependência na máquina fraca.

A lista acima representa **candidatos para auditoria**, não dependências já integradas. Reavaliar licença, última atividade, manutenção, segurança e compatibilidade de cada projeto. Nunca copiar código de terceiros sem revisar licença e atribuições. Em particular, alguns componentes Ui.Vision não estão contidos no repositório open source.

## 9. Distribuição, hardware e operação

**Modo leve padrão:** Node.js + SQLite + um Chromium controlado quando necessário; LLM remoto autorizado opcional. Sem Docker, Redis, WSL, Postgres ou múltiplos modelos residentes.

**Modo híbrido:** modelo local pequeno sob demanda (Ollama/LM Studio) e nuvem quando necessário; Playwright e inferência escalonada.

**Modo worker remoto:** núcleo do notebook delega tarefas a um worker em outro computador próprio e confiável, com autenticação mútua; não transferir sessões/cookies a serviços desconhecidos.

**Setup Windows alvo:** verificar SO, RAM/CPU/disco, instalar runtime assinado, diretório de dados protegido, checar Chromium, ensinar as plataformas, verificar canal celular e ativar apenas recursos homologados. A base atual é painel web local; empacotamento Tauri e instalador serão outra entrega.

**Persistência alvo:** `Products`, `Listings`, `Conversations`, `Messages`, `Jobs`, `Skills`, `TeachRuns`, `Approvals`, `AuditEvents`, `Accounts`, `Settings` e `Evidence`. Minimizar retenção de dados de compradores; política de exclusão e backups locais criptografados.

## 10. Segurança e conformidade

Riscos prioritários: restrição de contas pelas plataformas, vazamento de sessões, prompt injection em conversas, anúncio duplicado, preço enganoso, decisões comerciais sem autorização, mensagens duplicadas e gravação de dados pessoais.

Controles necessários: perfis de navegador separados; binding loopback; cookie de sessão local; validação de host e origem; dados excluídos do Git; criptografia de credenciais no dispositivo; senhas e OTPs excluídos dos procedimentos; limitação de retries; auditoria de comandos e aprovações; possibilidade de interrupção imediata pelo usuário; nenhuma solução de CAPTCHA/bloqueio.

**Fontes de consulta:**
- Playwright auth, dados de sessão: https://playwright.dev/docs/auth
- Playwright codegen: https://playwright.dev/docs/codegen-intro
- Condições OLX: https://ajuda.olx.com.br/s/article/termos-e-condicoes-de-uso
- Regras de publicação OLX: https://ajuda.olx.com.br/s/article/regras
- Como anunciar na OLX: https://ajuda.olx.com.br/s/article/como-publicar-anuncio
- Meta Terms: https://www.facebook.com/terms.php

Estas páginas podem mudar; verificar novamente antes de autorizar publicação/atendimento automático.

## 11. Engenharia de qualidade e evidências

**Pirâmide de testes:**
- Unitários para validação, limites comerciais, roteamento e estados.
- Integração para SQLite, fila, API, uploads, sessões e procedimentos compilados.
- E2E em **site local de teste** para gravação, seleção de campos, upload, replay, erros e confirmação.
- Homologação **nas contas autorizadas** para OLX e Facebook, com testemunho humano, capturas minimizadas, logs e sem comprador enganado.
- Testes adversariais: mudança de layout, logoff, MFA, modal inesperado, falha de rede, concorrência, falha após submit, reinício durante job, prompt injection de comprador, desconto não autorizado.

**Gate de produção:** nunca declarar que publicou até localizar o anúncio; nunca declarar que enviou até confirmar a mensagem na conversa correta. Mensurar taxa de sucesso real, falhas por plataforma, tempo, custo por inferência, intervenções, duplicações e falsos positivos.

## 12. Roadmap e critérios para cada etapa

| Fase | Objetivo | Critério de aceite |
|---|---|---|
| P0 — Fundamentos | Core, API, SQLite, rascunhos, políticas, laboratório | Testes locais repetíveis, dados persistentes; **já iniciado e testado** |
| P1 — Teach Studio | Capturar demonstrações e compilar habilidades com revisão | Demonstração gravada e replay realmente testado no laboratório em Windows |
| P2 — Facebook | Publicação real assistida e confirmação | Um anúncio autorizado real verificável, sem duplicação |
| P3 — OLX | Adaptador OLX aprendido/validado, publicador assistido | Um anúncio autorizado real verificável e estado correto |
| P4 — Atendimento | Leitura, correlação, propostas, respostas e retomada | Conversas de teste reais e monitoramento persistente nos dois sites |
| P5 — Canais | WhatsApp prioritário, Telegram alternativo | Cadastro e gestão pelo telefone, mensagens e alertas confiáveis |
| P6 — Agentes híbridos | Midscene/Stagehand, replay e recuperação governada | Troca controlada de executor, sem conflitos e sem ação irreversível não autorizada |
| P7 — Distribuição | Tauri, instalador e setup inteligente no Windows | Instalar em máquina limpa e voltar após reboot sem intervenção técnica |
| P8 — Homologação final | Uso prolongado e conformidade | Relatório de métricas reais, falhas, custo, privacidade e aceitação do vendedor |

## 13. Estado real da entrega inicial (v0.1.0)

**Implementado e executável:** servidor HTTP local com cookie de sessão, origem/host restritos, UI, cadastro de produtos com imagens, validação, SQLite, idempotência de preparação, dois rascunhos por produto, histórico de tarefas e auditoria, biblioteca de habilidades, exclusão de valores de campos na gravação, serviço de ensino Playwright opcional, laboratório local, replay restrito ao laboratório, bloqueio de cliques críticos no executor de sites reais, roteamento inicial de capacidades e testes unitários/integrados.

**Projetado ou em investigação:** agentes visuais integrados, reparação de procedimento, inbox real e negociação automatizada, canal WhatsApp/Telegram, IA local/nuvem, edição e sincronização real de anúncios, publicação externa, verificação independente em sites reais, processo de atualização, escalonamento remoto, pacote Tauri/instalador.

**Limitações atuais:** a captura de navegador requer instalar Playwright e baixar/usar Chromium; não há teste E2E real de navegador nesta entrega; demonstração de SPA complexa pode precisar ajustes; arquivos de fotos aceitos no painel são JPG/PNG/WEBP de até 5MB; o produto ainda não está pronto para ser entregue ao vendedor como robô autônomo.

## 14. Definição de pronto

O produto só será marcado como **pronto para seu irmão** quando ele conseguir cadastrar pelo celular um aparelho real, com fotos e preço, obter dois anúncios reais confirmados, receber/responder mensagens de compradores nas duas plataformas conforme autorização, gerir propostas respeitando regras, retomar uma execução após interrupção, resolver mudança de layout com recuperação/humano e demonstrar funcionamento estável num PC/notebook Windows sem ferramentas de desenvolvimento.

Até lá, as entregas são incrementos verificáveis do software — não promessas de automação em produção.
