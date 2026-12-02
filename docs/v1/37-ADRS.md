# ADRs — compatibilidade da evolução v1

- V1-01: preservar Store/Worker e o caminho de efeitos existente. OpenClaw é integração futura, não uma mudança de autoridade.
- V1-02: a nuvem permanece opcional e com consentimento explícito, conforme especificação normativa vigente; o gateway recebe apenas dados explicitamente classificados como públicos. Ollama e operação determinística permanecem disponíveis.
- V1-03: nenhum tier keyless ou quota de terceiro é considerado gratuito sem configuração e validação. O gateway não provisiona automaticamente contas nem credenciais.
- V1-05: não marcar venda por score, comprovante ou silêncio. A confirmação explícita do vendedor permanece obrigatória; sem reservas automáticas.
- V1-07: migração v7 inicial é aditiva para quota e reservas. Os demais schemas entram quando seus consumidores estiverem implementados. Cópia local SQLite pré-v7 e quick_check são obrigatórios em bancos v6 existentes.

- V1-08: equipe nativa de sete papéis integrada ao núcleo sem autoridade externa; OpenClaw permanece isolado enquanto o gate de segurança estiver bloqueado.
- V1-09: notificações mobile/e-mail só sinalizam nova leitura autenticada; nenhuma ação comercial nasce de um preview.
- V1-10: nenhum transporte alternativo de escrita é habilitado sem qualificação; o orquestrador exige prova externa e reconciliação pós-commit.

- W1: autonomia ampliada depende de evidências vinculadas à revisão e janela limpa observada. O gate não substitui permissão externa, decisão comercial nem prova de efeito; fixture não é conta real.
- W1: conforme DESAPEGA §2, a qualificação é da operação configurada. Por isso, as provas comerciais acompanham as sessões verificadas. Uma indisponibilidade de canal suspende o uso ampliado enquanto a prontidão volta a ser observada. Uma troca de sessão invalida a prova dessa operação.
- W2: conforme DESAPEGA §2 e R5, a oferta abaixo do piso explícito é recusada. O desconto padrão autoriza uma contraproposta quando o produto não tem piso próprio. O valor arredondado fica na faixa autorizada e evita repetir o piso privado. Uma oferta próxima do preço pode receber aceite comercial quando o arredondamento não melhora a oferta. A proposta explícita de fechamento segue pela confirmação existente enquanto o reconhecimento de venda é tratado em W3.
