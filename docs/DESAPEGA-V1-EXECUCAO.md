# DESAPEGA V1.0 — plano mestre de execução e continuidade

**Atualização:** 05/12/2026. **Rodada corretiva de código `c62617c` com QA local 642/642 em 167 arquivos, 0 falhas, ZIP Windows íntegro e CI independente [47578631777](https://github.com/Mayconxzdev/Desapega/actions/runs/47578631777) **4/4 jobs verdes** e artefato `desapega-windows-candidate` publicado. Comercial segue não homologado.** **Após teste do usuário:** Native Messaging já comunicando com 2 abas; OLX continua bloqueada externamente sem sessão interna, Facebook possui sessão interna, WhatsApp precisa novo pareamento após backup, OpenRouter tem credencial elegível mas teste real de categoria `not_verified`. Groq pode guardar chave cifrada pendente sem inferir; Companion ganhou diagnóstico autenticado somente leitura por plataforma. Essas mudanças precisam de CI e instalador próprio; C02–C06 e A4 não foram comprovados. Não incluir APIs no Git, não mover cookies de navegadores e não considerar campos DOM sincronizados como prova comercial. O diagnóstico e a execução pertencem à revisão incremental na branch `desapega-nuvem`.

**Atualização:** 05/12/2026. **Baseline técnica verificada:** commit `45c01edfa997c9b2d8eb489b3e96e8bb2182d757`, branch `desapega-nuvem`, Actions `47570753883` verde em quatro jobs, 640/640 testes em 166 arquivos e auditorias raiz/frontend sem vulnerabilidades. O handoff e os dados do instalador estão em [Handoff PC de casa](v1/44-HANDOFF-PC-CASA.md). Repositório: https://github.com/Mayconxzdev/Desapega. Workspace: `C:\Users\mirk\Desktop\Desapega-nuvem`.

Este é o plano único de execução, consolidando decisões do proprietário, missão W1–W12, pesquisas browser-first e simplificação cloud-first. Não é declaração de entrega comercial. Leia também [produto](DESAPEGA.md), [contratos](CONTRATOS_E_ARQUITETURA.md), [roadmap](ROADMAP_E_HOMOLOGACAO.md), [segurança](../SECURITY.md) e [evidências](../IMPLEMENTATION_STATUS.md). Em divergência de tecnologia/prioridade, prevalece a direção atual deste plano; os invariantes de segurança, autorização e integridade continuam obrigatórios. Atualize referências antigas ao alterar capacidades; não replique este plano.

### Instalação guiada após revisão de dezembro (mesma V1, sem stack paralela)

O instalador distribui Tauri, sidecar, Companion e host Native Messaging. O assistente da etapa B detecta **somente** navegadores instalados e permite ao vendedor escolher separadamente Brave/Chrome/Edge para OLX e Facebook. O ID estável da extensão é derivado de chave pública empacotada, e o host dos navegadores escolhidos é registrado em HKCU com consentimento explícito. Não utilizar políticas de instalação forçada, `--load-extension` no perfil cotidiano ou editar as preferências internas do navegador para contornar o pedido de permissão. Uma autorização de "Carregar sem compactação" é necessária em cada navegador escolhido; em seguida o Companion conecta via Native Messaging, sem copiar cookie. O vendedor pode optar por abrir páginas oficiais automaticamente ao iniciar o Desapega; sem opt-in, há botão único para abri-las.

As chaves de cada provedor validado são cifradas (DPAPI CurrentUser no Windows, chave vinculada a dados locais nos ambientes de teste) e persistem no SQLite; as conexões OpenRouter/Cloudflare podem coexistir, Groq permanece pendente sem inferência até confirmação inequívoca de custo zero. Teste de persistência inclui matar/reabrir store e executar fallback. Não mover segredos para Git, pasta de instalação, ZIP, arquivos de configuração em claro ou repositório. Limpeza deliberada do perfil apaga chaves e sessões; instalação/atualização comum preserva. Mensagens de sucesso exigem verificação independente de anúncio e conversa real; leitura genérica DOM não certifica titularidade. C02–C06/A4 seguem não homologados.

## 1. Produto e experiência definitiva

Assistente pessoal para poucos celulares usados, não loja, ERP, plataforma de marketing ou laboratório de agentes. Um setup Windows para leigos conecta contas pessoais da OLX e do Facebook Marketplace com WhatsApp ou Telegram. O vendedor anexa fotos reais e escreve “S23 de 128 GB, bem conservado, com caixa. Quero 1800 nele, pode negociar até 1650.” Os comandos são em texto. Não exigir terminal, Docker, workflow, seleção de SDK/modelo, IMEI, custo, mínimo, nota fiscal ou armazenamento quando não indispensável. Perguntar somente campo necessário, uma vez por produto/versão.

Fluxo obrigatório:
1. Receber e agrupar texto, fotos e legendas do vendedor autenticado, deduplicar e reconhecer intenção (testar conexão, vender, alterar, pausar, retomar, confirmar, cancelar, consultar). O teste responde pelo canal e não cria produto nem anúncio. Não confundir avaliação de preço ou texto de comprador com comando.
2. Validar fatos, persistir produto com ID estável, preço e piso privado, duas intenções idempotentes. Preparar copy PT-BR de fatos confirmados e fotos reais. Não inventar especificações.
3. Publicar automaticamente nas duas plataformas autorizadas sem aprovação por anúncio após configuração/qualificação. Verificar conta, título, preço, ID, URL e status ativo. Informar resultado separado. Rascunho não é sucesso. Nunca repetir publicação incerta.
4. Acompanhar todos os anúncios próprios de celulares ativos e verificados nas contas autorizadas, inclusive os manuais. Em cada consulta periódica, responder a todos os compradores elegíveis com o preço vigente e os fatos do aparelho certo. Contexto segregado por produto, anúncio, conta e conversa. Ao encontrar dois anúncios manuais possivelmente do mesmo celular, pedir uma única confirmação por chat antes de vincular os dois.
5. Ao receber aceite claro de um preço autorizado, enviar ao vendedor o valor e o link oficial da conversa. Pausar as respostas só naquela conversa para que o titular combine dia e local. O aceite não confirma a venda. Usar Pix ou dinheiro e local público, sem endereço residencial, reserva, troca ou destaque pago. Sem piso ou desconto padrão autorizado, manter o preço. Agendamento e comprovante de comprador não provam liquidação.
6. Venda confirmada pelo vendedor autenticado (ou fonte independente legalmente autorizada e qualificada em A4, se existir): congelar negociação, cancelar tarefas incompatíveis, encerrar ambos os anúncios e verificar efeitos. Se um falhar, reconciliar e informar qual. Reabertura só por comando explícito e reconciliação.

**Meta:** R$ 0 em licenças/mensalidade/inferência no perfil padrão; energia/internet não inclusas. Não contratar plano, destaque ou inferência paga automaticamente. Gratuidade depende das condições atuais dos serviços, sem garantia de cotas permanentes nem de ausência de restrição externa.

## 2. Decisões arquiteturais

- Núcleo único Node.js >=22.13, SQLite local, fila/outbox/leases/fencing/reconciliação existentes; React/Vite, Tauri/WebView2, NSIS, DPAPI. Sem segundo banco de estoque, segundo scheduler ou executor comercial concorrente.
- Browser-first: extensão Desapega Companion na sessão autorizada do titular e Playwright/DOM/CDP existentes. Escolha por saúde, prova, escopo e recursos. Não depender de APIs oficiais dos marketplaces nem planos profissionais. Preservar integração OLX opcional existente, desligada no padrão se inelegível. Não usar endpoints privados, credenciais de terceiros, stealth ou contornar WAF/CAPTCHA/2FA. Login não equivale a autorização para toda operação. Restrição externa encerra tentativa, não dispara fallback para contorná-la.
- Worker + TransportFailoverOrchestrator são os donos de efeitos externos. Pré-condições, lease, idem_key, commit_started, readback independente. Sem retry cego pós-commit; apenas reconciliação. Fallback somente falha técnica pré-commit comprovada e alternativa qualificada; estado final pelo domínio.
- Regras e fatos primeiro. A IA na nuvem é opcional para interpretação ambígua de texto. Nenhum piso, token, cookie, endereço, documento, histórico integral ou conversa de outro comprador em prompt. Fotos reais acompanham o anúncio. Consentimento e conteúdo não confiável são tratados separadamente.
- Sete papéis lógicos existentes: vendedor, produtor, publicador, negociador, vigia, supervisor, auditor. Não significam sete processos ou sete LLMs. AgentTeam/Action Hub nativos são base; OpenClaw opcional com ferramentas tipadas, escopo/lease, sem exec/write/browser/fs/gateway arbitrário, sem acesso direto ao banco. Core funciona sem ele.
- OmniRoute opcional. Standalone verificado adiciona ~1.516 MiB; não instalar/iniciar automaticamente em PC fraco. Conexão direta é padrão; gateway remoto só privado, autenticado, TLS, sob controle do titular, sem transferir sessões de marketplace. Nuvem não elimina necessidade de navegador ativo em algum lugar.
- Reutilizar IR/skills/observações. Drift invalida procedimento; observadores read-only com orçamento. Não promover habilidade por saída de LLM ou fixture única, nem autoeditar permissões/regras/código durante venda.
- Proposta de interface com Início, Anúncios e Configurações. Mostrar contas, anúncios ativos, resultado por plataforma, próxima consulta e exceções. O vendedor assume no chat da plataforma. Conversas, fila, métricas e ferramentas de laboratório saem da navegação cotidiana, com diagnóstico recolhido.
- Não reescrever stack nem instalar tudo pesquisado. Remover componente somente após inventário de imports/rotas/testes/artefatos, prova de não uso e migração. Preservar dados, .serena, mudanças locais e histórico. Sem Docker/WSL, Ollama/LM Studio, n8n/Nod ou agentes independentes obrigatórios.

## 3. Protocolo obrigatório para agentes e registro único

A tabela da seção 5 é a única lista de trabalho. IMPLEMENTATION_STATUS.md é histórico de evidências, não outro backlog. Roadmap mantém os contratos A/C/D; IDs atuais os referenciam. Não criar um plano espelhado, “v2 final”, nova branch por tarefa ou outro tracker.

Estados: PENDENTE (não demonstrado), PARCIAL (código reaproveitável, lacuna), EM_EXECUCAO (ID reivindicado com agente, UTC, HEAD, arquivos e lease de trabalho explícito), QA_OK (integrado, teste verde, artefato vinculado), REAL_OK (efeito real autorizado com escopo), BLOQUEADO (motivo verificável e próxima ação), DISPENSADO (alternativa e motivo com prova). Marcar [x] só quando o aceite daquele ID estiver satisfeito no nível declarado. QA_OK não é REAL_OK. Reabrir apenas se regressão ou alteração invalida evidência; preservar histórico.

Antes de editar: git status --short --branch; git log -5 --oneline; git diff --stat; git diff --cached --stat; git worktree list; git fetch origin; git rev-list --left-right --count HEAD...origin/desapega-nuvem. Ler AGENTS, este plano, IMPLEMENTATION_STATUS, contratos e código/testes pertinentes. Buscar função, nome, rota e referência antes de criar arquivo. Se já existir, testar/integrar/corrigir a lacuna. Conferir outros agentes e QA ativos, sem imprimir segredos. Não alterar revisão sob homologação. Reivindicar um ID por vez; tarefas independentes só em áreas disjuntas. Lease vencido exige conferir processo e working tree antes de reassumir. Worktree isolada somente quando necessário; registrar base, caminho e patch. Nunca reset/clean/force push para limpar.

Durante: contrato → reproduzir → patch mínimo → teste focal positivo/negativo → ligação ao chamador real → regressão → auditoria → evidência → revisão. Não copiar código sem licença compatível ou executar scripts de terceiros sem inspeção. Nada de stub/TODO declarado entregue. Nenhum helper, scheduler, gateway ou estado duplicado. Implementações alternativas só como fallback testado ou laboratório não carregado.

Após: um commit coerente por pacote, atualizar o ID neste plano e evidência histórica em IMPLEMENTATION_STATUS.md no mesmo commit. Registrar agente, UTC, base/commit, arquivos, teste/comando n/n, falhas/skips, escopo da prova, artefato com SHA256, risco, próximo ID e lease liberado. Se suíte em execução, não marcar QA_OK. Sem push/merge/release sem autorização. Consolidar em main por fast-forward ou PR revisado quando autorizado, sem perder commits locais. Em 04/12 origin/main estava em 0eccdbe, origin/desapega-nuvem em fa30bed. Não começar pela main antiga. Sem reimplementar W1–W6 porque nova conversa não lembrou.

Logs e provas redigidos; não expor piso, IDs pessoais, tokens ou credenciais. Reteste isolado não substitui regressão integral reprovada. Se a sessão acabar, checkpoint verificável; não iniciar pacote dependente com gate reprovado.

## 4. Fases e critérios de execução

Ordem: confirmar baseline → W7.1/W7.2 → W8 → W9 → W10 → W11 → W12. W8–W10 são prioridade comercial. W6+ é expansão, pode ser preparada em paralelo em área sem conflito. Não criar novo motor para substituir o que funciona. Não exigir LLM para operar L3. Não remover gates para obter A4.

### W1–W6 — reaproveitar, não repetir

W1 autonomia e evidências, 72h, incidentes: src/autonomy/. W2 política de oferta e revalidação, src/policy.js. W3 sinais de venda/OCR/reabertura/migração v8, src/sales/. W4 preservação da oferta e injeção suspeita. W5 gateway OpenRouter, quota/degrade/catalog, L3 determinístico, Ollama L5 opcional, OmniRoute standalone. W6 provider-connect.js, OAuth PKCE, consentimento, health e FreeCloudConnect. Evidências registradas: 516/516, 533/533, 554/554, 559/559, 564/564, 569/569 (W6, 145 arquivos); Python/Rust 3/3 cada, npm audit 0/0, smoke sidecar e importação isolada. São resultados do histórico de fa30bed, não reexecução nesta documentação. W6 só qualifica OpenRouter em QA; múltiplos provedores e inferência real não comprovados. FB real de 26/11 é histórico específico, não prova desta revisão ou OLX. Extensão OLX no Brave é caminho existente a qualificar por operação.

### W6+ — múltiplos provedores de texto

Reusar CommercialGateway, FreeCloudGateway, ProviderConnect, ModelRegistry e quota ledger. Qualificar de três a cinco provedores de texto com modelos de licença aberta, limites gratuitos verificáveis e termos compatíveis. Guardar nome, protocolo, modelo, URL permitida, cotas, consentimento, link de cadastro e forma de provar gratuidade. Selecionar por qualidade em PT-BR, capacidade, cota, latência e custo máximo zero. Cortar a rota antes de despachar se preço ou conta estiverem incertos. Usar cache, circuit breaker, timeout e alternativa por regras locais. Proteger chaves com DPAPI, sem segredos em logs nem prompts. Preservar PKCE e callback loopback efêmero. Testar resposta e custo antes de liberar cada conexão.

OpenRouter existente: https://openrouter.ai/keys ; modelos gratuitos https://openrouter.ai/collections/free-models/ . Groq texto/STT: https://console.groq.com/keys ; quotas https://console.groq.com/docs/rate-limits . Ollama Cloud remoto: https://ollama.com/settings/keys ; https://ollama.com/pricing . Gemini opcional: https://aistudio.google.com/apikey ; política de dados https://ai.google.dev/gemini-api/docs/pricing . OmniRoute opcional: https://github.com/cheaper-inference/OmniRoute . Nenhuma dessas rotas novas é declarada integrada/gratuita sem verificação de conta, modalidade e termos. L3 determinístico é padrão sem chave, L5 local opcional. Não colocar outro gateway no caminho crítico.

Voz foi retirada do fluxo aprovado. O aplicativo pede texto quando recebe apenas áudio. O runtime padrão não usa a credencial de transcrição de instalações antigas.

### W7 — runtime e confiabilidade

Reusar AgentTeam/Action Hub existentes. Auditar ferramentas tipadas por papel, escopo e lease, receipts, idem_key, cancelamento, timeout, crash/restart pré e pós commit, tentativa atrasada e acesso cruzado. Uma instância de worker. OpenClaw opcional somente se benefício mensurável, com deny exec/write/browser/fs e sem mutação direta; core nativo deve operar sem ele. Se não agregar, marcar DISPENSADO no perfil leve com evidência, sem alegar integração. Não instalar sete processos/LLMs para sete papéis lógicos.

### W8 — publicação verificada

Reusar publish-procedure, listing-evidence, facebook-marketplace-flow, adapters, worker e extensão. Pré-checagem autorização/sessão/conta; preencher somente fatos confirmados, fotos e campos exigidos, sem boost. Wizard com readback; commit único, verificar página própria independentemente do clique. Distinguir ativo/rascunho/análise/rejeitado/pausado/vendido. Rascunho inequívoco (ID, conta, conteúdo) pode retomar o MESMO anúncio por caminho legítimo, intenção vinculada, ausência de ativo comprovada e readback independente; máximo duas tentativas qualificadas. Não criar outro anúncio após resultado incerto; ambiguidade vira reconciliação ou exceção. Não contornar restrições. ListingVerified exige ID, URL e status ativo, título/preço/conta. Testar status, preço divergente, duplicidade, timeout pós-commit, crash, cancelamento e bloqueio. C02 exige as duas contas reais e produto genuíno.

### W9 — atendimento periódico leve

20 min por padrão; opções 5/10/15/20/30/60, persistência SQLite, mudança sem restart. Intervalo desde última leitura concluída por conta/sessão, não só bucket. Timer local barato; sem estoque ativo/conta/autorização não abrir browser. Sem mensagem nova zero chamadas IA. Extensão/Android/e-mail são pistas passivas, não forçam leitura fora do intervalo padrão nem provam mensagem. Reutilizar sessão/aba, serial no PC fraco, até 2 recursos se medido. Reconciliar não lidas, vincular produto/thread/message ID, ignorar próprias mensagens e terceiros. Dedup por identidade, hash só pista complementar. Persistir cursor, detectar inbox_desync, priorizar venda sobre resposta velha. Manifest V3 suspende worker: persistir estado e recriar alarmes. Testes intervalo, restart, mudança ao vivo, sessão rotacionada, sem estoque, falha rede, dedup, reconciliação.

### W10 — guarda de resposta

Reusar buyer-reply, negotiation, validateOutboundText. Guard final comum antes de envio e commit: produto atual e ativo, preço vigente/contraproposta autorizada, piso/teto, desconto acumulado, fatos conhecidos, pagamento/entrega e contexto. Automático até 400 caracteres/4 linhas como meta; sem cortar número/fato. Se falhar, uma regeneração segura, template ou pergunta única. Não enviar se nada seguro. Revalidar âncora, preço, fatos, lease e estado antes de commit, verificar eco novo com ID. Testar preço errado, oferta abaixo piso, injeção, garantia/parcelamento inventados, fato de outro produto, nova mensagem, venda/revisão concorrente. Não vazar piso em log, prompt, export ou tool.

### W11 — linguagem natural

Reusar renderNaturalBuyerReply, histórico recente, variar aberturas com contexto (5 respostas seguidas, últimas 3), PT-BR curto, fatos verificados. Não fingir digitação/presença humana ou usar delays para ocultar automação. Intervalo serve eficiência e preferência, não evasão. Não adicionar delay artificial ao ciclo de consulta. Regra primeiro, IA só quando necessária.

### W12 — métricas e distribuição

publish_success_rate, reply_p95, guard_reject_rate, quota_burn_pct por provedor, draft_leak, false_sale_rate, autonomy_level. Numerador/denominador, janela e fonte; sem 100% em amostra vazia. Distinguir latência de chegada/processamento/intervalo. Logs rotativos redigidos, incidentes alimentam W1, fila/efeitos incertos/próxima consulta. UI simples; diagnóstico avançado recolhido. A4 só com prova real.

Setup NSIS x64 em Windows suportado; diagnosticar WebView2, rede, disco, RAM, browser, Node portátil, DPAPI e DB. Preparar automaticamente dependências essenciais e reutilizar existentes. Chromium fallback, extensão/native host com habilitação legítima guiada pelo titular; não copiar perfis/senhas nem instalar silenciosamente contra política. Downloads versionados, SHA/assinatura quando disponível, retomada e rollback. Usuário só login/QR, canal, regras, chave IA opcional com links e teste. Sem terminal, Python/Rust/npm/WSL no destino. Setup leve sem OmniRoute/Ollama obrigatório, addon consentido sob demanda. Autostart opcional, bandeja, pausa e recuperação de fila. Upgrade preserva dados/sessão/fotos/regras, backup/restore antes de migração; uninstall opção preservar/apagar com confirmação, sem apagar outros perfis. Não desativar SmartScreen/antivírus. Versão/commit/SHA256, NotSigned declarado. Testar instalação limpa, upgrade/uninstall e jornada física em outro Windows.

## 5. Registro canônico inicial (atualizar aqui)

QA_OK abaixo é histórico técnico comprovado documentalmente em fa30bed, não homologação comercial nem prova automática de revisão futura. Nenhum ID reivindicado nesta edição.

| ID | Estado | Aceite / próxima ação | Evidência |
|---|---|---|---|
| W1 | [x] QA_OK | Níveis, evidências, API/rebaixamento | 93fab33; 516/516 |
| W2 | [x] QA_OK | Ofertas e revalidação | cf1d4c8; 533/533 |
| W3 | [x] QA_OK | Sinais, OCR, migração, reabertura; liquidação independente pendente | f622483; 554/554 |
| W4 | [x] QA_OK | Preservar oferta, injeção não executa | 986f752; 559/559 |
| W5 | [x] QA_OK | Gateway, L3 sem chave/Ollama, Chromium interceptado | 3633580; 564/564 |
| W6 | [x] QA_OK | OpenRouter PKCE, consentimento e health | fa30bed; 569/569 |
| W7.1 | [x] QA_OK | AgentTeam/Action Hub: escopo, dedup de lease, crash real e reconciliação | 573/573; release e2080216; lease liberado |
| W7.2 | [x] DISPENSADO | OpenClaw não obrigatório no perfil leve; manter laboratório existente, core nativo validado | sidecar leve 7 papéis, HTTP/UI/MCP; sem ativar OpenClaw |
| W8.1 | [x] QA_OK | Status/identidade exata; rascunho nunca é ativo; item novo só com baseline e ID único | 575/575, release 4871f21fd561; Chromium interceptado, não conta real |
| W8.2 | [ ] PARCIAL | Nova intenção de disponibilidade pode ativar mesmo rascunho com ID/URL/título/preço confirmados, 6/6 Chromium; automático pós-commit original ainda falta | d12074b; conta real C02 pendente |
| W8.3 | [ ] PARCIAL | UI agora mostra estado de registro por Brave/Chrome/Edge e permite registro assistido somente com autorização e ID real. Sem ID carregado, heartbeat, sessão ou leitura/escrita em conta legítima | Revisão local sobre eeecab; handshake e autorização do titular pendentes |
| W9.1 | [ ] PARCIAL | Intervalo de inbox 20min ajustável 5–60min e preferência UI, 12/12 focal; regressão final em curso | 4794689 |
| W9.2 | [ ] PARCIAL | Inbox/IDs/dedup e reconciliação existentes; leitura real nas duas contas não demonstrada | scheduler e conversation-runtime |
| W10.1 | [ ] PARCIAL | Guard comercial em respostas automáticas/manuais; sellerCounter só pelo titular e piso revalidado; 19/19 focal | f03715d, 36385af |
| W10.2 | [ ] PARCIAL | Mensagem de origem e preço/fatos revalidados pré-commit, eco/reconciliação externa ainda exige conta real | f03715d, 36385af |
| W11 | [ ] PARCIAL | Cinco variantes PT-BR e similaridade das últimas 3, sem inferência extra; teste focal verde | 608d453 |
| W6+.1 | [ ] PARCIAL | Multiconexão OpenRouter/Cloudflare, seleção UI e fallback seguro testados por fixtures; Groq exposto mas conta free sem atestação é bloqueada. Provas de inferência real por conta e terceira rota pendentes | PC-casa 05/12: teste cloud 4/4, sem custo por simulação; commercialProof=false |
| W6+.2 | [x] DISPENSADO | Fluxo aprovado usa texto e fotos. Voz sai da interface e do runtime padrão. | Evidência histórica de voz em 7aef9a6 |
| W6+.3 | [ ] PARCIAL | OmniRoute opcional com rota real zero custo ou dispensar | standalone/smoke W5 |
| W12.1 | [x] QA_OK | Sete métricas com denominador e sem sucesso vazio; 609/609 regressão, ainda sem amostra comercial real | 23fe548, f00d359; commercialProof=false |
| W12.2 | [x] QA_OK | Setup A–G e ativação expressa; NSIS 42.261.386B NotSigned, 2630/2630 hashes, UI nativa isolada, 609/609 e manifesto técnico; D01/D02 ainda exigem PC de casa | f00d359; SHA256 27FC9864B387C7EAA1783F205B4AD08305BF341C7182F70E80581CC54223DCE7 |
| W12.3 | [x] QA_OK | Commit `45c01ed`; Actions `47570753883` verde nos quatro jobs; artefato ligado ao SHA, manifesto/assinatura/hashes verificados e smoke de janela/API/UI isolada passou. ZIP de instalação local criado e validado. Sem prova de instalação/upgrade no perfil existente | NSIS SHA-256 `364D615CFE9F7D770A28BF394A43B023863C47B6E7B323E78EA070FBAFD40D58`; ZIP SHA-256 `D4010D02E60E7CDDA7BE584AE283FC0E79806FD00F4AA984F84947837A447013`; `commercialProof=false` |
| C01 | [ ] PARCIAL | Teste de ida e volta pelo canal e cadastro por texto com fotos. Confirmar em sessão real do titular. | Base 94fd128, canais simulados e SQLite temporário |
| C02 | [ ] PENDENTE | Dois anúncios genuínos e verificados | FB histórico |
| C03 | [ ] PENDENTE | Inbox/resposta real em ambas | Chromium interceptado |
| C04 | [ ] PENDENTE | Negociação e fatos reais, piso privado | W2 QA |
| C05 | [ ] PENDENTE | Editar/encerrar ambas com readback | QA |
| C06 | [ ] PENDENTE | Venda real confirmada e encerrada | W3 QA |
| D01 | [ ] PENDENTE | Instalação limpa em PC destino, login/QR | histórico parcial |
| D02 | [ ] PARCIAL | Candidato `45c01ed`, 41.137.112 bytes, SHA256 `364D615CFE9F7D770A28BF394A43B023863C47B6E7B323E78EA070FBAFD40D58`, `NotSigned`; Actions validou conteúdo/sidecar/Companion; smoke local comprovou janela nativa, 44 elementos UIA, API protegida e DB isolado. Upgrade real pelo NSIS completou no caminho instalado. Preflight postinstall: app presente, sem tocar credenciais; DB íntegro, 88 registros DPAPI mantidos e 0 produtos/anúncios. Teste de desinstalação/reinstalação isolada pendente porque não há Sandbox/VM disponível. SmartScreen não deve ser desativado | Actions `47570753883`; snapshot pré-upgrade `%LOCALAPPDATA%/Desapega/backups/preupgrade-45c01ed.sqlite`, SHA256 `84E82AD15C435E218405091E761065D91BD20B736FA74C7739AC1BD1F506C3FF`; ZIP `releases/Desapega-PC-Casa-20261205-45c01ed.zip`, SHA256 `D4010D02E60E7CDDA7BE584AE283FC0E79806FD00F4AA984F84947837A447013`; `commercialProof=false` |
| D03 | [ ] PENDENTE | Inferência real gratuita, L3 sem chave/Ollama | W5/W6 QA |
| D04 | [x] QA_OK | Commit `45c01ed`: CI completo e teste local integral **640/640** em 166 arquivos, 0 falhas/skips/cancelamentos/TODO; Python 3/3, Rust/MSVC 3/3, frontend, sidecar, varredura de segredos e auditorias raiz/frontend 0 vulnerabilidades; smoke nativo do instalador passou. Primeiro gate local teve 2 falhas de configuração/fixture, corrigidas e repetidas integralmente. C01–C06 não foram testados em contas comerciais | `%TEMP%/Desapega-Mission-final-eeecab-4.log`; artefato `qa-test-report-1` da [run 47570753883](https://github.com/Mayconxzdev/Desapega/actions/runs/47570753883); `commercialProof=false` |
| A4 | [ ] PENDENTE | 72h reais, gates e amostra comercial | nunca fixture |

Formato de transição: ID | estado anterior → novo | agente | UTC | base/commit | arquivos | teste/comando n/n + falhas/skips | tipo de prova | artefato e SHA256 | risco | próximo ID | lease liberado. Subitem novo só por lacuna independente comprovada, sem renumerar. Não marcar feito por mera instalação de biblioteca.

## 6. QA e definição de pronto

Dados sintéticos em dataDir temporário; nenhuma publicação fictícia em conta real. Separar fixture, SQLite/HTTP, Chromium interceptado, runtime físico, inferência real e conta real. Testar rede, quota, sessão expirada, ambiguidade, crash pós-commit, reinício, preço/venda concorrentes, restore. Testes focados node --test, descoberta tests/v1 existente. Ao fim de pacote npm run test:homologation ou npm run qualify:autonomy -- <novo diretório absoluto> (suíte + auditorias); 0 falhas/skips/cancelamentos/TODO; npm audit --omit=dev raiz/frontend 0; Python unittest e Rust/MSVC 3/3, frontend build, sidecar isolado e smoke HTTP/UI/MCP quando aplicável. Backup/restore antes de migração. Não executar duas suítes pesadas no mesmo checkout. Não enfraquecer assert ou excluir teste para ficar verde. Reutilizar provas somente se revisão/hash/escopo correspondem.

A4: 72h reais observadas sem EffectUncertain aberto, C01–C06/D01–D04, 20 publicações reais por plataforma, zero draft_leak, 10 vendas reais confirmadas sem falso positivo, 50 respostas pertinentes, guard_reject_rate <8%, zero violação de piso. Não fabricar volume ou duplicar produto. Conta nova não herda autorização/prova de outro titular. Sem promoção por relógio simulado.

Perfil leve a medir (metas de engenharia, não resultados): Windows x64 8 GB RAM sem GPU/modelo, 4 GB apenas se SO/browser suportarem. Um Node core + WebView2 + navegador, sem serviços pesados ociosos. Idle core alvo RSS <=250 MiB, CPU média <=2%, setup leve alvo <=150 MiB (distinguir instalado/download/Chromium extra). Medir boot, CPU/RSS/disco idle e ciclo real. Zero IA sem nova mensagem. PC desligado/suspenso não processa: retomar fila ao retornar.

Pronto técnico: setup novo, primeiro uso guiado, sem dependência de IA local, fluxo ponta a ponta testado, sem cobrança automática, código/registro coerentes. Pronto comercial: adicionalmente provas reais, A4 e operação em PC destino. Se falta prova real, declarar candidato técnico com próximo teste específico, não V1 comercial concluída.

## 7. Tecnologias externas: seleção e descarte

Referências não são obrigação de instalar. Verificar licença, versão, manutenção, dependências, segurança, termos, PT-BR, memória/latência e ganho frente ao existente. Código público não significa licença aberta. Integrar só se lacuna registrada e chamador real. Não copiar código de extensão fechada.
- Manter Playwright/DOM/CDP e Companion MV3; FlaUI/Win32 apenas diálogo próprio qualificado. Automa e UI.Vision são alternativas de UI se resolverem falha técnica, sem segundo scheduler.
- Referências de publicação e inbox: HARON416/Facebook-Marketplace-Auto-Poster, Scratchycarl/Facebook-Marketplace-AI-Auto-Reply, ad449/facebook-marketplace-extensions, LimaBrunno/olx-bot, noobsplzwin/marketplace-lister-mcp, opsec-bot/facebook-mcp. Inspecionar licença e operação; não importar endpoints privados. Publicador Marketplace, MarketBoot, MarketPilot: referência de UX, não dependência paga/limitada.
- Stagehand, Midscene, Agent Browser, Browser Use, Skyvern, Nanobrowser, WebOperator, BeatBrowser: diagnóstico/observação read-only e propostas; laboratório sob demanda, não empacotar todos. Android Automate/RemoteInput, Appium/Maestro, Droidline, scrcpy: alternativa futura se aparelho disponível, não caminho crítico. n8n/Nod/Power Automate/Docker/WSL/LM Studio/Ollama obrigatório e sete LLMs dispensados no padrão. LiteLLM/Free-LLM e roteadores alternativos só por benefício medido; não duplicar gateway.
- Fontes para implementação: https://playwright.dev/docs/locators ; https://playwright.dev/docs/actionability ; https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle/ ; https://developer.chrome.com/docs/extensions/reference/api/alarms/ ; https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging ; https://core.telegram.org/bots/api ; https://v2.tauri.app/distribute/windows-installer/ ; https://github.com/AutomaApp/automa ; https://github.com/A9T9/RPA . Consultar condições vigentes antes de ativar qualquer serviço.

## 8. Checkpoint inicial

04/12/2026: local e origin/desapega-nuvem em fa30bed, main 0eccdbe. Apenas .serena/ não rastreada antes da documentação, preservada. W1–W6 não repetir. Patch periódico anterior em worktree temporária não integrado nem aprovado integralmente; conferir e reaproveitar se válido. Próximo ID W7.1; depois W8.1/W8.2. A4 e C/D reais não comprovados. Este documento não executou testes, migração, instalação ou promoção. Atualize registro antes de editar, depois evidência e checkpoint. O proprietário não precisa explicar novamente o objetivo a cada sessão.

## Histórico de voz W6+.2

O commit 7aef9a6 registrou a experiência de transcrição com Groq Whisper. O formulário e a transcrição no runtime padrão foram retirados desse produto. Os testes e o contrato local legado permanecem como referência. A qualificação C01 é feita com texto e fotos.
\n## W8.2 — retomada conservadora do mesmo rascunho (QA focal)\n\nA rota de disponibilidade pode executar uma **nova intenção distinta** para ativar um rascunho que já tem URL/ID estável, status explícito `draft`, título e preço iguais ao produto local. Exige ação exata `Publicar` dentro do próprio cartão e revalida todos os campos após o registro de commit. Só retorna sucesso após um GET novo mostrar **o mesmo ID** ativo. Qualquer ambiguidade, preço alterado ou mudança de estado impede o clique; pós-commit sem prova exige reconciliação, nunca replay. Testes 6/6 em Chromium interceptado (ambas plataformas, atualização idempotente, drift e preço incorreto). Isso **não implementa** ainda a criação automática dessa nova intenção após rascunho observado na publicação original; W8.2 segue PARCIAL. Operação real C02 não comprovada.\n
