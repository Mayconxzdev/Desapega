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

## Evidência executada
Ambiente isolado Linux, Node v22.16.0, SQLite nativo, Chromium local, Playwright disponível no ambiente. Seis arquivos phase2 focados: 25 testes, 25 aprovados, 0 falhas, 0 ignorados. Os blobs dos oito módulos principais e seis arquivos de teste foram confrontados com a revisão GitHub acima. Fixtures de Telegram simulam a API; a criptografia, persistência de fotos, reabertura SQLite e interações DOM em Chromium foram executadas localmente. Testes de edição usam páginas sintéticas e identidade de URL simulada; não são testes autenticados dos sites comerciais.
Comando: DESAPEGA_CHROMIUM_PATH=/usr/bin/chromium DESAPEGA_PLAYWRIGHT_MODULE=/opt/pyvenv/lib/python3.13/site-packages/playwright/driver/package node --test tests/phase2-*.test.js (somente os seis arquivos focados disponíveis no recorte local).
O arquivo tests/phase2-store-flow.test.js é adicional, foi publicado mas ainda não executado neste ambiente. Não confundir seu código com evidência de aprovação. A suíte integral de regressão não foi executada nesta revisão.

## Bloqueios e critérios de aceite ainda não cumpridos
- Actions 45413259543 / 45413238206: falha antes da alocação de runner, zero steps no Linux e Windows; build Tauri ignorado. Causa administrativa ainda não demonstrada. Não modificar cobrança, permissões nem proteções para contornar.
- Instalação das dependências exatas, testes de integração total e empacotamento Windows pendentes. Nenhum instalador novo foi gerado nesta rodada. Wizard, tray, autostart e empacotamento existentes não equivalem a teste de instalação, atualização ou desinstalação em Windows limpo. Updater assinado e ciclo integral de manutenção ainda não certificados.
- WhatsApp, Telegram, OLX e Marketplace não foram testados com contas reais nesta rodada. Não houve publicação real, mensagem real, pagamento ou venda.
- Parte 1 ainda tem gates físicos de runtime/SDKs/Windows/CI em aberto. Parte 2 preserva esses gates. O PR permanece draft e publicação comercial desligada; não alterar os gates com evidência sintética.
- Fluxo comercial integral precisa passar com sessão autenticada autorizada, políticas das plataformas, upload, publicação, leitura, mensagem, edição, disponibilidade, reconciliação e reinício; não tratar bloqueios externos como homologação.
