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
