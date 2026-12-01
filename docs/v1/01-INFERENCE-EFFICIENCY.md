# V1 — eficiência de atendimento (incremento)
- Classificações repetidas são reutilizadas por até cinco minutos, somente no fluxo de comprador, em cache efêmero limitado a 128 entradas. O texto não é persistido pelo cache; a chave é HMAC com segredo aleatório em memória. Rotação ou desconexão limpa cache. A validação de conexão continua fazendo chamada real, sem cache.
- Verificação de elegibilidade indisponível entra em cooldown; falhas temporárias de servidor também. A fila comercial segue com as regras existentes.
- Histórico recente de respostas confirmadas passa a orientar variação de frase, sem encaminhar histórico à API. Os registros não confirmados não entram nessa seleção.
- O fechamento do aplicativo cancela autorização OAuth pendente.
- Nenhuma operação comercial externa foi homologada neste incremento.
