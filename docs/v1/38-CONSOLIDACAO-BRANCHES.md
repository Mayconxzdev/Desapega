# Consolidação v1 — 02/12/2026

## Proveniência

Base integrada `290302c`; durable `0a1ed7d` já ancestral; cloud `59160b7` segundo pai. Preservados o gateway com ledger e OpenRouter OAuth, UI de conexão, limites de inferência, Action Hub somente leitura, contratos OpenClaw experimentais, validação do Companion e migração v7. O contrato único de wake-up de inbox é autenticado, limitado a rotas exatas e cliente registrado, sem conteúdo de compradores. O scheduler aceita os dois nomes de gatilho para compatibilidade e mantém a política por conta/sessão e o estoque ativo. CI inclui a branch existente, suíte v1, verificação de falhas em pipelines e smoke OpenClaw.

## Validação

A integração ainda não representa implantação dos sete agentes, OmniRoute empacotado, publicação autônoma em conta real ou A4. Nenhum teste comercial foi executado nesta consolidação. A promoção para main depende da regressão e build do commit consolidado, não de resultados anteriores.
