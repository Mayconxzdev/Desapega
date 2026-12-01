# V1 — limite de confiança e integração OpenClaw

## Implementação desta etapa
- A inferência externa recebe exclusivamente uma classificação textual de comprador, com prompt fixo, filtragem de dados sensíveis e resposta limitada a sete categorias.
- A execução de publicação, alteração de preço, negociação, mensagens e baixa de estoque continua sob o núcleo comercial e suas validações. Não há permissão de ferramenta externa concedida ao modelo.
- A modalidade free-cloud verifica a elegibilidade do nível gratuito e saldo de requisições antes da chamada e recusa resposta sem custo explicitamente zero. Se indisponível, usa as regras determinísticas, nunca outra API paga automaticamente.
- Os testes v1 passam a integrar também o seletor da fase 1, além da regressão completa.

## OpenClaw: arquitetura de integração, ainda não homologada
A release v2026.11.13 declara Node >=24.16.0 <25 ou >=26.1.0; o sidecar do Desapega usa Node 22. Não instalar globalmente nem executar com o Node atual. A integração deve preservar o sidecar existente e acrescentar runtime isolado, fixado por versão, verificação de integridade, diretórios próprios e desligamento supervisionado.

Contrato proposto: OpenClaw Gateway autenticado em loopback, com API POST /v1/chat/completions. O provedor será um relay interno de custo zero, sem credenciais externas no gateway. O núcleo continuará dono das ações, sem acesso do agente ao navegador, shell, credenciais, arquivos pessoais ou estoque. Não publicar nem habilitar OpenClaw antes de testes de compatibilidade, isolamento, consumo, parada e retomada. OmniRoute também permanece pendente de instalação e validação de rotas gratuitas.

Fontes oficiais:
- https://github.com/openclaw/openclaw/blob/v2026.11.13/package.json
- https://docs.openclaw.ai/gateway/openai-http-api
- https://docs.openclaw.ai/gateway/config-gateway
- https://docs.openclaw.ai/gateway/config-tools/custom-providers

## Gates externos
A confirmação de venda requer evidência confiável ou confirmação do vendedor. Não equivale a intenção, imagem de comprovante ou ausência de resposta. Publicação e mensagens reais exigem sessão legítima e autorização aplicável à operação e à plataforma; bloqueios de segurança devem interromper a ação. Não declarar OLX/Marketplace homologados com testes simulados. A interface não deve prometer instalação completa, ausência de custos de serviços externos ou operação autônoma integral antes de homologação.
