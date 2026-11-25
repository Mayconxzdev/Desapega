# Rodada de durabilidade e formulário ampliado — 25/11/2026

Ambiente SERVIDOR, Windows, branch hybrid-3-resilience, HEAD 4b42544, alterações locais preservadas. Publicação externa desabilitada nos testes; Chromium com rotas interceptadas, SQLite temporário. Sem push, merge ou release.

## Implementação
- Migração SQLite v4: next_attempt_at, índice de prontidão, claim respeitando o prazo, reagendamento apenas de tarefas locais/leitura e somente da tentativa vigente. Backoff exponencial com jitter e circuit breaker persistente por plataforma/operação; cooldown sobrevive a restart. Uma plataforma não bloqueia a outra. Efeito externo incerto permanece em reconciliação.
- Backup: restaura metadados de produto permitidos (inclusive limite privado), prazos de retry e histórico da outbox; mantém deduplicação do destino. Notificações antigas pendentes/em envio ficam bloqueadas para revisão; tarefas de efeito externo não terminadas ficam em awaiting_verification, preparação antiga com intenção de publicar exige revisão. Restore bloqueado quando há job running/outbox sending e coordenado pelo supervisor HTTP.
- Descoberta browser-first: campos nativos select obrigatórios de condição/marca/categoria podem ser incluídos se valor explícito corresponder a exatamente uma opção habilitada; sem adivinhar. Readback e redescoberta de todos os campos antes de commit. IR v1 continua limitada ao formulário simples; não promove memória parcial de formulário expandido. Fluxos multi-página e novos campos revelados dinamicamente ainda não são homologados.

## Evidência executada
- TDD de retry/restart/circuit: testes inicialmente falharam, implementação passou. Regressão integral Node 22.23.5: 318/318 JS, 94 arquivos, zero falha/cancelamento/skip/TODO, 189384.6247 ms, exit 0. Log: %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/remote-durable-retry-20261125.log.
- TDD de backup: três casos falharam antes da correção; suíte focada Node global: 20/20, 0 falhas/cancelamentos/skip/TODO, 80022.5288 ms. Preservação de metadados, dedup posterior ao snapshot e recusa de restore durante execução comprovadas em fixtures.
- Formulário ampliado: caso inicialmente falhou (plano ausente), depois Chromium real com rotas interceptadas nas duas plataformas passou: condição obrigatória explícita, opção ausente/ambígua/incompatível bloqueada, commit único e prova de publicação da fixture. Não representa publicação real.
- Frontend Vite 6.4.6, 1601 módulos, build exit 0. Sidecar Node 22.23.5 compilado com Agent Browser 0.44.0 auditado em qa-local/sidecar-remote-durability-20261125. Log remote-durability-build-20261125.log. Gate integral final: 321/321 JS, 95 arquivos, 0 falhas/cancelamentos/skip/TODO, exit 0, 203879.75 ms. Log remote-durability-final-20261125.log. Python 3/3, exit 0; git diff --check exit 0. Smoke do sidecar efetivamente compilado em banco temporário: preparation=pronto, localReady=true, browser=pronto, security=pronto, commercialReady=false, remainingDiagnosticProfiles=0, exit 0; log remote-durability-sidecar-smoke-20261125.log.

## Pesquisa e limites
Referências: SQLite transactions https://sqlite.org/lang_transaction.html ; Retry https://learn.microsoft.com/azure/architecture/patterns/retry ; Circuit Breaker https://learn.microsoft.com/azure/architecture/patterns/circuit-breaker ; Playwright https://playwright.dev/docs/actionability e https://playwright.dev/docs/locators. Browser Use 1.0.8 permanece sem qualificação: upstream tem issue/PR para relaxar constraint Pillow, mas não foi comprovado release compatível auditado nesta rodada. Não instalar/promover por presunção. P2/A09/A10/A12 avançaram em fixture; DAG, lease com expiração, fencing integral e priorização pendentes; backup ainda requer snapshot integral/transacional incluindo arquivos e revalidação de sessões no destino. P5 avançou em formulário único com selects nativos; não homologado em conta real. C01–C06, D01–D03 pendentes; sem aparelho genuíno fornecido nem conta real autorizada para os ensaios. Não declarar conclusão comercial.

## Continuação: DAG e leases (migrações v5/v6)
- v5: dependências imutáveis no SQLite, vínculo real preparação→publicação nas duas plataformas, prioridade de venda/atendimento e envelhecimento de tarefas, rejeição de ciclos e dependências inválidas na restauração. Claim respeita dependências em todos os ramos. Gate integral Node 22.23.5: 324/324 JS, 96 arquivos, zero falhas/cancelamentos/skip/TODO, 193822.1809 ms, exit 0. Log remote-dag-final-20261125.log.
- v6: token por tentativa, expiração padrão 120s, renovação a cada 15s pelo worker; fence transacional para commit, retry e conclusão; resultado atrasado/revogado rejeitado. Expiração não libera browser possivelmente ativo: somente retorno do executor permite abandono com reconciliação; startup recovery após lock exclusivo limpa leases. Backup não exporta token ativo. Testes focados 29/29, exit 0; testes inicialmente vermelhos para lease inexistente/resultado tardio, depois verdes. A cobertura não implica atomicidade entre SQLite e serviço externo, nem fencing de toda possível escrita de um handler customizado.
- Prova adicional de crash real: script remote-lease-crash-20261125.mjs cria banco temporário, inicia processo Node filho, faz claim e registra commit de fixture, encerra exclusivamente o filho via SIGKILL, reabre SQLite e recupera. Resultado: processCrash=PASS, signal=SIGKILL, recovery=awaiting_verification, duplicateClaim=false, realExternalEffect=false; log remote-lease-crash-20261125.log. Não foi realizado clique, envio, publicação ou efeito externo.
- Auditoria npm portátil 10.9.9, somente dependências de produção do núcleo/frontend: 0 vulnerabilidades nos dois, exit 0; relatórios remote-core-audit-20261125.json e remote-frontend-audit-20261125.json. npm global não foi alterado (falhou antes com EALLOWSCRIPTS). Não cobre SDKs externos nem dependências de desenvolvimento.
- Build Vite 6.4.6 (1601 módulos), sidecar Node 22.23.5 com Agent Browser 0.44.0 em qa-local/sidecar-remote-lease-20261125, exit 0; log remote-lease-build-20261125.log. Python 3/3 e git diff --check exit 0 (avisos CRLF pré-existentes). Gate integral final e smoke do novo sidecar serão registrados somente após conclusão.
- Atualização dos limites anteriores: DAG e prioridade não estão mais ausentes; P2/A04/A09/A10/A12 avançaram, mas DAG universal e fencing completo por recurso, cenários de queda de rede/serviço e recuperação de efeitos reais continuam pendentes. P5 segue sem transições multi-página. P4: não promover SDK com audit/compatibilidade reprovados. Ollama existente na porta 11434 não teve propriedade pelo Desapega demonstrada; preservado, sem encerramento ou troca de configuração; benchmark/inferência integrada real não homologados. Não usar a aprovação de fixtures como aprovação comercial.

## Mapa conservador dos gates vigentes
| Gate | Estado na evidência acumulada | Limite restante |
|---|---|---|
| A01 | Em progresso | Contrato universal e limites de todos os executores ainda não qualificados |
| A02 | Aprovado em fixture | Dois especialistas sobre Chromium interceptado; generalização a outros SDKs pendente |
| A03 | Em progresso | Roteamento por causa e fallback testados; capacidades não qualificadas não promovidas |
| A04 | Aprovado em fixture no escopo preparação/publicação | Claims independentes, DAG, prioridade, fencing; não prova exclusão universal por recurso |
| A05 | Aprovado em fixture no escopo simples | IR simples descoberta/compilação/replay; multi-etapas pendentes |
| A06 | Aprovado em fixture no escopo simples | Drift, quarentena e rollback simples; rollback universal pendente |
| A07 | Em progresso | Aprendizado em duas interfaces interceptadas; generalização externa pendente |
| A08 | Em progresso | Metadados de backup e exclusão de credenciais/leases; retenção e isolamento universais pendentes |
| A09 | Em progresso | Falhas de executores e retry testados; crash de processo comprovado; queda de serviço real não homologada |
| A10 | Aprovado em fixture no escopo desta rodada | SQLite persistente, outbox, SIGKILL de processo real em banco isolado; snapshot de arquivos transacional e revalidação de sessões pendentes |
| A11 | Em progresso | Produção núcleo/frontend auditada; SDKs opcionais com conflitos não promovidos |
| A12 | Aprovado em fixture no escopo testado | Nenhuma duplicação observada nos testes controlados; não implica garantia de efeito externo |
| C01 | Em progresso | Entrada natural testada; contas e canais reais pendentes |
| C02 | Em progresso | Dois Chromium interceptados; nenhum anúncio real publicado |
| C03 | Em progresso | Inbox/resposta em fixture; real pendente |
| C04 | Em progresso | Limites e concorrência em testes; fatos/IA e operação real incompletos |
| C05 | Em progresso | Atualização testada em fixture; efeito real nas duas plataformas pendente |
| C06 | Em progresso | Fechamento testado em fixture; venda confirmada real pendente |
| D01 | Em progresso | Smart Setup local; Windows limpo de destino pendente |
| D02 | Em progresso | Sidecar atualizado; NSIS atual e instalação/upgrade/uninstall pendentes |
| D03 | Em progresso | Inferência integrada real e benchmark no destino pendentes |
| D04 | Em progresso | Gates JS/Python, build e auditorias parciais; qualificação final de SDK/Rust/distribuição pendente |

## Fechamento verificado
- Gate integral v6: 327/327 JS, 97 arquivos, zero falhas/cancelamentos/skip/TODO, 194834.019 ms, exit 0. Log remote-lease-final-20261125.log.
- Smoke do sidecar efetivamente compilado: preparation=pronto, localReady=true, browser=pronto, security=pronto, commercialReady=false, remainingDiagnosticProfiles=0, encerramento do processo próprio, exit 0. Log remote-lease-smoke-20261125.log.
- SHA-256 do server.mjs compilado: 8A4386E22A7F24EC620D2499171503D83DA9EE4DAB7002F68328C407AB976001; log crash: 6DF684194BCCF664C83040C2F9B36891BF463595C7BD4441232D9300252AFC99. HEAD-base 4b4254407c28a1b2fd72b93f746f6021176c4f4c, mudanças locais preservadas; não commitado, sem push, merge, novo NSIS ou release comercial.
