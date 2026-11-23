# Registros de decisões (ADRs)

## ADR-001 — Núcleo sem Docker e sem N8N obrigatório
**Status:** aceito. O aplicativo deve atender a um vendedor com poucos produtos e notebook possivelmente limitado. SQLite e Node permitem iniciar sem múltiplos serviços. n8n, Nod e agentes gerais são alternativas futuras, não dependências.

## ADR-002 — Automação por contrato e orquestrador
**Status:** aceito. Playwright é executor determinístico. Midscene, Stagehand, extensão e desktop serão implementados como plugins, chamados mediante falha ou requisito específico. Um `SessionLock` impede escritores simultâneos.

## ADR-003 — Ensino parametrizado em vez de macro por coordenadas
**Status:** parcialmente implementado. Captura inicial registra seletor, papel, rótulo e tipo de ação; não armazena o valor digitado. Compilador avançado e gravação visual ainda pendentes. Procedimentos começam no estado rascunho e requerem revisão.

## ADR-004 — Separação dos marketplaces
**Status:** aceito. Produtos e políticas pertencem ao Core. Cada plataforma possui registro de hosts, status de homologação e adaptador. Um produto pode ter um rascunho diferente em cada plataforma.

## ADR-005 — Ações irreversíveis bloqueadas inicialmente
**Status:** implementado. O núcleo só prepara rascunhos. O método de replay de serviço exige habilidade `lab` revisada. Adaptadores reais recusam publicação e envio de mensagens. Próximas fases necessitam gates de conformidade, aprovação e verificação.

## ADR-006 — Segurança local
**Status:** parcialmente implementado. Servidor vincula a loopback, exige host/origin permitidos e cookie HttpOnly SameSite Strict para API. Fotos são validadas e armazenadas fora do código. Backups criptografados, credenciais do SO e políticas de retenção permanecem pendentes.

## ADR-007 — Transparência dos testes
**Status:** aceito. Medir separadamente: teste unitário, teste de API, replay em laboratório, homologação real por site, uso prolongado. Nunca apresentar uma etapa como realizada pela execução de outra.
