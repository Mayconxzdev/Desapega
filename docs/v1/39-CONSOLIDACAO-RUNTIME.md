# Consolidação do runtime comercial V1 — 02/12/2026

Worktree: `desapega-v1-qa`; branch `feat/v1-commercial-consolidation`; base `bf69a20`. O diretório original foi preservado. Esta rodada não habilitou publicação comercial nem alterou contas ou banco instalado.

## Contrato de autoridade

- Sete papéis nativos, ligados ao serviço real: vendedor (comandos), produtor (preparação), publicador (publicação, edição, disponibilidade), negociador (interpretação e resposta), vigia (polling e agendamento), supervisor (recuperação e reconciliação) e auditor (contagem de inconsistências no estado local).
- O núcleo é o único proprietário dos efeitos. A equipe tem filas limitadas por papel, escopo fixo de ação, validação do lease do job, recibos persistentes e recuperação de interrupções. Recibo não é autorização, prova externa ou token de retry. Nenhum texto do comprador, credencial, URL ou preço é gravado no estado da equipe.
- O runtime nativo não representa sete LLMs nem sete agentes OpenClaw em produção. O bridge OpenClaw continua experimental e isolado; nenhuma mutação externa é exposta via MCP.

## Transportes e mensagens

- O servidor usa o orquestrador para operações browser-first; exige resultado verificado, distingue falha técnica, restrição externa, necessidade de assistência e incerteza pós-commit. Ações incertas exigem reconciliação, não retry por outro transporte.
- A extensão tem papel de observação/inbox, sujeito a identidade e autorização. A preparação de formulário não é confirmação de publicação. Ações de escrita por extensão não foram qualificadas comercialmente e não constituem fallback de escrita.
- Notificações mobile/e-mail são hints não verificados; não originam conversas, ofertas ou respostas. O scheduler revalida conta, sessão, estoque, homologação, autorização, deduplicação e cooldown. A evidência verdadeira vem da leitura autenticada do inbox.
- API oficial OLX continua opcional e sujeita à autorização e ao caminho protegido do worker.

## IA gratuita e painel

- O gateway direto OpenRouter preserva consentimento, tier gratuito, teto de custo zero, ledger e contrato fechado de classificação. Com cache opt-in, chamadas idênticas concorrentes sem sinais de abortamento independentes compartilham o trabalho em voo; a geração da chave invalida trabalho antigo. A resposta da IA não autoriza preço, venda ou ação comercial.
- OmniRoute continua em preflight somente leitura. Não há credencial autorizada nem prova de custo zero em uma instância real. Nenhum fallback pago foi ativado.
- GET autenticado `/api/agents/status` e `/api/cooperative/status` apresentam atividade e auditoria local. O frontend mostra sete papéis, execução, fila, retornos e falhas/interrupções.

## Evidências desta rodada

- Testes novos de equipe e integridade de transporte: 7/7, sem skips.
- Gateway gratuito, concorrência e hints: 14/14, sem skips.
- Malha multimétodo e gateway (rodada intermediária): 15/15, sem skips.
- Jornada real Chromium com interceptação integral de rede: 3/3, incluindo formulário simples, wizard e execução automática; verifica publicação, leitura, resposta única, alteração de preço, confirmação da venda, baixa cruzada, dedup e atividade dos agentes.
- Frontend Vite: build aprovado. Sidecar reconstruído e smoke físico com Chromium: sete papéis, rota sem sessão recusada, UI renderizada, nenhum pageerror, `commercialProof=false`.
- npm audit de dependências de produção: zero vulnerabilidades na raiz e no frontend. Configuração do npm foi isolada somente no processo.
- Python unittest: 3/3.
- A auditoria isolada do OpenClaw ainda identificou duas vulnerabilidades altas depois dos overrides (npm/tar interno), não qualificando o runtime para receber dados comerciais.
- Regressão Windows integral, testes Rust e instalador: resultado final deve ser registrado na seção de fechamento, após conclusão efetiva.

## Gates externos ainda não realizados

C01–C06 em contas comerciais OLX e Facebook, WhatsApp/Telegram no aparelho do titular, autenticação e políticas atuais, inferência cloud real com chave gratuita aprovada, integração segura OpenClaw/OmniRoute, VM Windows limpa D01/D02, assinatura Authenticode. Testes interceptados não são homologação de marketplace. Não se considera concluído um anúncio sem confirmação externa; não se contornam desafios de segurança nem se enviam mensagens a compradores em QA.
