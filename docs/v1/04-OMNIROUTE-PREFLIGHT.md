# OmniRoute — qualificação de custo zero

Versão analisada: [3.8.54](https://github.com/cheaper-inference/OmniRoute/tree/v3.8.54).
O Desapega continua usando seu provedor gratuito direto; OmniRoute ainda não é um fallback de produção.

O módulo `src/ai/omniroute-preflight.js` é somente leitura, no loopback, sem envio de mensagens, sem alteração de configurações e sem geração de tokens de IA. Requer credenciais fornecidas pelo administrador da própria instância, separadas por finalidade.

Verifica `GET /api/settings`: freeAccessPolicy=strict, hidePaidModels=true e excludeTosAvoid=true. Em seguida consulta `GET /v1/auto-combo/fast/candidates`, contando somente contas reportadas como alcançáveis, sem exclusão econômica ou manual e sem bloqueios.

O resultado é diagnóstico, não autorização de despacho. O endpoint de candidatos é informativo e pode ficar desatualizado ou ser inconsistente com o momento de roteamento. Mesmo quando o diagnóstico passa, dispatchEnabled=false. Não há fallback automático para serviço pago, criação de contas nem uso de credenciais compartilhadas de terceiros.

Referências: [STRICT_ZERO_COST](https://github.com/cheaper-inference/OmniRoute/blob/v3.8.54/docs/routing/STRICT_ZERO_COST.md), [candidate API](https://github.com/cheaper-inference/OmniRoute/blob/v3.8.54/open-sse/handlers/autoComboCandidates.ts).

Testes de contrato: `node --test tests/v1-omniroute-preflight.test.js` (respostas sintéticas, não uma instância homologada).
