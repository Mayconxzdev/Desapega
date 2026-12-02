# Integração V1 — leases MCP, IA híbrida e fallback OLX

Rodada de 02/12/2026, checkout QA Windows, continuação de d8d1d2a. Não altera o checkout original nem credenciais, sessões ou dados comerciais.

## Contratos e provas

- Action Hub: módulo compartilhado em src/runtime/action-hub.mjs; AgentTeam abre sessão MCP local no processo para cada job, confere plataforma, tipo, estado e tentativa, e revalida o lease em cada chamada. Supervisor também possui escopo de reconciliação com revogação após liberação. Ferramentas somente leitura e argumentos vazios; sem shell, cookies, credenciais ou autorização mutativa. O stdio independente continua diagnóstico de leitura, com job fixado pelo host. OpenClaw não recebe capacidades de produção.
- IA: classificação gratuita na nuvem tem prioridade com consentimento. Fallback somente para modelo local anteriormente qualificado, com verificação do identificador, revisão, digest, RAM, inventário e prazo. Saída limitada às categorias canônicas; modo determinístico se não houver modelo elegível. Sem fallback para provedor pago. Os testes de IA usam HTTP loopback com respostas sintéticas, não comprovam qualidade de modelo físico.
- OLX: transporte oficial opcional pode assumir após falha técnica pré-commit do navegador, somente com autorização independente, escopo válido, metadados da conta/produto e homologação configurada. Restrições da plataforma e efeitos incertos interrompem a cadeia. Importação aceita permanece aguardando verificação; não equivale a publicação. Testes simulados: DNS, restrição de segurança e commit incerto.
- Empacotamento: frontend e sidecar isolados compilados; smoke real do node portátil, UI, autenticação e MCP stdio retornou ok=true, agents=7, uiVerified=true, mcpVerified=true, commercialProof=false, mode=draft-only.

## Limites

Sem publicação, negociação ou pareamento em contas reais nesta rodada. Não se declara autonomia comercial completa, compatibilidade com qualquer PC, nem integração produtiva de OpenClaw/OmniRoute. O bloqueio de segurança identificado anteriormente no OpenClaw permanece até auditoria e qualificação específicas. A integração é nativa; MCP não é um executor de marketplace independente. A promoção em main depende dos gates técnicos e CI; a homologação comercial permanece distinta.
