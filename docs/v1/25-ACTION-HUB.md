# Action Hub — MCP local inicial

O executável `src/runtime/mcp-server.mjs` implementa MCP stdio, com SQLite read-only, schema de argumentos vazio e escopo fixado no lançamento pelo host (`DESAPEGA_HOME`, `DESAPEGA_ACTION_ROLE`, `DESAPEGA_ACTION_JOB_ID`). O processo nunca recebe cookie, chave de marketplace ou caminho de perfil. Não aceita consultas SQL, shell, IDs alternativos nem mutações. Tools reais desta etapa: `task.status`, `listing.status`, `session.health` (estado local, não comprovação externa). O sidecar inclui o executável. Testes: `tests/phase1-v1-action-hub.test.js`.

O host deverá iniciar um MCP escopado por job; não reutilizar um processo com escopo fixo globalmente para todos os agentes. Não foi integrado ao runtime OpenClaw ainda. `publish`, `msg.send`, `close` e outros efeitos permanecem no worker existente, sem novo caminho de efeitos. As ferramentas mutativas só serão publicadas quando a ligação com lease, autorização, identidade, recibo e reconciliação estiver comprovada.

## Evolução integrada (02/12/2026)

O núcleo nativo agora abre contexto MCP por tentativa, valida o lease antes de cada leitura e cria contexto de reconciliação próprio para o supervisor. O processo stdio independente permanece somente leitura com escopo estático definido pelo host. Nenhum LLM remoto recebe autorização mutativa. Veja [evidências e limites](40-INTEGRACAO-LEASE-E-FALLBACK.md).
