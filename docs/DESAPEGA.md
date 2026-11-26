# DESAPEGA — Adaptive Cooperative Sales Engine

**Especificação normativa v1.0 · 25/11/2026 · Arquitetura-alvo, não declaração de entrega comercial**

Esta é a referência central de produto e arquitetura. Leia em conjunto com [Contratos](CONTRATOS_E_ARQUITETURA.md), [Ferramentas](CATALOGO_TECNOLOGIAS.md), [Implementação e homologação](ROADMAP_E_HOMOLOGACAO.md) e [Estado verificado](../IMPLEMENTATION_STATUS.md). A documentação anterior foi arquivada fora da árvore ativa e pode ser consultada como referência histórica, sem substituir as diretrizes vigentes.

## 1. Objetivo, público e experiência

Assistente pessoal voltado à revenda de celulares usados, com foco em simplicidade operacional (sem impor a complexidade de uma loja completa, ERP ou plataforma de marketing em massa). Windows local-first, contas pessoais gratuitas na OLX Brasil e Facebook Marketplace, com o navegador como transporte principal. APIs comerciais de marketplace podem ser avaliadas como alternativa ou complemento ao fluxo via navegador, sem constituir dependência obrigatória nem exigir contratação de planos. Um único login legítimo por plataforma quando necessário; WhatsApp pessoal (self-chat) como canal principal e Telegram como alternativa ou complemento. Na experiência padrão, o vendedor envia fotos e linguagem natural, dispensando o preenchimento manual de formulários, a gravação de workflows ou a seleção rotineira de SDK, modelo, navegador ou fallback — mantendo opções técnicas e de diagnóstico acessíveis quando úteis. O vendedor acompanha exceções relevantes e decisões comerciais. O app opera continuamente enquanto PC e rede estiverem disponíveis e retoma tarefas persistidas quando reinicia.

![Conversa ilustrativa com vendedor](ilustracoes/01-conversa-vendedor.svg)

Exemplo: “Vende esse iPhone 13, 128 GB, bateria 87%, bem conservado. Quero 1900 nele, mínimo 1750.” O mínimo é opcional e privado. Modelo, preço e fotos devem bastar para iniciar o fluxo quando os demais dados exigidos são conhecidos; perguntar apenas o que realmente falta. Sem obrigar IMEI, custo, armazenamento ou limite mínimo. Não inventar especificações, categoria, localização, estado ou acessórios. Agrupar fotos enviadas em sequência, reconhecer legenda e contexto, deduplicar entregas dos canais e evitar loops no self-chat. Não publicar mensagens ambíguas, pedidos de avaliação de preço, cancelamentos ou textos de terceiros como comandos.

A sequência desejada é publicação e confirmação independente por plataforma, acompanhamento de interessados, resposta em linguagem natural em primeira pessoa do vendedor (sem alegar fatos não confirmados), negociação, encaminhamento de decisões e, somente após confirmação inequívoca de venda, atualização do inventário e dos dois anúncios. Notificar “publicado” apenas depois de verificar o resultado, nunca depois de criar uma tarefa ou rascunho. Se só uma plataforma concluir, informar seu estado separadamente. Não prometer vendas, disponibilidade ininterrupta ou ausência absoluta de falhas.

## 2. Regras comerciais definitivas

| Regra | Comportamento |
|---|---|
| Publicação | Automática nas duas plataformas, sem aprovação adicional de rotina após configuração e qualificação da operação |
| Preço | Anunciado conforme vendedor; limite opcional separado, nunca público |
| Negociação | Dentro da faixa autorizada, sem fechar; abaixo da faixa recusar ou consultar vendedor se necessário |
| Sem limite | Não conceder desconto sem autorização do vendedor |
| Reserva | Não reservar automaticamente, continuar atendendo interessados até venda confirmada |
| Pagamento | Pix ou dinheiro; nunca confiar em comprovante de comprador como confirmação de recebimento |
| Entrega | Local público, sem endereço residencial, somente combinar encontro conforme decisão do vendedor |
| Troca/destaque | Não aceitar trocas, não comprar destaque/impulsionamento |
| Informação desconhecida | Perguntar ao vendedor apenas quando necessário; deduplicar pergunta; responder interessados quando fato confirmado |
| Fechamento | Aprovação do vendedor para compromisso final; aceitar proposta não é marcar vendido |
| Venda | Confirmação explícita de venda real, cancelar tarefas incompatíveis, parar negociação e reconciliar ambos os anúncios |
| Privacidade | Nunca compartilhar mínimo, credenciais, endereço privado ou conversa de outro comprador |

![Negociação ilustrativa](ilustracoes/02-negociacao.svg)

A IA escreve e interpreta; código e dados aplicam regras, verificam valores e fatos. Negociar R$1.800 num anúncio de R$1.900 com limite privado de R$1.750 é permitido; recusar R$1.600; não revelar o mínimo. A decisão “Fala que faço 1850” deve vincular a proposta correta; caso existam várias indistinguíveis, solicitar identificação. A resposta sobre nota fiscal confirmada para um produto pode ser reutilizada em ambas as plataformas, nunca presumida para outro aparelho. Conversas e identidades de compradores ficam segregadas.

## 3. Arquitetura e princípios

![Arquitetura geral](ilustracoes/03-arquitetura.svg)

Núcleo coeso em Node.js + SQLite, interface React/Vite, shell Tauri/WebView2 e instalador NSIS como base atual de referência, reunindo comunicação WhatsApp/Telegram, mídia, inventário, negociação, fila durável, motor de automação, verificador independente, memória operacional e provisionamento. A arquitetura prioriza coesão (evitando fragmentação desnecessária em robôs ou bancos concorrentes sem ganho técnico), mantendo abertura para avaliar e integrar componentes especializados quando agregarem valor. Um produto possui identidade estável, anúncios por plataforma/conta, histórico de versões, conversas, propostas e estados. OLX e Facebook atuam como adaptadores específicos sobre o mesmo domínio. Integrações externas são substituíveis; APIs de marketplace podem ser avaliadas e combinadas ao fluxo browser-first conforme pertinência. Evoluções ou migrações na stack podem ser consideradas mediante ganho técnico concreto, evitando reescritas puramente estéticas.

### Princípios de referência

- Local-first, sem exigir serviço pago ou infraestrutura pesada; serviços em nuvem (gratuitos ou configuráveis) podem ser utilizados de forma opcional, com consentimento, quotas e dados minimizados.
- Inteligência por capacidade: interpretação de texto, planejamento, visão, validação e resposta são tarefas distintas. Código determinístico e modelos de IA podem atuar de forma complementar, escolhendo a abordagem mais confiável e eficiente para cada etapa.
- Cooperativo: observações, planos e experiências são compartilhados por contratos tipados; o núcleo mantém governança sobre operações comerciais e ações críticas.
- Assíncrono: tarefas independentes avançam em paralelo; mutações são coordenadas por recurso/sessão, com responsabilidade clara por cada efeito externo.
- Aprendizado operacional: foco em procedimentos e memória operacional; técnicas complementares de adaptação ou ajuste de modelos podem ser avaliadas separadamente quando tecnicamente viáveis e seguras, preservando a integridade do código.
- Segurança, identidade, escopo, limites, auditoria, resultado externo e privacidade são invariantes. A autorização expressa foi declarada pelo proprietário; evitar repetir questionários desnecessariamente, preservando provas reais e verificações ativas.
- Qualidade baseada em evidência real; estado “instalado” não equivale automaticamente a “integrado”, “homologado” ou “operacional”.

## 4. Sete métodos complementares

![Cooperação de especialistas](ilustracoes/04-cooperacao.svg)

1. **Determinístico evolutivo:** Playwright, DOM e CDP constituem uma base primária de execução, podendo operar isoladamente ou em conjunto com outros executores compatíveis. Procedimentos conhecidos e verificados podem ser reutilizados, e o que qualquer especialista aprende e valida pode ser compilado em procedimento determinístico. Parametrizar dados do aparelho em vez de fixá-los em scripts, priorizando rótulos e semântica sobre seletores frágeis.
2. **Observação semântica cooperativa:** Playwright, Testing Library DOM, CDP, Agent Browser, Stagehand e observadores compatíveis coletam contexto estrutural, acessibilidade e significado de campos. A observação é vinculada à versão/snapshot da página; referências efêmeras são tratadas como temporárias e revalidadas frente à interface atual e evidências, evitando decisões por votação cega.
3. **Visual:** Midscene, modelos multimodais e ferramentas visuais complementares enriquecem a interpretação de componentes quando o DOM não basta ou quando o sinal visual agrega confiabilidade. Cruzar resultado visual e estrutura sempre que disponível; interações baseadas em coordenadas podem ser avaliadas como recurso complementar mediante verificação de contexto, evitando cliques cegos. Processar imagem mínima e redigida, invalidando cache quando o contexto muda.
4. **Planejamento agentic:** Browser Use, Skyvern, Stagehand e planejadores compatíveis podem decompor subtarefas desconhecidas, incluindo fluxos multi-etapas permitidos. As etapas propostas são tipadas com pré/pós-condições, mantendo governança do núcleo sobre ações críticas e efeitos externos. Gerar e validar alternativas antes de mutar, reconciliando operações incertas antes de novas tentativas.
5. **Nativo:** Playwright File Chooser, Win32 e FlaUI colaboram em diálogos de arquivo da sessão própria, podendo ser combinados ou alternados conforme capacidade do ambiente. Verificar PID, janela, controle, arquivos e efeito, mantendo escopo restrito ao processo da sessão.
6. **Demonstração e replay:** BrowserLearn, OpenAdapt, Codegen, rrweb, Teach Studio e referências RPA podem ser utilizados para registrar, compilar, reproduzir e diagnosticar experiências. O rrweb atua principalmente como evidência e replay de sessão em complemento aos executores, enquanto a gravação humana permanece como opção útil para diagnóstico ou ensino assistido, sem ser obrigatória na rotina.
7. **Aprendizado cruzado:** conceitos de produto/preço/fotos/categoria/disponibilidade e estratégias genéricas de recuperação podem ser compartilhados entre plataformas. Seletores, identidade, contexto e efeitos específicos são revalidados separadamente em cada plataforma.

## 5. Cooperação assíncrona e inteligência adaptativa

![Execução assíncrona](ilustracoes/05-assincrono.svg)

O motor mantém fila durável e um barramento de eventos. Recepção, organização de fotos, análise de produto, operações em plataformas diferentes, monitoramento, inferência e aprendizado podem avançar de forma independente respeitando orçamento de hardware. Observações de leitura sobre um snapshot podem ser paralelas; modificações são serializadas por recurso e sessão, evitando concorrência destrutiva sobre a mesma página ou fechamento duplicado do mesmo negócio. Resultados atrasados são descartados se a versão do estado mudou. Observadores redundantes podem ser cancelados após uma proposta válida, aplicando limites configuráveis de tempo, memória, chamadas e concorrência.

Modalidades: sequencial (dependência), paralela (tarefas independentes), consultiva (especialista solicita observação), competitiva (candidatos read-only), consensual (evidências corroboram identidade), assíncrona (aprendizado e diagnóstico) e determinística (procedimento conhecido). Ferramentas compartilham dependências de Chromium/CDP e IA, de modo que a diversificação complementa — mas não substitui — o tratamento de falhas comuns. A ativação simultânea de múltiplos frameworks pode ser dosada dinamicamente conforme orçamento de hardware, perfil da tarefa e benefício esperado, sem obrigar nem excluir combinações válidas.

## 6. Capability Router e recuperação

![Roteamento e reconciliação](ilustracoes/06-roteamento.svg)

![Capability Router](ilustracoes/13-capability-router.svg)

Registro de capacidade por SDK/versão/operação, estado de saúde, requisito de modelo/hardware, dependências, escopo, latência, resultados verificados, falhas e tempo de recuperação. Para operação ativa, selecionam-se candidatos instalados, auditados e qualificados no contexto; ferramentas ainda em avaliação podem operar em modo experimental ou de laboratório. A classificação orienta-se por evidência recente, confiabilidade, custo e tempo — permitindo reordenação adaptativa em vez de ordem fixa rígida. Soluções simples e conhecidas podem ser priorizadas, combinando contribuições de especialistas sempre que agregarem valor. Pontuações ilustrativas de referência devem ser substituídas por métricas medidas em execução real.

| Falha | Resposta |
|---|---|
| Seletor antigo/HTML alterado | Observações semânticas; revalidar identidade; aprender candidato |
| Ambiguidade ou componente visual | Especialistas visual/semântico, validação independente; não escolher arbitrariamente |
| Etapa desconhecida | Planejamento limitado e verificado; se não puder validar, preservar tarefa |
| Upload | File Chooser, UIA/Win32/FlaUI conforme capacidade |
| Browser travado | Encerrar apenas processo próprio, recuperar sessão e reconciliar |
| Internet/serviço indisponível | Backoff com jitter, circuit breaker e fila; outra plataforma segue |
| Modelo indisponível | Outro modelo qualificado ou regras determinísticas; não inventar resposta |
| SDK incompatível | Isolar dependência (bulkhead), outro mecanismo saudável |
| Canal desconectado | Reconexão, outbox persistente, Telegram se configurado |
| Reinício | Leases expiradas, recuperar estados e verificar efeitos pendentes |
| Resultado externo incerto | Reconciliar com evidência independente; jamais repetir às cegas |
| Sessão expirada/desafio | Preservar estado e solicitar login/verificação legítima |

Resiliência não é garantia de zero falhas. Idempotência interna, leases, fencing, outbox e reconciliação reduzem duplicidades; sem garantia externa de idempotência não prometer exatamente uma vez. Nunca aprender um procedimento para superar uma restrição de serviço. Não tratar uma ação negada como falha de seletor.

## 7. Aprendizado operacional compartilhado

![Ciclo de aprendizagem](ilustracoes/07-aprendizado.svg)
![Compilador de skills](ilustracoes/08-compilador.svg)

![Memórias segregadas](ilustracoes/15-memoria.svg)

![Aprendizado cruzado](ilustracoes/14-aprendizado-cruzado.svg)

![Evolução operacional](ilustracoes/12-evolucao.svg)

Criar **Shared Operational Memory**, **Shared Observation Store**, **Universal Skill Compiler**, **Experience Learning Engine** como responsabilidades do núcleo (nomes propostos, não módulos já entregues). Memórias semântica (significado), procedimental (IR), episódica (evidência redigida), visual (características não sensíveis), recuperação (classe/solução), desempenho (métricas), comercial (fatos separados) e configuração (capacidades). Não armazenar indiscriminadamente screenshots, cookies, credenciais, compradores, conteúdo de páginas externas ou dados pessoais em skills. O limite privado fica apenas no domínio comercial.

Cada execução produz trilha estruturada de observação, decisão, ação, versão, efeito e verificação. Experiências bem-sucedidas podem gerar skill candidata parametrizada; falhas geram diagnósticos, não regras automaticamente confiáveis. Generalizar campos, etapas, guardas, pré-condições, resultados esperados; compilar para executor compatível. Validar em fixture variada e contexto permitido, comparar versões e evidências, promover conforme qualificação, acompanhar regressões e reverter. Não executar código arbitrário gerado por LLM. O executor determinístico aprende do semântico/visual/agentic e devolve novas evidências aos demais. Aprendizado não altera regras comerciais, permissões ou limites.

Em operação futura, maior reaproveitamento pode reduzir inferência e latência; não existe curva percentual garantida. Medir taxa de reaproveitamento validado e custo real. Mudança de layout, versão, idioma, sessão ou categoria pode invalidar uma skill. Preservar versão anterior e evidências. Aprendizado sem qualificação permanece candidato.

## 8. Jornada comercial

![Jornada multicanal](ilustracoes/09-jornada.svg)

Mensagem/fotos → identificar produto e intenção → persistir produto e dois pedidos → adaptar dados → duas filas independentes → observar/planejar/preencher/validar → commit único permitido → verificar anúncio no contexto da conta → persistir IDs/links → notificar resultado confirmado. Formulário completo conhecido pode dispensar Teach Studio. Formulários multi-etapas requerem qualificação de categoria, campos exigidos, transições e resultado. Dados ausentes não são preenchidos com palpites. Não criar anúncios falsos para QA.

Monitorar inbox por sessão autorizada; vincular anúncio/conversa/ID de mensagem/produto. Respostas contextualizadas e deduplicadas, sem ler áreas pessoais não relacionadas. Conferir antes e após envio; resultado incerto não reenviar. Fatos faltantes geram uma pergunta persistida ao vendedor e resposta inicial honesta; ao confirmar, atualizar produto e responder apenas conversas ainda pertinentes. Ofertas simultâneas não reservam; controlar versão e estado. Atualização de preço é evento independente e deve revalidar propostas em fila. Venda confirmada congela negociação, cancela envios obsoletos e atualiza disponibilidade/encerramento dos dois anúncios de forma reconciliável.

## 9. Smart Setup e manutenção

![Configuração inicial](ilustracoes/10-setup.svg)

1. Diagnosticar Windows, hardware, memória, disco, GPU, rede, WebView2, navegadores e runtime.
2. Inventariar capacidades presentes e reaproveitar downloads ou instalações compatíveis, evitando duplicação desnecessária. Verificar versão, integridade, licença, auditoria, compatibilidade e smoke real; isolar ambientes por SDK quando necessário. Se uma instalação falhar, reavaliar capacidades disponíveis e selecionar alternativa saudável, preservando auditorias de segurança.
3. Escolher IA local por benchmark de texto/planejamento/visão, considerando memória e latência; serviços em nuvem opcionais podem ser configurados com consentimento e minimização de dados. Modelos menores tendem a atender bem NLP e classificação, enquanto modelos multimodais ou de maior capacidade podem ser avaliados para visão e planejamento conforme o hardware disponível. O modo determinístico permanece disponível como base ou fallback. Verificar identidade e consentimento antes de usar runtimes externos.
4. Login legítimo de OLX e Marketplace em perfis próprios, pareamento QR de WhatsApp ou configuração de Telegram. O vendedor fornece apenas ações necessárias e dados comerciais. Manter sessões vinculadas à máquina local, sem copiar sessões de outro PC.
5. Validar sessão, capacidades de cada operação, canal, regras e recuperação. Distinguir “preparação local”, “conta conectada”, “operação qualificada” e “comercial pronto”, diferenciando telas concluídas de prontidão real.
6. Iniciar filas, monitoramento e outbox; exibir estado verdadeiro e notificar exceções relevantes. A escolha de frameworks pode ser automatizada, mantendo controles avançados disponíveis quando necessário.
7. Saúde periódica e atualizações com versões fixadas, auditoria e rollback. Instalação, atualização, desinstalação, persistência e retomada verificadas em Windows limpo.

## 10. Organização e manutenção

Manter a estrutura existente como base de referência: src/server.js, store.js, worker.js, policy.js; src/channels, sales, platforms, automation, browser, ai, integrations, runtime e frontend/src. Evoluir contratos em módulos coesos de orquestração, memória, aprendizado, verificação, provisionamento e observabilidade conforme a necessidade técnica, evitando movimentações amplas ou duplicação de responsabilidades apenas por convenção nominal. Interfaces de especialistas devem usar resultados tipados e testáveis, mantendo coerência do backend comercial. A jornada real pelo navegador é o eixo prioritário, podendo ser complementada por APIs oficiais e projetos externos sempre que trouxerem utilidade comprovada.

## 11. Definição de pronto

![Gates de conclusão](ilustracoes/11-gates.svg)

O projeto pode ser considerado completo após atender ao checklist aplicável em [Roadmap e homologação](ROADMAP_E_HOMOLOGACAO.md), incluindo instalação limpa, mensagem real, login, publicação comprovada nas duas plataformas pelo fluxo browser-first (com APIs de marketplace como opção complementar), atendimento, negociação, atualização, retomada e falhas injetadas. Distinguir teste unitário, fixture Chromium, SDK físico com inferência simulada, IA real, conta real e operação comercial. Contagens de testes complementam — mas não substituem — os gates externos. A arquitetura acima orienta a evolução do sistema.

## 12. Referências e leitura

O [catálogo tecnológico](CATALOGO_TECNOLOGIAS.md) explica cada ferramenta, papel, integração e fontes. O [contrato normativo](CONTRATOS_E_ARQUITETURA.md) operacionaliza a arquitetura. O [roadmap](ROADMAP_E_HOMOLOGACAO.md) organiza implementação e testes. O [estado atual](../IMPLEMENTATION_STATUS.md) informa os fatos comprovados na última execução. As ilustrações são originais, estáticas e conceituais; não representam screenshots reais, desempenho medido ou venda realizada.
