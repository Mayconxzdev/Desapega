# Parte 2 — implementação comercial e aceite
Data: 24/11/2026. Base Parte 1: cc0b076. Revisão de código testada: 52ca703454a18447de99da043c314a91218cbc11.

## Implementado na branch
- Entrada persistente de fotos, descrição e preço via WhatsApp e Telegram, recibos idempotentes por mensagem, clarificação de campos faltantes, cancelamento de rascunho e preparação para ambas as plataformas.
- Telegram: token cifrado, autorização de chat privado, offsets por bot, download de fotos limitado e validado, confirmação de envio e agrupamento de álbum por lote.
- Atendimento: respostas a partir de dados existentes e política fixa; IA local limitada à classificação de intenção; validação de saída; aprovação transacional compartilhada pelo painel e canais móveis; proposta ambígua e antiga não pode ser decidida.
- Inventário: alteração de preço, edição de anúncios com identidade verificada, confirmação independente dos campos, pausa e retomada versionadas, hold persistente global/por produto, reconciliação de publicação tardia.
- Venda: registro de confirmação separado da aprovação de proposta, cancelamento de tarefas ainda não iniciadas, expiração de propostas, suspensão do atendimento e solicitações de fechamento/pausa nas plataformas.
- Notificações: outbox persistente, preferência WhatsApp/Telegram configurável, destino vinculado, nenhuma repetição automática quando a entrega for incerta.
- Interface: controles de preço/edição/pausa, estados pendentes, configuração de canais, preparação opcional de modelo local com consentimento no assistente inicial.
- Suíte da Parte 2 incluída no CI; regressão de ciclo completo com Store real adicionada e exigida pelo gate integral.

> As seções “Evidência executada” e “Bloqueios” abaixo preservam o snapshot da revisão anterior da Parte 2. O adendo “Revalidação local de estados comerciais” registra os testes atuais do checkout; a evidência de contas reais continua pendente.

## Evidência executada — snapshot da revisão anterior
Ambiente isolado Linux, Node v22.16.0, SQLite nativo, Chromium local, Playwright disponível no ambiente. Seis arquivos phase2 focados: 25 testes, 25 aprovados, 0 falhas, 0 ignorados. Os blobs dos oito módulos principais e seis arquivos de teste foram confrontados com a revisão GitHub acima. Fixtures de Telegram simulam a API; a criptografia, persistência de fotos, reabertura SQLite e interações DOM em Chromium foram executadas localmente. Testes de edição usam páginas sintéticas e identidade de URL simulada; não são testes autenticados dos sites comerciais.
Comando: DESAPEGA_CHROMIUM_PATH=/usr/bin/chromium DESAPEGA_PLAYWRIGHT_MODULE=/opt/pyvenv/lib/python3.13/site-packages/playwright/driver/package node --test tests/phase2-*.test.js (somente os seis arquivos focados disponíveis no recorte local).
Naquele snapshot, tests/phase2-store-flow.test.js era adicional e ainda não havia sido executado. Essa frase é histórica e foi superada pelos testes registrados no adendo final. A afirmação de que não havia suíte integral era igualmente do snapshot anterior.

## Bloqueios e critérios de aceite ainda não cumpridos
- Actions 45413259543 / 45413238206: falha antes da alocação de runner, zero steps no Linux e Windows; build Tauri ignorado. Causa administrativa ainda não demonstrada. Não modificar cobrança, permissões nem proteções para contornar.
- Instalação das dependências exatas, testes de integração total e empacotamento Windows pendentes. Nenhum instalador novo foi gerado nesta rodada. Wizard, tray, autostart e empacotamento existentes não equivalem a teste de instalação, atualização ou desinstalação em Windows limpo. Updater assinado e ciclo integral de manutenção ainda não certificados.
- WhatsApp, Telegram, OLX e Marketplace não foram testados com contas reais nesta rodada. Não houve publicação real, mensagem real, pagamento ou venda.
- Parte 1 ainda tem gates físicos de runtime/SDKs/Windows/CI em aberto. Parte 2 preserva esses gates. O PR permanece draft e publicação comercial desligada; não alterar os gates com evidência sintética.
- Fluxo comercial integral precisa passar com sessão autenticada autorizada, políticas das plataformas, upload, publicação, leitura, mensagem, edição, disponibilidade, reconciliação e reinício; não tratar bloqueios externos como homologação.

## Revalidação local de estados comerciais (24/11/2026)

Os critérios anteriores foram reavaliados contra o código e cobertos com novas regressões em SQLite QA:

- Confirmação de venda agora retorna conflito sem alterar estoque enquanto houver uma resposta a comprador em estado running ou awaiting_verification. A rota HTTP devolve 409 e o comando do vendedor explica que precisa aguardar a reconciliação.
- A confirmação também espera a entrega de uma notificação de proposta já em estado sending. Decisões de oferta são bloqueadas nesse intervalo; propostas resolvidas cancelam notificações ainda pending; o flush revalida a situação antes de entregar.
- Um update-listing cuja revisão foi substituída durante a operação externa não aplica o resultado antigo ao estado local. A reconciliação de jobs antigos também evita re-enfileirar uma ação obsoleta.
- O teste concorrente de propostas cria ofertas OLX/Facebook para conversas distintas e verifica plataforma, produto e mensagem de origem; a aprovação de uma proposta enfileira resposta apenas na conversa correspondente.
- Parte da Fase 2 nesta rodada: testes focados de store/aprovações/notificações/API passaram 15/15; a regressão integral passou 285/285, sem falhas, cancelamentos ou ignorados. Toda a validação usa fixtures e dados isolados.

### Política comercial que ainda precisa de decisão do proprietário

- O schema não implementa expiração por tempo para propostas pendentes; a expiração atual ocorre quando a venda é confirmada. Foi perguntado se uma proposta aprovada deve reservar o aparelho e qual prazo deve aplicar (sugestão: uma proposta aprovada por produto, reserva de 24 horas). Não alterar essa regra sem a resposta, pois ela muda o comportamento comercial.
- Ainda não existe evidência de autenticação, atendimento, aceitação de proposta, venda ou atualização de disponibilidade em contas reais. Esses testes locais não equivalem à homologação da Parte C.
