# Vigia de inbox — primeira integração

A extensão emite `InboxWakeRequested` ao observar mudanças de estrutura nas páginas específicas de inbox, com debounce e limite local. Não extrai texto, dados de comprador nem mensagens por esse sinal. O servidor exige token de ponte, cliente ativo e URL correspondente, e agenda somente por meio do scheduler existente, com inventário ativo, autorização, sessão, homologação, cooldown e deduplicação. Polling permanece secundário. Mensagens e efeitos externos só passam pelo fluxo comercial verificado.

Estado: integração técnica, teste de scheduler adicionado. Homologação em contas reais e reconciliação de notificações pendentes.
