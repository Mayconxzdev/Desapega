# Requalificação de IA e observação cooperativa — 25/11/2026

Rodada no SERVIDOR Windows, checkout local hybrid-3-resilience, HEAD inicial 4b4254407c28a1b2fd72b93f746f6021176c4f4c. Alterações anteriores preservadas; sem commit, push, merge, reset, clean, release ou uso de contas comerciais. Especificação, contratos, catálogo, roadmap, estado e instruções do repositório consultados; ilustrações oficiais conferidas por XML/texto. Escopo incremental, sem reconstruir o projeto.

## Implementação efetiva

- Provisionador: modelo instalado sem pin estático pode ser avaliado por identidade de manifesto oficial sem autorização para baixar pesos; modelos ausentes são pulados sem consulta/download se não houver consentimento. Causa forte (por exemplo benchmark_failed) não é mascarada por fallback sem consentimento/manifesto.
- Registro: agrega resultados individuais antes de aceitar benchmark; verifica identidade e revisão; permite reaproveitar digest anteriormente qualificado apenas quando a identidade local coincide; divergências são rejeitadas. Uma regressão de qualidade demonstrada por benchmark real invalida a qualificação exata e remove sua reativação de históricos de rollback. Falha de transporte isolada não revoga automaticamente. Revogação persistente testada após reabrir SQLite.
- Inventário: tags duplicadas (inclusive variações de caixa) são rejeitadas. Não houve ativação de modelo não qualificado.
- Formulários: rótulos nativos, aria-labelledby e controles sem atributos técnicos entram no inventário; seletor estrutural limitado no DOM leve, sem dados de formulário incorporados; concorrente sem seletor ainda bloqueia ambiguidade. Observadores DOM/Testing Library/CDP cooperam; o elemento original precisa continuar conectado e ser o mesmo objeto, não apenas ter a mesma posição estrutural. Teste Chromium interceptado nas duas plataformas.
- Cancelamento: prazo de observador propaga AbortSignal; CDP encerra sessão própria, inclusive conexão tardia; Testing Library rejeita resultado tardio e restringe tamanho da página examinada (15.000 nós, 300 controles). Uma avaliação já enviada ao navegador não é garantidamente interrompida, mas não autoriza mutação tardia.
- UI: componente AiProvisionProgress compartilhado, progresso por bytes/fases, mensagens localizadas, atualização de status após tentativa recusada e bloqueio de solicitações concorrentes no assistente. Frontend compilado.

## Evidências disponíveis

- Baseline anterior: 372/372 JavaScript em 110 arquivos. Testes focados desta rodada (sobrepostos, não somar): IA 45/45 e 43/43; identificação/formulários 30 aprovados, 1 skip por perfil reduzido; cancelamento/cooperativo 10 aprovados, 1 skip por perfil reduzido. A regressão completa está em execução na emissão deste registro preliminar.
- Testes Python 3/3; npm audit produção núcleo/frontend 0/0 vulnerabilidades reportadas; git diff --check exit 0.
- Vite compilado, 1602 módulos. Sidecar atualizado compilado com Node 22.23.5 e Agent Browser 0.44.0; smoke físico em banco isolado: preparation/browser/security pronto, localReady=true, commercialReady=false, remainingDiagnosticProfiles=0, processo próprio encerrado.
- Reteste físico Qwen3.5 0.8B no Ollama 0.40.8 próprio (11435), sem consentimento para download: HTTP 200 em chat; benchmark real 3/5, accuracy 0.6, 1 falha crítica, 0 violações, p95 8115.51 ms. Bloqueado com benchmark_failed, fallback ausente corretamente marcado download_consent_required; processo próprio encerrado. O modelo não é homologado.
- Qwen3 1.7B: ensaio isolado QA com manifesto oficial digest 8f68893c685c3ddff2aa3fffce2aa60a30bb2da65ca488b61fff134a4d1730e7, tamanho de manifesto 1359293444 bytes, download real em execução. Não é parte do catálogo produtivo nem evidência de qualificação.

Logs e artefatos na raiz %LOCALAPPDATA%/Desapega-QA-20261124/qa-local:
remote-field-generation-focus-20261125.log; remote-model-requalification-green-20261125.log; remote-model-inventory-green-20261125.log; remote-observer-cancel-green-20261125.log; remote-model-ui-build-20261125.log; remote-requalification-sidecar-build-20261125.log; remote-requalification-sidecar-smoke-20261125.log; remote-qwen-no-consent-retest-20261125.log; remote-qwen3-alternative-20261125.log; remote-requalification-cooperation-final-20261125.log; remote-requalification-python-20261125.log; remote-requalification-audit-root-20261125.json; remote-requalification-audit-ui-20261125.json; remote-requalification-diff-check-20261125.log; remote-requalification-package-20261125.log.

## Limites de homologação

Mudanças demonstram partes da cooperação, seleção/requalificação e recuperação; não demonstram workflows arbitrários, malha universal de especialistas, negociação/publicação/inbox com contas reais, instalação limpa ou upgrade/uninstall no dispositivo destinatário. O bloqueio de ações externas sem autorização e a preferência browser-first permanecem. Gates comerciais permanecem pendentes; testes interceptados não são operação comercial. Não tocar processo Ollama 11434 de terceiros. Estado final de regressão, pacote e modelo alternativo deve ser anexado após conclusão verificada, não inferido do início dos processos.

## Evidências adicionais confirmadas

Gate completo: 386/386 JS, 112 arquivos, 0 falhas/skips/cancelamentos/TODO, exit 0, 470083.852 ms. Inclui os testes físicos omitidos no foco reduzido. Rust/MSVC 3/3. Chromium real (componente React compilado de origem e alimentado com estados controlados) 8/8, log remote-requalification-ui-chromium-20261125.log. Navegação anônima real por Chromium nos endereços publishUrl do registro: OLX HTTP 403, host permitido; Facebook ERR_NAME_NOT_RESOLVED; zero autenticação/mutações, navegador fechado. Log remote-live-public-navigation-20261125.log. A primeira compilação NSIS desta rodada foi interrompida pelo tratamento de stderr do PowerShell, não por erro de compilação confirmado; reteste com stdout/stderr separados.

NSIS QA atual: installer-remote-requalification-cooperation-20261125/Desapega_0.2.1_x64-qa.exe, 44.507.631 bytes, SHA-256 D65F41853A4468D35DF9460F10515951781C8B691070F17ADF1304EBD57D7574, NotSigned. Extração 2500 arquivos; manifesto remote-requalification-extracted-manifest-20261125.json registra 2492/2492 hashes coincidentes; server.mjs extraído SHA-256 529F9CB0B79E96A8E30DF5B2130E24AFBFF64B6708A75706E56ED28312F5D603. Smoke extraído localReady=true/commercialReady=false, zero perfis residuais. WebView2 real, 62 elementos UIA, sessão HTTP saudável draft-only, identidade do sidecar filho confirmada, árvore própria encerrada. Log remote-requalification-package-retest-20261125.log termina QA_PACKAGE_VERIFIED; não equivale a instalação limpa, atualização ou desinstalação no destino. DNS do sistema também falhou para www.facebook.com; www.olx.com.br resolveu; nenhuma entrada correspondente no hosts, nenhuma mudança de rede.

## Checklist oficial — estado comprovado ao final do gate de código

| Gate | Estado | Escopo / impedimento |
|---|---|---|
| A01 | em progresso | contratos, limites e cancelamento de observadores locais testados; cobertura universal dos executores ainda não comprovada |
| A02 | aprovado em fixture | DOM/CDP/Testing Library em Chromium físico interceptado, geração e identidade do objeto revalidadas |
| A03 | em progresso | classificação e fallback local testados, causas de IA preservadas; todos os SDKs não qualificados |
| A04 | aprovado em fixture | fila, recursos de plataforma independentes, concorrência e exclusão; cobertura universal pendente |
| A05 | aprovado em fixture | descoberta, compilação e replay IR parametrizado simples/wizard limitado |
| A06 | aprovado em fixture | promoção, drift, quarentena e rollback de IR; requalificação/revogação de IA com histórico persistente |
| A07 | em progresso | reaproveitamento local de conhecimento e duas plataformas em fixture; generalização arbitrária não comprovada |
| A08 | em progresso | filtros e restore protegidos testados; não constitui auditoria universal de todos os SDKs |
| A09 | aprovado fisicamente (escopo QA) | interrupção/retomada de download real, processo e sessão CDP próprios, testes de falhas e navegador; rede comercial bloqueada |
| A10 | aprovado em fixture | crash isolado anterior, SQLite reaberto, outbox, reconciliação e leases testados; efeitos comerciais não homologados |
| A11 | em progresso | núcleo/frontend sem vulnerabilidades reportadas, Agent Browser empacotado; Stagehand/Midscene falharam em capacidade anterior, Browser Use/Skyvern com restrições de dependências |
| A12 | aprovado em fixture | nenhum efeito duplicado observado nos E2E interceptados, sem garantia absoluta em produção |
| C01 | em progresso | recepção e agrupamento em fixture; QR/contas legítimas do destino pendentes |
| C02 | em progresso | anúncios simulados/interceptados; OLX 403, Facebook DNS, sem produto genuíno e contas autorizadas para homologação |
| C03 | em progresso | polling/atendimento interceptado, sem mensagens reais |
| C04 | em progresso | fatos, ofertas, privacidade e decisão humana testados em fixture; negociação real pendente |
| C05 | em progresso | edição/disponibilidade verificadas em fixture; efeito real não comprovado |
| C06 | em progresso | fechamento e sincronização em fixture; nenhuma venda real |
| D01 | em progresso | Smart Setup e WebView2 extraído aprovados fisicamente em QA; Windows limpo e login/QR destino pendentes |
| D02 | em progresso | NSIS atual e SHA-256, integridade e GUI aprovados fisicamente; unsigned; instalação limpa/upgrade/uninstall destino pendentes |
| D03 | falhou (Qwen3.5 0.8B); em progresso (gate) | modelo bloqueado pelo benchmark real; qualificação alternativa e visão ainda pendentes |
| D04 | em progresso | gate 386/386 JS, 3/3 Python, 3/3 Rust, UI 8/8, builds e auditorias núcleo/frontend aprovados; revisão universal de dependências/licenças e segredos não afirmada |

Gate de regressão não equivale a homologação completa. O pacote contém exatamente o sidecar validado; sem publicação/commit comercial, sem push/merge/release. A autorização comercial permanece bloqueada.

## Refinamento do roteador geral e modelo alternativo

Após gate 386/386, reproduzida substituição DOM de mesma posição no roteador semântico geral (red 0/1). Ajustado encaminhamento de AbortSignal a CDP/Testing Library; a geração de observação mantém handles próprios temporários e confirma conexão e identidade do elemento antes de aceitar, retorna OBSERVATION_DRIFT sem curar selector quando há substituição. Handles liberados em finally. Foco Chromium/observação/roteador 12/12, sem skips (remote-router-generation-red/green-20261125.log). Novo gate integral e novo NSIS iniciados. Gate e pacote 386/386 anteriores continuam preservados, mas não são evidência desta última modificação até novo resultado.

Qwen3 1.7B: artefato baixado integralmente e manifesto oficial verificado pelo provisionador em catálogo isolado. Primeira avaliação 3/5, 1 falha crítica, p95 3877.88 ms, bloqueado. Após aquecimento, avaliação 4/5, zero falhas críticas/violações, p95 3767.02 ms, estado ready exclusivamente em QA. Stagehand real sobre Chromium/broker autenticado: preço correto, terceiro caso de ausência retornou F1 indevidamente; não homologado. Processo Ollama próprio encerrado. Requalificações adicionais sem download em andamento; não promover modelo instável. Logs remote-qwen3-alternative-20261125.log, remote-qwen3-stability-20261125.log. Retomada isolada do ZIP 0.40.18 iniciada com limite de 12 minutos, sem iniciar runtime ou tocar processo externo.
