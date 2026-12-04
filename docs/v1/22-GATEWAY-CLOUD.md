# Fundação de gateway e quotas

O caminho de atendimento introduzido no W5 usa OpenRouter diretamente. Com consentimento e chave, consulta o catálogo e só habilita a triagem quando o modelo declara custo zero. Os aliases comerciais estão no catálogo do Desapega. O pedido de triagem contém vocabulário permitido. O preço, a contraproposta e a redação da resposta são resolvidos no host. Sem credencial, L3 mantém a publicação e o atendimento por regras determinísticas. Ollama pode ser habilitado explicitamente como opção L5.

As instruções a seguir descrevem o diagnóstico do gateway loopback, que opera à parte do caminho de atendimento W5.

A integração opcional usa o endpoint fixo loopback `http://127.0.0.1:20128/v1/chat/completions`. Configure um gateway local confiável, com política free-only real, e variáveis de inicialização `DESAPEGA_GATEWAY_PROVIDER`, `DESAPEGA_GATEWAY_MODEL`, `DESAPEGA_GATEWAY_COST_MODEL=free`, `DESAPEGA_GATEWAY_DAILY_REQUESTS`, `DESAPEGA_GATEWAY_DAILY_TOKENS`. Os limites devem vir de fontes verificadas do provedor. Consentimento `ai.config.cloudOptIn` e classificação explícita `publicGatewayData: true` são necessários. Não enviar conversa privada, fotos ou preço mínimo. Não há provisionamento de OmniRoute/OpenClaw, credenciais nem verificação comercial nesta entrega.

O ledger reserva antes de I/O, compartilha limite por provedor entre aliases, bloqueia duplicidade, mantém custo conservador em falhas incertas, e concilia usage retornado. 80% limita ao último recurso; 95% corta. Estado em `/api/ai/gateway/status`. A função de degradação não altera a política comercial nem promove autonomia.

Testes: `node --test tests/phase1-v1-quota-gateway.test.js`. O teste de gateway usa transporte injetado, não um provedor real.
