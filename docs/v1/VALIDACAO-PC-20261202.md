# Validação física da evolução v1 — 02/12/2026

Ambiente: Windows SERVIDOR, worktree Git isolado `desapega-v1-qa`. Base remota `86d92b629bcce026fc9c1384e912afaffaed18fc`. A cópia original permanece na main local, com seus commits e alterações preservados.

## Evidências executadas

- Regressão direcionada v1/Companion/scheduler: 43/43.
- Regressão Windows completa inicial: 474/475, nenhum skip; única falha exigia DESAPEGA_FLAUI_TEST_ROOT, ainda ausente durante a execução inicial.
- Helper FlaUI compilado em diretório temporário e validado; reteste do diálogo real Win32 e FlaUI: 2/2, executores efetivos win32-exact-controls e flaui-win32-exact-controls.
- Frontend e sidecar compilados; smoke do sidecar com Chromium real: 11 verificações aprovadas, boot proof, HTTP local, rejeição de origem indevida, interface renderizada. Dados sintéticos e perfil temporário. Evidência local: %TEMP%/desapega-packaged-qa-OvWO3Y/report.json.
- Correções de CI: prazo e TAP streaming; sandbox do Chromium e Xvfb no runner Linux, cleanup em falha de lançamento e fechamento CDP gracioso antes de apagar perfil.
- Supervisor experimental: `src/runtime/openclaw-supervisor.js`, teste com processo local sintético `scripts/test-openclaw-supervisor.mjs` (2/2), smoke com gateway OpenClaw 2026.11.13 real `scripts/smoke-managed-openclaw.mjs` (dois ciclos de classificação sintética, queda injetada no processo próprio, reinício com PID novo, encerramento limpo). Nenhuma conta, chave ou mensagem real usada.

## Gate de segurança OpenClaw — bloqueado

- `2026.11.13` instalada isoladamente com scripts de instalação desabilitados, audit de produção: 17 vulnerabilidades (12 moderadas, 5 altas).
- `2026.12.1` (latest consultado no registro npm): lockfile isolado, mesmo total 17 (12 moderadas, 5 altas).
- Experimento de overrides de npm 12.2.3, ws 8.23.1, tar 8.0.5 e minimatch 11.0.10: 14 vulnerabilidades (12 moderadas, 2 altas); dependências internas empacotadas pelo npm continuam afetadas.
- Não usar npm audit fix --force para trocar a versão por uma antiga incompatível. Não empacotar nem ativar o supervisor no fluxo comercial. A qualificação do runtime e a integração de todos os agentes ainda não foram concluídas.
- Este supervisor é laboratório, não sandbox de segurança do sistema operacional. O processo recebe dados sintéticos no smoke; não deve receber dados comerciais enquanto a auditoria não for aprovada.

## Gate comercial — não realizado

Consulta SQLite somente leitura ao banco da instalação existente: 0 contas, 0 produtos, 0 anúncios, 0 jobs. Não houve login, publicação ou mensagem a compradores reais. Nenhuma mudança no banco da instalação nem nas políticas de autorização. Regressão automatizada e smoke não substituem prova comercial nas duas plataformas.

## Fechamento desta rodada

- Regressão física Windows repetida com FlaUI: 475/475, 135 arquivos, zero falhas, cancelamentos ou skips em `86d92b6`.
- CI Linux em `86d92b6`: etapa 1 310/310; etapa 2 revelou ausência de dataDir na criptografia de sessão. Corrigido em `7ce34f3` e validado no PC com AES forçado: 4/4 cenários (publicação, negociação, preço, confirmação e encerramento em páginas interceptadas).
- Sidecar de `7ce34f3`: 12/12 verificações físicas, incluindo HTTP sem sessão recusado e frontend renderizado. Evidência %TEMP%/desapega-latest-sidecar-0liqHU/report.json.
- Corrigido falso positivo em teste de memória compartilhada (substring numérica em timestamp/hash), preservando verificação de esquema e ausência de campos de valores. `77e2634` passou 2/2 testes de memória locais. Os testes E2E passaram a forçar AES também no Windows.
- Instalador de `86d92b6` compilado fisicamente com MSVC (36,16 MiB); Rust GNU padrão gerava STATUS_ACCESS_VIOLATION. Rebuild do HEAD iniciado com toolchain MSVC somente no processo.
- PR #14 permanece aberto até gate final. CI do HEAD: https://github.com/Mayconxzdev/Desapega/actions/runs/46887592019. O supervisor de laboratório continua local, não integrado ao produto.
