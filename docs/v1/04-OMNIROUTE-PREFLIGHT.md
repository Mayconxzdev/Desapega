# OmniRoute — qualificação de custo zero

Versão analisada: [3.8.54](https://github.com/cheaper-inference/OmniRoute/tree/v3.8.54).
O Desapega continua usando seu provedor gratuito direto; OmniRoute ainda não é um fallback de produção.

O módulo `src/ai/omniroute-preflight.js` é somente leitura, no loopback, sem envio de mensagens, sem alteração de configurações e sem geração de tokens de IA. Requer credenciais fornecidas pelo administrador da própria instância, separadas por finalidade.

Verifica `GET /api/settings`: freeAccessPolicy=strict, hidePaidModels=true e excludeTosAvoid=true. Em seguida consulta `GET /v1/auto-combo/fast/candidates`, contando somente contas reportadas como alcançáveis, sem exclusão econômica ou manual e sem bloqueios.

O resultado é diagnóstico, não autorização de despacho. O endpoint de candidatos é informativo e pode ficar desatualizado ou ser inconsistente com o momento de roteamento. Mesmo quando o diagnóstico passa, dispatchEnabled=false. Não há fallback automático para serviço pago, criação de contas nem uso de credenciais compartilhadas de terceiros.

Referências: [STRICT_ZERO_COST](https://github.com/cheaper-inference/OmniRoute/blob/v3.8.54/docs/routing/STRICT_ZERO_COST.md), [candidate API](https://github.com/cheaper-inference/OmniRoute/blob/v3.8.54/open-sse/handlers/autoComboCandidates.ts).

Testes de contrato: `node --test tests/v1-omniroute-preflight.test.js` (respostas sintéticas, não uma instância homologada).

## Empacotamento no Windows

O W5 seleciona a revisão [73474694 do OmniRoute](https://github.com/cheaper-inference/OmniRoute/commit/73474694a020ee7e1d922da5b0a0ac292960b75d) para o standalone opcional. O pacote publicado 3.8.54 e esse checkout pré-release têm árvores de dependências diferentes. Use Node 24 tanto para compilar a revisão quanto para executar `scripts/build-sidecar.mjs`.

No checkout do OmniRoute, instale o lockfile com `npm ci --ignore-scripts`, prepare somente a dependência nativa `better-sqlite3` e confira que ela consegue abrir um banco em memória. Defina `OMNIROUTE_BUILD_PROFILE=backend` e `OMNIROUTE_USE_TURBOPACK=0` antes de `npm run build`. Se o SWC recusar as permissões do cache, configure `SWC_NATIVE_BINDING_CACHE` para um diretório dedicado com acesso de gravação restrito e ancestrais aceitos pelo SWC.

Salve a saída de `npm audit --omit=dev --ignore-scripts --json` como `desapega-source-audit.json` na raiz desse checkout. No Desapega, a variável `DESAPEGA_OMNIROUTE_BUILD_ROOT` deve apontar para o caminho absoluto do checkout compilado. O empacotador exige a revisão esperada, auditoria recente sem vulnerabilidades e uma árvore portátil. Ele sobe o standalone no loopback com banco temporário e confere que catálogo e inferência exigem autenticação.
