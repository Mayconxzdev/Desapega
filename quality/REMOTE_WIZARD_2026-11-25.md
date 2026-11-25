# Rodada browser-first — 25/11/2026

Ambiente: SERVIDOR Windows, branch hybrid-3-resilience, HEAD-base 4b4254407c28a1b2fd72b93f746f6021176c4f4c, mudanças locais preservadas. Node QA 22.23.5, Chromium Playwright real com páginas interceptadas, banco temporário. Nenhum anúncio, mensagem ou venda em conta real.

## Implementação verificada em testes focados
- Validação dos dados da publicação antes de qualquer transição; descoberta de categoria, condição e marca em até três etapas preparatórias nativas, categoria primeiro. Um único select obrigatório e opção explícita inequívoca, controles de avanço não-submit, sem dados adivinhados. Mesmo origin/path; query e alteração condicional de DOM suportadas. Reobservação/readback e interrupção de ciclos ou desafios; formulário completo e commit verificado pelo caminho existente.
- Categoria explícita persistida no NLP, intake, metadados SQLite, preparação e backup.
- IR v2 para campos adicionais e wizard, armazenamento separado por escopo, rótulos permitidos e parâmetros (sem valores do vendedor), recompilação com observação e verificação de identidade, versionamento e rollback com drift, promoção após evidência independente.
- Worker real integrado com mensagem natural, upload, duas publicações interceptadas, inbox, resposta e dedup; variantes simples e duas etapas aprovadas (2/2). TDD reproduziu falhas antes das correções; categoria e regressão comercial/backup focada 10/10. Testes de wizard, memória, rollback e fluxo de três etapas passaram. Uma execução focada omitiu o teste físico de shadow DOM porque a variável de Chromium não estava definida; gate integral usa configuração QA explícita.

## Limites
Não é compilador universal de qualquer interface. Não atravessa paths arbitrários nem clica em botão submit intermediário; componentes customizados, iframes, seletores sem opção inequívoca e múltiplos campos preparatórios não homologados. A observação atual segue determinística; SDKs opcionais não foram promovidos. C01–C06 continuam pendentes de contas legítimas e produto verdadeiro, conforme roadmap. D01–D03 pendentes de destino/IA/distribuição. Sem push, merge, reset, publicação ou novo release.

## Evidências
Logs no diretório %LOCALAPPDATA%/Desapega-QA-20261124/qa-local. Build frontend/sidecar: remote-wizard-build-20261125.log (exit 0); smoke do artefato: remote-wizard-smoke-20261125.log (exit 0, localReady=true, commercialReady=false, remainingDiagnosticProfiles=0). Gate integral em andamento no início deste registro.

## Regressão e backup
- Gate wizard 331/331 JS (100 arquivos; zero falhas, cancelamentos, skips ou TODO; 289579.7405 ms, exit 0). Log remote-wizard-final-20261125.log.
- Falha reproduzida: foto corrompida era detectada após substituir o banco. Backup agora valida UUID/extensão, tamanho, base64 canônico, SHA-256 e cabeçalho de imagem antes de iniciar restauração; snapshot transacional, arquivos novos escritos por temporário + fsync + hardlink sem sobrescrever, rollback dos arquivos recém-instalados em falha, idempotência para hashes iguais. Symlink direto e nome inválido rejeitados. Não promete atomicidade de SQLite + filesystem diante de corte de energia; órfão pode restar em crash. Nove testes novos, foco 24/24, regressão 340/340 JS (101 arquivos, 273921.2757 ms, exit 0), Python 3/3, sidecar/smoke aprovados. Logs remote-backup-media-final-20261125.log, remote-backup-media-build-20261125.log e remote-backup-media-smoke-20261125.log.
## Isolamento da IA
- Runtime gerenciado mantém 11434 como padrão e tenta exclusivamente 11435 quando padrão ocupado e alternativa livre. O provisionador, router, broker Stagehand, observadores Node/Python, inventário e transporte atestado reconhecem o endpoint selecionado. Verificação de dono do listener/cliente e porta atual; nenhuma adoção ou encerramento do runtime externo. Ambas ocupadas: bloqueia sem spawn/download.
- TDD: foco 52/52; regressão integral 343/343 JS (102 arquivos; 258900.7608 ms; exit 0; zero falhas, cancelamentos, skips, TODO). Log remote-ollama-isolation-focused-20261125.log, remote-isolation-final-20261125.log. Sidecar isolado build/smoke aprovados, localReady=true/commercialReady=false, zero perfis residuais.
- Tentativa real do runtime Ollama 0.40.8 oficial em raiz QA separada: arquivo de 1.582.537.058 bytes; resposta HTTP 206 ao range e 200 completo; ritmo insuficiente (85.032.960 bytes antes de cancelamento). Processo filho próprio encerrado e ZIP incompleto removido; porta 11434 PID 42584 permaneceu, 11435 livre. Nenhuma instalação/modelo/inferência/benchmark concluído. Log remote-ollama-real-20261125.log. Referência https://github.com/ollama/ollama/releases/tag/v0.40.8.
## Ciclo comercial e verificação de disponibilidade
- Ampliação dos dois E2E de Chromium interceptado: foto+texto→worker→publicação e inbox/resposta→pedido de edição de preço→edição confirmada nas duas plataformas→confirmação explícita da venda pelo vendedor→vendido na origem e pausado na outra→mensagem tardia não gera nova resposta. Contadores de publicação/edição/encerramento/resposta exatamente uma vez por plataforma. Jobs de inbox são inseridos no teste, não polling externo real.
- Primeiro teste identificou proteção intencional do self-chat (comando sensível sem invocação ignorado); preservada. Fixtures de formulário POST não usam redirecionamento externo. Falha do encerramento com reload de POST reproduzida; correção em availability-runtime.js usa GET explícito da área de vendas e inspectVerifiedAvailability para readback seguro, preservando detecção de desafio. Foco 3/3, 19680.3738 ms, exit 0 (remote-lifecycle-focused-20261125.log).
- Sidecar final compilado com Node QA 22.23.5 e Agent Browser 0.44.0; smoke exit 0, localReady=true, commercialReady=false, zero perfis residuais. Logs remote-lifecycle-build-20261125.log e remote-lifecycle-smoke-20261125.log. Python 3/3, diff check exit 0 (avisos LF/CRLF); remote-lifecycle-python-20261125.log.
- Gate integral inicial abortado por variável FlaUI incorreta, reiniciado com DESAPEGA_FLAUI_TEST_ROOT. Rust GNU default 1.99.0 falhou antes dos testes, Tauri 2.12.7 build-script STATUS_ACCESS_VIOLATION, exit 101. Reteste MSVC em andamento. Nenhuma alteração de toolchain global.

## Validações adicionais
- GNU default falhou (ver log remote-lifecycle-rust-20261125.log); reteste usando vcvars64 + cargo +stable-x86_64-pc-windows-msvc test --manifest-path src-tauri/Cargo.toml --locked --offline --lib e CARGO_TARGET_DIR de QA: 3/3, exit 0, compilação 33.01 s; remote-lifecycle-rust-msvc-20261125.log. Referência: https://v2.tauri.app/start/prerequisites/. Nenhuma alteração global.
- npm audit --omit=dev: núcleo e frontend 0 vulnerabilidades em 25/11/2026, exit 0 ambos. Logs remote-lifecycle-audit-core-20261125.json / remote-lifecycle-audit-frontend-20261125.json. Não inclui dev/SDKs opcionais.
- Gate pós-ciclo 343/343 JS (102 arquivos; 257173.2325 ms; zero falhas/skip/cancelamento/TODO; exit 0), remote-lifecycle-final-20261125.log.
- TDD adicional: mudança da ordem dos cartões durante beforeCommit resultou em efeito no anúncio errado na fixture OLX (red comprovado, remote-card-identity-red-20261125.log); substituição do índice por locator escopado ao href exato, CSS.escape, unicidade e nova observação do contexto, desafio, identidade e botão após persistir intenção. Reordenar mantém alvo; remover bloqueia. Foco 4/4 (inclui ambos E2E), 51106.4668 ms, exit 0; remote-card-identity-focused-20261125.log. Não afirma atomicidade de DOM ou impossibilidade universal de corrida.
- Sidecar com correção de identidade: sidecar-remote-card-identity-20261125, build exit 0; smoke localReady=true, commercialReady=false, zero perfis residuais e encerramento próprio, exit 0. SHA-256 server.mjs 3D4EDF7BD411612C79595AD4691F3D5D6E5E684ACB8563505F1CF464B3EDBA17. Logs remote-card-identity-build-20261125.log e remote-card-identity-smoke-20261125.log.
- Documentação oficial e AGENTS relidos; os 15 SVGs foram lidos como XML e renderizados em 5 folhas PNG no Chromium, inspeção visual concluída. Evidência: remote-docs-1.png a remote-docs-5.png (QA, não release). Auditoria de código direcionada aos caminhos alterados e dependências, não revisão integral linha por linha de todos os arquivos.

## Mapa conservador dos gates após esta rodada
| Gate | Estado comprovado | Limite |
|---|---|---|
| A01 | Em progresso | Contrato/limites universais entre todos os executores incompletos |
| A02 | Aprovado em fixture no escopo observado | Cooperação de observadores no Chromium; SDKs restantes pendentes |
| A03 | Em progresso | Roteamento adaptativo e fallback em testes; todos os SDKs não qualificados |
| A04 | Aprovado em fixture no escopo preparação/publicação | DAG e leases persistentes; exclusão universal por recurso ainda pendente |
| A05 | Aprovado em fixture para IR v1/v2 | Simples/wizard nativo limitado, não workflow arbitrário nem todas as fontes |
| A06 | Aprovado em fixture para IR v1/v2 | Drift, invalidação e rollback comprovados neste escopo |
| A07 | Em progresso | Reuso semântico validado em duas plataformas interceptadas, não aprendizado cruzado universal |
| A08 | Em progresso | Backup mídia e memória com parâmetros, exclusão de dados sensíveis; retenção universal pendente |
| A09 | Em progresso | Falhas de executor, DOM, crash e rede testados no escopo; serviços reais pendentes |
| A10 | Aprovado em fixture no escopo testado | Persistência, crash real de processo isolado, outbox e backup melhorados; atomicidade de filesystem/SQLite e revalidação externa pendentes |
| A11 | Em progresso | Núcleo/frontend auditados; Stagehand 4.4.0 real sem IA real, Midscene/Browser Use/Skyvern bloqueados por evidência de auditoria/compatibilidade; Agent Browser 0.44.0 empacotado |
| A12 | Aprovado em fixture no escopo testado | Ledger, dedup, readback GET, reordenação e remoção de cartão; sem garantia universal de efeito externo |
| C01 | Em progresso | Entrada natural em fixture, pareamento/recepção reais pendentes |
| C02 | Em progresso | Duas publicações simples e wizard interceptadas; produto genuíno/contas reais pendentes |
| C03 | Em progresso | Inbox/resposta/dedup integrado; polling/atendimento reais pendentes |
| C04 | Em progresso | Limite e negociação testados, fatos/IA real e concorrência externa pendentes |
| C05 | Em progresso | Edição e disponibilidade integradas em fixture; efeitos reais pendentes |
| C06 | Em progresso | Confirmação do vendedor, vendido/pausado e bloqueio resposta tardia em fixture; venda real pendente |
| D01 | Em progresso | Smoke local físico; Windows limpo de destino, login/QR pendentes |
| D02 | Em progresso | Sidecar atual compilado; NSIS atualizado/instalação/upgrade/uninstall/assinatura pendentes |
| D03 | Em progresso | Runtime isolado em teste, download físico não concluído, nenhum benchmark real aprovado |
| D04 | Em progresso | JS, Python, Rust MSVC, frontend, sidecar e auditoria produção aprovados no escopo, SDKs e distribuição pendentes |

Manifesto de integridade QA (28 arquivos fonte/teste, HEAD/branch, SHA-256 do sidecar): remote-wizard-source-manifest-20261125.json. git diff --check final após correção de identidade: exit 0. Log remote-card-diff-check-20261125.log. Gate integral pós-correção de identidade em andamento.

## Fechamento comprovado às 14:11:56
Gate integral final pós-identidade: 344/344 JavaScript em 102 arquivos, fail=0, cancelled=0, skipped=0, todo=0, duration_ms=279954.5284, exit=0. Log remote-card-identity-final-20261125.log. Python 3/3, Rust MSVC 3/3, produção npm audit 0 núcleo / 0 frontend, build e smoke final aprovados. HEAD e branch preservados, alterações locais não commitadas; sem release, push, merge ou publicação real. localReady=true, commercialReady=false. As pendências dos gates acima permanecem explicitamente abertas.
