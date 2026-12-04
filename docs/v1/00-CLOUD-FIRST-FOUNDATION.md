# Desapega v1 — fundação cloud-first (incremento 1)

Base: 75ca4fa1553a0f9f1b4a8602d630e6a7ecab59e7. Dossiê v1 recebido em 01/12/2026. Este incremento é experimental; não promove autonomia nem declara homologação.

## Decisões
- Preservar Core, worker, outbox, DPAPI e supervisor existente. Não substituir o supervisor por um stub.
- Novo modo opt-in `free-cloud`: classificação textual limitada com OpenRouter Free Models Router, sem fallback para modelos cobrados ou Ollama nesse fluxo. Chave individual protegida pela rotina de segurança existente. Não inclui chaves compartilhadas ou serviços keyless não verificados.
- Configuração pela interface existente de configuração de IA (API `AiRouter.configure({preferredMode:'free-cloud',cloudOptIn:true,apiKeys:{openrouter:'...'}})`); wizard visual e OAuth ainda pendentes. Usar conta gratuita sem créditos/cartão; ver https://openrouter.ai/keys. O modelo gratuito e o teto de preço reduzem risco, mas não substituem verificação de cobrança/termos e homologação real.
- Ledger persistente em settings com limite conservador local de 45 chamadas/dia e 18/min; não representa cota global da conta. Bloqueio temporário em 429/401/402/403. Falhas retornam a regras determinísticas.
- Fluxo de comprador usa a nuvem apenas para classificar mensagens curtas e sem padrões óbvios de dados privados; resposta construída localmente pelas regras existentes. Nenhum dado de preço mínimo, cookie ou screenshot é enviado. A filtragem não equivale a anonimização completa; validar LGPD e consentimento antes de uso real.
- Não confundir proposta aceita, pagamento e entrega. Score de LLM, screenshot Pix e silêncio não provam venda. Preservar confirmação comercial vigente. Não usar atrasos artificiais para ocultar automação ou contornar controles de plataforma.

## Pendências normativas e gates
1. Exercitar credenciais reais em conta gratuita, validar cotas e política de dados. Completar testes de ledger, erros, fallback e privacidade.
2. W6 reaproveita a tela de conexão e o OAuth PKCE do OpenRouter. O retorno valida origem, estado e porta efêmera. Colar uma chave completa no campo inicia a conexão depois do consentimento. Cinco falhas consecutivas suspendem a triagem cloud por cinco minutos, preservando o atendimento por regras.
3. Avaliar OmniRoute/alternativa leve em processo isolado, autenticação loopback e política fail-closed independente. Integrar OpenClaw versão fixada com ferramentas tipadas, sandbox/políticas de privilégio mínimo; validar esquema oficial antes de gerar config. Nenhum sidecar é declarado instalado neste incremento.
4. Incluir vigia de inbox via eventos autorizados, reconciliação e identificador externo (não deduplicar mensagens legítimas só por semelhança de texto).
5. Publicação e fechamento reais com evidências externas, sem contornar CAPTCHA, MFA, WAF ou limites. Nenhuma rotina deve reportar rascunho como anúncio publicado.
6. Setup em VM Windows limpa, distribuição e requisitos reais; não prometer qualquer PC ou operação com PC desligado.
7. Homologação C01–C06 e D01–D04 antes de promoção; anexar comandos, saídas e evidências. Autorização informada pelo titular ainda necessita escopo documentado para distribuição.

## Fontes
- https://openrouter.ai/openrouter/free
- https://openrouter.ai/collections/free-models
- https://docs.openclaw.ai/gateway/config-tools
- https://console.groq.com/docs/rate-limits
