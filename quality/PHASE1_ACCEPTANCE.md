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
