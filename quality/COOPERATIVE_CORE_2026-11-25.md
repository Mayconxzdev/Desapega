# Evidências — núcleo cooperativo e memória versionada (25/11/2026)
Este relatório é evidência de implementação, não nova especificação. Fonte normativa: [Desapega](../docs/DESAPEGA.md), [contratos](../docs/CONTRATOS_E_ARQUITETURA.md), [roadmap](../docs/ROADMAP_E_HOMOLOGACAO.md).

## Alterações verificadas
- src/automation/recovery-coordinator.js: modo cooperativo para observação read-only, grupos de até dois especialistas da mesma classe, orçamento/timeout, identificação independente, descarte de conflito e revalidação. O modo sequencial legado permanece para outras estratégias. Métricas registram resultados verificados, e circuit breaker existente continua operando. Nenhum executor recebe controle simultâneo da mutação.
- src/automation/router.js: integra modo cooperativo em observadores semânticos de campos não críticos, compara identidade estrutural efêmera e URL, retorna contribuintes, bloqueia divergência; memória consultada após seletores originais e antes de recuperação. Sem ampliar permissões externas ou habilitar SDKs de laboratório em produção.
- src/automation/shared-field-memory.js: memória SQLite de campos tipados e rótulos fixos, com hash de plataforma/origem/caminho/tipo/entrada (sem query), escopo por plataforma e 30 dias de validade, máximo 128 revisões globais e quatro por chave. Aprende somente após readback, identidade e observador independente. Não contém valores, fotos, nomes de compradores, URLs em claro, tokens nem código. Revisões qualificadas, quarentena e superseded; nova revisão exige execução verificada. A atualização é transacional e usa leitura atual, para evitar perda de conhecimento concorrente. Estado agregado exposto no runtime. Não é ainda compilador universal de workflow nem rollback automático de ações de publicação.
- src/browser/replay.js: chama aprendizagem somente após ação real de campo, não dry-run ou botão final.
- src/store.js: claim transacional pode excluir plataformas com job running; WorkerQueue usa esse modo. src/worker.js: batches de até dois slots de plataformas independentes, mantendo padrão sequencial quando não especificado. src/server.js: supervisor manual/background usa limite de hardware existente e memória livre (>=2500 MiB para dois slots). Não foi implementado fencing/leases persistentes com expiração nem DAG completo; recuperação de jobs interrompidos existente continua conservadora.
- tests/phase1-cooperative-memory.test.js: testes que falharam antes da implementação; cooperação e divergência com observadores sintéticos, Chromium físico com dois observadores reais, readback, SQLite reaberto, troca de ID, reuso com preço diferente, ambiguidade, quarentena, requalificação e ausência de valores persistidos. Primeira versão do teste exigindo dois observadores falhou porque hint em inglês não correspondia ao rótulo português; fixture de cooperação usa Price para exercitar ambos, requalificação usa Preço. Não alegar cobertura de SDK externo.
- tests/phase1-parallel-worker.test.js: falharam antes; agora execução simultânea de duas plataformas, sem dois jobs da mesma plataforma; duas conexões SQLite concorrentes, exclusão via transação. Fila/canal/comercial continuam usando o núcleo existente.

## Evidências
Primeiro gate integral: 310/310 JS, 90 arquivos, 0 falhas/cancelados/ignorados/todo, 163456.2889 ms, exit 0. Log %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/cooperative-20261125-full-gate.log. Após refinamento versionado, 4/4 testes focados passaram (contagem sobreposta); gate integral final também aprovado: 310/310, 90 arquivos, 0 falhas/ignorados/cancelados/TODO, 216846.0455 ms, exit 0; log %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/cooperative-revisions-final-20261125.log. Python 3/3, frontend Vite compilado, sidecar portátil compilado em qa-local/sidecar-cooperative-revisions-20261125; Agent Browser 0.44.0 incluído; smoke físico em dados vazios: preparation pronto, localReady true, browser pronto, security pronto, commercialReady false, zero perfis temporários. Processo próprio encerrado. Não é instalador NSIS.

Skyvern 1.0.58: tentativa anterior falhou por limite de caminho Windows em arquivo Alembic longo. Novo venv %USERPROFILE%/dsq-sv-1125 instalado com sucesso (skyvern[local]==1.0.58), pip check sem conflitos; primeira auditoria: 7 problemas (litellm 1.97.0: 1; pip 25.0.1: 6). Teste de atualização compatível pip 26.3 e litellm 1.100.4 em andamento; não promover runtime ou criar prova antes de auditoria/smoke. Nenhuma alteração de registro, configuração global ou credencial.
Fontes: https://playwright.dev/docs/actionability ; https://playwright.dev/docs/browser-contexts ; https://www.sqlite.org/transactional.html ; https://github.com/Skyvern-AI/skyvern/blob/main/docs/developers/features/code-caching.mdx ; https://pypi.org/project/skyvern/1.0.58/ ; https://docs.python.org/3/using/windows.html

## Roadmap — estado da rodada
| Fase | Situação |
|---|---|
| P0 | leitura normativa e inspeção de checkout, engine, replay, worker, store e adapters; não auditoria exaustiva de todo código |
| P1 | parcial funcional: cooperação real de observadores nativos; registry universal e malha dos SDKs ainda incompletos |
| P2 | parcial funcional: concorrência por plataforma e claim transacional; DAG/fencing/leases persistentes ainda pendentes |
| P3 | parcial funcional: aprendizado de campos, revisão, quarentena e requalificação; IR de workflow e rollback integral pendentes |
| P4 | SDKs conforme baseline; Skyvern instalado isoladamente, auditoria não aprovada inicialmente; demais pendências mantidas |
| P5 | baseline browser-first simples e conversa fixture; multi-etapas e conta real não homologadas |
| P6 | baseline negociação/fatos; IA real e fallback cloud pendentes |
| P7 | sidecar/diagnóstico local, sem novo NSIS nem Windows limpo de destino |
| P8 | não homologado comercialmente |

Não houve login, anúncio, conversa ou venda real, alteração de permissões, push ou merge. Preservadas mudanças anteriores. Não chamar este incremento de arquitetura completa.
