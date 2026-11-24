# Parte 1 — implementação e evidências (24/11/2026)

Base f1e508a. Branch hybrid-3-resilience; PR #4 continua rascunho. Não liberar publicação nem fazer merge com gates pendentes.

## Alterações
- e1a255d: supervisor cooperativo no worker manual e automático, exposição de diagnóstico e logs de CI.
- d2b9b1b: lockfile exclusivo, fencing token, limite de navegadores e liberação após fechamento.
- 416718d: fallback de modelos instalados no mesmo provedor, orçamento temporal, endpoint local restrito, benchmark vinculado a runtime e modelo.
- f94d64b: coordenador de recuperação semântica com seleção por histórico, separação de níveis de confiança e proteção de ações críticas.
- Esta revisão corrige resultados ambíguos/erros na verificação de localizadores, injeta cookies apenas com lease adquirido e separa testes sem dependências na CI.

## Evidência observada
- Node 22.16.0 em ambiente Linux isolado: 5 testes do supervisor e coordenador passaram na revisão 60d1562. Os quatro blobs de código/teste foram comparados via git hash-object com GitHub. Isso não comprova navegador, IA, Windows ou fluxo comercial.
- Actions 45385382897 / 45385372928: failure, runners sem nome, zero steps reportados; job Tauri skipped. Logs anteriores indisponíveis. Causa administrativa/infraestrutura não confirmada. Não remover gates nem registrar CI verde.
- Nenhuma ação em contas reais foi realizada.

## Aceite restante
- CI completa verde e artefatos; suíte de regressão e segurança executada.
- Verificar recuperação real de navegador e falhas de cada executor, incluindo sessões e reinício.
- Adaptadores complementares Stagehand / Browser Use / Skyvern / Midscene ou equivalentes, desktop e extensão: não concluídos. Não contar como integrados.
- Provisionamento de modelos/runtimes, benchmark com modelos reais, seleção por qualidade e recursos, supervisor de processos externos: ainda não comprovados/concluídos.
- Medições reais de memória, CPU e latência e auditoria de dependências.
- Manter Parte 1 aberta até que todos os critérios tenham evidência.

## Monitoramento adicional do sidecar
Esta revisão acrescenta heartbeat periódico por PID e detecção de estagnação pelo processo Tauri proprietário. O teste de integração Tauri/Windows continua pendente. A última execução 45385569867 falhou antes de registrar etapas e não gerou artefatos; as anotações existem, mas o conector rejeita o endpoint de leitura. Não inferir a causa específica.
