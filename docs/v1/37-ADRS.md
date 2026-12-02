# ADRs — compatibilidade da evolução v1

- V1-01: preservar Store/Worker e o caminho de efeitos existente. OpenClaw é integração futura, não uma mudança de autoridade.
- V1-02: a nuvem permanece opcional e com consentimento explícito, conforme especificação normativa vigente; o gateway recebe apenas dados explicitamente classificados como públicos. Ollama e operação determinística permanecem disponíveis.
- V1-03: nenhum tier keyless ou quota de terceiro é considerado gratuito sem configuração e validação. O gateway não provisiona automaticamente contas nem credenciais.
- V1-05: não marcar venda por score, comprovante ou silêncio. A confirmação explícita do vendedor permanece obrigatória; sem reservas automáticas.
- V1-07: migração v7 inicial é aditiva para quota e reservas. Os demais schemas entram quando seus consumidores estiverem implementados. Cópia local SQLite pré-v7 e quick_check são obrigatórios em bancos v6 existentes.
