# Parte 1 — implementação e evidências (24/11/2026)

Base f1e508a. Branch hybrid-3-resilience; PR #4 continua rascunho. Não liberar publicação nem fazer merge com gates pendentes.

## Alterações
- e1a255d: supervisor cooperativo no worker manual e automático, exposição de diagnóstico e logs de CI.
- d2b9b1b: lockfile exclusivo, fencing token, limite de navegadores e liberação após fechamento.
- 416718d: fallback de modelos instalados no mesmo provedor, orçamento temporal, endpoint local restrito, benchmark vinculado a runtime e modelo.
- f94d64b: coordenador de recuperação semântica com seleção por histórico, separação de níveis de confiança e proteção de ações críticas.
- Esta revisão corrige resultados ambíguos/erros na verificação de localizadores, injeta cookies apenas com lease adquirido e separa testes sem dependências na CI.

## Evidência observada
- Node 22.16.0 em ambiente Linux isolado: 5 testes do supervisor e coordenador passaram na revisão 60d1562. Os quatro blobs de código/teste foram comparados via git hash-object com GitHub. Isso não comprova navegador, IA, Windows ou fluxo comercial.
- Actions 45385382897 / 45385372928: failure, runners sem nome, zero steps reportados; job Tauri skipped. Logs anteriores indisponíveis. Causa administrativa/infraestrutura não confirmada. Não remover gates nem registrar CI verde.
- Nenhuma ação em contas reais foi realizada.

## Aceite restante
- CI completa verde e artefatos; suíte de regressão e segurança executada.
- Verificar recuperação real de navegador e falhas de cada executor, incluindo sessões e reinício.
- Adaptadores complementares Stagehand / Browser Use / Skyvern / Midscene ou equivalentes, desktop e extensão: não concluídos. Não contar como integrados.
- Provisionamento de modelos/runtimes, benchmark com modelos reais, seleção por qualidade e recursos, supervisor de processos externos: ainda não comprovados/concluídos.
- Medições reais de memória, CPU e latência e auditoria de dependências.
- Manter Parte 1 aberta até que todos os critérios tenham evidência.

## Monitoramento adicional do sidecar
Esta revisão acrescenta heartbeat periódico por PID e detecção de estagnação pelo processo Tauri proprietário. O teste de integração Tauri/Windows continua pendente. A última execução 45385569867 falhou antes de registrar etapas e não gerou artefatos; as anotações existem, mas o conector rejeita o endpoint de leitura. Não inferir a causa específica.


## Continuação — evidências da revisão dac483c

- 0f30da4: provisionador local integrado ao AiRouter e API; inventário, consentimento, RAM/disco, digest, benchmark, bloqueio de ativação concorrente.
- 4886dd3: recuperação complementar independente pelo protocolo CDP (árvore de acessibilidade), integrada ao coordenador.
- b302e1f: manifesto oficial com origem TLS fixa, SHA-256 e validação de metadados; benchmark visual sintético; controle de provisionamento na interface.
- 4069c6f: recuperação de seleção de arquivos via filechooser do navegador; combina passos ensinados, verifica botão e arquivos, não repete upload incerto. Persistência de seletor recuperado somente após ação concluída.
- 8081802: dois testes de navegador real com páginas sintéticas em memória.
- da3996b: watchdog orientado a progresso do worker, reconciliação e notificações; sinal de vida deixa de avançar após inatividade persistente, sem executar segundo worker.
- dac483c: seleção de variantes instaladas, fallback após manifesto/benchmark inválido, limite de um download autorizado por solicitação, armazenamento de identidade verificada e trava durante inferência.

### Testes executados nesta rodada

Node v22.16.0, Linux isolado, Chromium 144.0.7559.96, driver Playwright disponível no ambiente (não é a instalação exata do lockfile do projeto).
23 testes executados, 23 aprovados, zero falhas e zero ignorados. As fontes isoladas e testes foram comparados por git hash-object com blobs publicados. O resultado inclui 2 testes com Chromium real, em documento sintético local, sem acesso a contas ou plataformas. Os contratos de runtime e registro de modelos foram testados com fixtures HTTP; **nenhum modelo de pesos reais foi baixado ou avaliado**. Não é a suíte de regressão completa nem certificação de integridade do aplicativo empacotado.

Comando para executar os novos testes em clone com dependências:
```sh
DESAPEGA_CHROMIUM_PATH="$(node -p "require('playwright').chromium.executablePath()")" node --test tests/phase1-{cdp-live,cdp-recovery,model-provisioner,official-manifest,playwright-live,provision-fallback,supervisor-progress,upload-executor,visual-eval}.test.js
```

### Bloqueio confirmado

Actions [45388738486](https://github.com/Mayconxzdev/Desapega/actions/runs/45388738486) e 45388729839 para dac483c: failure. No primeiro, Core Linux e Testes/Segurança/Sidecar têm runner_name vazio e zero steps; Tauri skipped. Não houve execução da suíte pelo Actions. Não se conhece a causa administrativa específica; endpoint de anotações recusado pelo conector. Conferir mensagem de erro na interface GitHub e permissões/limites de Actions, sem alterar cobrança automaticamente.

### Estado do aceite

- Recuperação CDP e filechooser: implementadas e verificadas isoladamente com navegador real. Não equivalem a integração completa de Stagehand, Browser Use, Skyvern, Midscene, FlaUI ou extensão.
- Provisionamento de modelos: lógica integrada e testada por contrato. Falta instalar runtime real, download e benchmark físico, e validar UI/API no build completo. Não declarar modelo visual homologado.
- Supervisor: teste de progresso/heartbeat isolado aprovado; restart Tauri e reconciliação no Windows empacotado pendentes.
- CI, regressão completa, auditoria, build, desempenho real, executores complementares e automação desktop/extensão: abertos.
- **Parte 1 NÃO homologada. PR em draft. Não fazer merge/release nem habilitar publicação real.**


## Rodada ampliada — 24/11/2026, revisão cc2f05b

### Engenharia efetivamente incorporada

| Commit | Entrega |
|---|---|
| 0165e76 | Runtime Ollama portátil Windows x64, v0.40.8, SHA-256 fixado, autorização, extração verificada, supervisão e integração com provisionador |
| f3e9926 | Observador independente de formulários e Shadow DOM, verificação de tipo/sensibilidade e pós-condição do alvo |
| 4560f94 | Exclusividade entre processos por SQLite, registro atômico, proteção no servidor e CLI |
| 54e6fb0 | Ciclo de vida exclusivo de sessão, fencing e liberação de perfil, evidência privada |
| 3cde262 | Histórico persistente de recuperação por operação, timeout e cooldown, diagnóstico na interface |
| 0793b6f | Inicialização concorrente segura de chave local, rejeição de chave inválida, sem regeneração silenciosa durante descriptografia |
| 6886ad2 | Testes de criptografia de produção e expansão da CI com navegador instalado |
| 51225e5 | Benchmark exige respostas específicas em casos críticos e extração estruturada; média não pode mascarar falha crítica |
| f4111e7 | Servidor llama.cpp local existente por contrato OpenAI compatível, configuração e fila de inferência serializada e limitada |
| 2d6a0ed | Descoberta de navegadores independente de diagnóstico de armazenamento, testes do gerenciador |
| cc2f05b | Nova verificação de segurança após recuperação semântica e testes reais do roteador híbrido |

### Evidência consolidada

- Node 22.16.0 / Linux isolado; Chromium 144.0.7559.96; Playwright disponibilizado pelo ambiente (não o lockfile do projeto).
- **75 testes executados, 75 aprovados, zero falhas e zero ignorados**, duração observada 7,88 s. Conjunto: tests/phase1-*.test.js e tests/hybrid3-ai.test.js; inclui regressões dos ciclos anteriores, portanto não somar 75 aos totais anteriores.
- **49 arquivos de código e testes** da reprodução local foram conferidos com a árvore Git de cc2f05b por SHA de blob; nenhuma divergência.
- Testes em navegador real em documentos sintéticos em memória: CDP, filechooser com arquivos de teste, observação de formulário/Shadow DOM e roteador híbrido (recuperação, cache, desafio de segurança e alvo crítico ausente). A tentativa de navegar para o laboratório HTTP local foi bloqueada pela política do navegador do ambiente; esses testes não são E2E HTTP do aplicativo nem validação de OLX/Facebook.
- Testes de processos/SQLite: exclusividade entre processos, recuperação após morte de processo, concorrência da chave local e prevenção de descriptografia com chave regenerada. Criptografia autenticada foi executada com a implementação do projeto.
- Ollama/llama.cpp, downloads, extração, processos Windows e respostas de modelos: contratos e fixtures; nenhuma instalação física do runtime Windows, nenhum benchmark de pesos reais ou provisionamento físico foi executado. A integração llama.cpp usa servidor existente, sem instalador automático próprio.
- Não foi possível inicializar o service worker da extensão Manifest V3 no Chromium disponível. Extensão não homologada e não integrada como executor de produção.
- Nenhuma ação em contas externas, credenciais reais, anúncio ou comprador.

### Reproduzir em clone completo

```sh
npm ci
npx playwright install chromium
export DESAPEGA_CHROMIUM_PATH="$(node -p "require('playwright').chromium.executablePath()")"
node --test --test-concurrency=1 tests/phase1-*.test.js tests/hybrid3-ai.test.js
```

### Bloqueio externo e critérios restantes

Actions [45398100999](https://github.com/Mayconxzdev/Desapega/actions/runs/45398100999) e [45398092006](https://github.com/Mayconxzdev/Desapega/actions/runs/45398092006) para cc2f05b: ambos failure; Core Linux e Testes, Segurança e Sidecar têm runner_name vazio e zero etapas; Build Tauri Windows skipped. Não há evidência de execução pelo Actions e não se confirmou a causa administrativa específica. Desktop remoto sem máquina disponível; clone privado integral, instalação de dependências exatas, auditoria npm, compilação Rust/Tauri, benchmark de modelos reais e regressão completa indisponíveis neste ambiente.

Continuam abertos: CI completa, auditoria, build/instalador Windows e reinício Tauri real; testes com pesos reais e desempenho físico; integração/homologação dos executores complementares e extensão/RPA desktop. As alternativas nativas CDP, observação DOM, filechooser e visão condicional são capacidades específicas, não a integração dos projetos Stagehand, Browser Use, Skyvern, Midscene, FlaUI ou UI.Vision. Não confundir contratos testados com operação comercial integral.

**Parte 1 não homologada. Manter PR #4 em draft, publicação real desativada e não fazer merge/release.**


## Rodada de integração dos complementos — 24/11/2026, revisão c40818d

### Engenharia publicada após 40b727a

| Commit | Entrega |
|---|---|
| 43a63e4 | Extensão MV3 própria, geração determinística, escopo restrito e confirmação DOM independente |
| 1178735 | Executor UI Automation nativo Windows, propriedade do diálogo, arquivos validados, sem repetição incerta |
| fe4bc76 | Promoção de canário condicionada a identidade/benchmark, rollback atômico |
| cd0d952 | Chamadas de SDK Stagehand e Midscene, workers isolados, instalação opcional |
| 6201f02 | Identidade real do campo antes de replay ou recuperação; impede seletor antigo apontar a outro campo |
| 7ba2985 | Prova HMAC do sidecar, limite HTTP loopback, bloqueio da porta ocupada |
| 7948a0c | Gate TAP completo sem skips/falhas, CI exige navegador e teste da biblioteca nativa |
| 75bcb99 | Workers locais Browser Use e Skyvern, venvs separados, instalação/auditoria |
| 2c4acb9 | Transporte stdio JSON-RPC MCP, sondagens sintéticas Marketplace Lister e BrowserLearn |
| b839e15 | Exportação de macro UI.Vision com dados sintéticos, apenas campos do laboratório |
| bbadb43 | Helper FlaUI.UIA3 5.0.0 e verificação de hash, somente laboratório |
| fd8a90d | Smoke obrigatório dos seis SDKs/MCPs originais com modelo local verificado |
| df6b770 | Compilador BrowserLearn e importação de workflow como rascunho; revisão Git fixada do Marketplace Lister |
| 79b5215 | Painel de integrações, autorização separada, rascunho sintético, importação/exportação, opção de benchmark visual |
| c40818d | Lock de instância obrigatório antes de abrir o banco no smoke externo |

São 15 commits de engenharia, 56 arquivos alterados, 1696 inserções e 124 remoções em relação a 40b727a, antes deste registro.

### Evidências da revisão c40818d

- Node v22.16.0, Linux isolado, Chromium 144.0.7559.96, driver Playwright fornecido pelo ambiente (não equivale à instalação do lockfile).
- **110/110 testes Node aprovados**, 35 arquivos de teste, 0 falhas, cancelamentos, skips ou todo, duração 9,321 s. **3/3 testes Python aprovados**, duração 0,520 s. Total combinado 113; não somar resultados históricos, pois são regressões cumulativas.
- 74 blobs de código e testes conferidos com a árvore Git de 79b5215; os dois blobs alterados na reprodução local por c40818d também coincidem. Não foi feito clone/compilação integral.
- Execução real de Chromium em documentos sintéticos em memória, HTTP local, processos, SQLite/locks, criptografia, stdio JSON-RPC com servidor fixture. O teste do roteador rejeitou campos com ID antigo que agora representavam valor mínimo/descrição, e encontrou o preço correto.
- Testes dos complementos originais: contratos com dependências injetadas/fixtures. Não houve instalação nem execução real de Stagehand, Midscene, Browser Use, Skyvern, Marketplace Lister, BrowserLearn ou FlaUI. O exportador UI.Vision foi testado, não a extensão UI.Vision original. OpenAdapt não foi integrado; BrowserLearn é o caminho escolhido de ensino complementar.
- Nova tentativa de execução da extensão própria em Chromium headed/Xvfb terminou com fechamento do navegador antes da página de teste. A extensão tem código e integração, mas ainda não tem evidência de carga real.
- Prova HMAC do lado Node executada; lado Rust, UI Windows, UIA/FlaUI, build do frontend e instalador não executados.
- Nenhum modelo real baixado/avaliado, nenhuma conta real conectada, nenhum anúncio publicado, nenhuma autorização comercial alterada.

### Matriz de aceite atual

| Capacidade | Estado verificável |
|---|---|
| Núcleo híbrido, CDP, filechooser, identidade do campo, processos/locks | Testes focados reais e contratos aprovados no Linux |
| Extensão própria | Implementada, contratos aprovados; carregamento real pendente |
| UI Automation Windows / FlaUI | Implementados com contratos; execução física/compilação FlaUI pendentes |
| Stagehand, Midscene, Browser Use, Skyvern | Chamadas SDK implementadas e integradas como observadores opcionais de laboratório; instalação, smoke original e uso comercial não homologados |
| Marketplace Lister MCP | Sondagem read-only de fotos sintéticas por stdio; pacote original e integração operacional comercial pendentes |
| BrowserLearn | Sondagem MCP e compilação/importação de rascunho sintético; execução do SDK original pendente |
| UI.Vision | Exportação de macro testada; execução na extensão original e integração operacional pendentes |
| Runtime/modelo adaptativo | Provisionamento, digest e gates implementados; download/benchmark de pesos reais e desempenho físico pendentes |
| Painel frontend | Código ligado à API; build e teste visual/funcional integral pendentes |
| Segurança, regressão integral, auditoria, Rust/Tauri, instalador Windows | Pendentes de ambiente/CI |

### Reproduzir sem contas reais

Em clone completo e ambiente autorizado, manter DESAPEGA_LIVE_PUBLISHING=false. Instalar dependências conforme lockfile, executar npm audit --audit-level=high (raiz e frontend), instalar Chromium Playwright, depois npm run test:phase1, npm run test:homologation, python tests/optional_python_observers_test.py. Compilar frontend, sidecar e executar cargo test --manifest-path src-tauri/Cargo.toml --locked --lib e build Tauri Windows conforme .github/workflows/ci.yml. Nenhuma execução parcial conta como gate completo.

Complementos são opcionais e pesados; instalações exigem consentimento. Com Python 3.11/3.12 e .NET 8/Git adequados, os comandos disponibilizados são npm run observers:install -- --consent, npm run observers:install-python -- --consent --provider=browseruse --python=<caminho absoluto do Python> (repetir para skyvern), npm run mcp:install -- marketplace --consent (repetir para browserlearn), npm run flaui:install -- --consent (Windows). Definir a mesma pasta DESAPEGA_DATA_DIR usada pelo aplicativo. Em Configurações, preparar modelo local com opção de visão e benchmark; encerrar o aplicativo e executar npm run test:external -- --consent. O comando recusa instância concorrente, dependência ausente, modelo não verificado ou resposta incorreta. Ainda testar extensão própria em Chromium real, diálogo UIA/FlaUI real, importação/execução UI.Vision original, compilação BrowserLearn original, e perfis de hardware; não habilitar contas comerciais com estes testes sintéticos.

### Impedimentos confirmados

Actions [45405501892](https://github.com/Mayconxzdev/Desapega/actions/runs/45405501892) e [45405490134](https://github.com/Mayconxzdev/Desapega/actions/runs/45405490134) para c40818d: failure, runner_name vazio e zero etapas em Linux e Windows; build Tauri skipped. Causa administrativa específica não confirmada. Registro de pacotes e clone privado integral indisponíveis no ambiente local por resolução de rede. Desktop Commander: nenhuma máquina conectada na conta principal; outro dispositivo offline. Não é possível transformar contrato em homologação por alteração do relatório.

**Parte 1 permanece ABERTA. Não realizar merge, release ou habilitar publicação real. A Parte 2 não foi iniciada nesta rodada.**


## Continuação de confiabilidade e homologação física — 24/11/2026

Revisão de engenharia 8e143ef, base 496620ed. Seis commits de engenharia.

| Commit | Entrega |
|---|---|
| 4ed8b7d | Cancelamento cooperativo por AbortSignal, encerramento de SDK travado, rejeição de inventário truncado e identidade de resposta do modelo |
| 506b10f | Cinco testes adicionais, incluindo processo filho e Chromium reais e contratos HTTP locais |
| 247967f | Manifesto de integridade de toda a árvore do Ollama gerenciado, ambiente de processo restrito e origem de laboratório estrita |
| cb85bc6 | Teste de extensão real obrigatório na homologação Windows |
| 6e07290 | Dois testes físicos de diálogo Windows/UIA e FlaUI, compilação do helper em CI antes da suíte |
| 8e143ef | Smoke físico do runtime e recuperação visual de três campos sintéticos, identidade antes/depois; restauração e fechamento do runtime gerenciado no smoke dos SDKs |

### Evidências desta rodada

- 119/119 testes Node.js focados, zero falhas, cancelamentos, skips ou todo; duração 11,62 s. 3/3 testes de contratos Python, duração 0,525 s. Total combinado 122. Resultados cumulativos, não somar aos anteriores.
- Fontes e testes modificados que foram executados foram reproduzidos localmente e conferidos por SHA de blob do GitHub; Node 22.16.0, Chromium 144.0.7559.96 e driver Playwright disponível no ambiente, não a instalação exata do lockfile.
- Novas execuções reais: cancelamento de processo filho, HTTP loopback, inventário Chromium acima de 300 campos. Testes de Ollama/SDK usam fixtures; não são execução de pesos nem SDKs originais.
- Extensão: teste real executado separadamente com falha antes da página por indisponibilidade do sandbox Chromium no ambiente Linux root. Outra tentativa padrão headless alcançou a navegação, bloqueada por ERR_BLOCKED_BY_ADMINISTRATOR. Não desativar segurança para aprovar. Esse teste não integra os 119 focados aprovados.
- Testes físicos de Windows/UIA/FlaUI e smoke de modelos/SDKs originais foram incorporados, mas não executados fisicamente. Nenhuma publicação, login ou mensagem em conta real.
- O novo manifesto schema 2 rejeita instalação gerenciada antiga ou alterada; não sobrescreve silenciosamente os arquivos. Uma instalação antiga precisa ser substituída por pacote oficial verificado em operação de manutenção. Desempenho do hash integral no Windows não medido.

### Portões de homologação

Em clone autorizado Windows com dependências e Chromium instalados, o comando npm run test:homologation exige a suíte integral, teste de extensão real e diálogos UIA/FlaUI. Para FlaUI, compilar helper com npm run flaui:install -- --consent em pasta isolada e apontar DESAPEGA_FLAUI_TEST_ROOT para ela. O novo npm run test:runtime -- --consent exige aplicativo encerrado, modelo de visão local previamente verificado, benchmark real e identificação visual dos três campos. npm run test:external -- --consent restaura runtime gerenciado quando possível e exige os SDKs originais instalados. Ambos se limitam a dados sintéticos. Relatórios de contratos não substituem esses comandos físicos.

Actions 45408167647 e 45408153872: failure; Core Linux e Windows sem runner e zero etapas, build Tauri skipped. Check runs registram uma anotação por job falho, mas seu conteúdo não está acessível; causa administrativa específica não confirmada. Não há build, auditoria integral ou regressão completa desta revisão comprovados.

**Parte 1 permanece aberta. PR #4 em draft; não liberar produção, merge ou publicação real.** Os complementos externos continuam restritos ao laboratório, sem confirmação operacional em plataformas comerciais. A Parte 2 permanece fora do escopo.
