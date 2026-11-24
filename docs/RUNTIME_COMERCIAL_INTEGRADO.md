# Runtime comercial integrado

## Implementação
- Recuperação de formulários: Playwright determinístico, semântica nativa, Testing Library DOM (10.4.1), visão local e procedimentos Teach Studio revisados.
- Publicação: procedimento autorizado, arquivos locais verificados, preenchimento/upload, evidência antes do clique final e confirmação independente de URL, título, preço e estado.
- Conversas: leitura com identificador estável, vínculo único ao anúncio, resposta à última mensagem recebida e confirmação por novo ID/eco. A ausência de identificação impede envio.
- Disponibilidade: localizar anúncio exato, executar ação única autorizada, recarregar e confirmar estado. Aceitar proposta não equivale a venda concluída.
- Notificações: fila persistente, recuperação após reinício e nenhuma repetição cega de envio incerto.
- Correções de interface, mídia, interpretação das mensagens do vendedor e sandbox do navegador.

## Validação
- Suíte completa: 100 testes aprovados, zero falhas.
- Testes em Chromium real com páginas interceptadas de OLX/Facebook, sem transações nas plataformas reais.
- Frontend Vite e sidecar Node compilados.
- Auditoria npm das dependências de produção: zero vulnerabilidades conhecidas na execução registrada.
- Midscene removido após avaliação de dependências vulneráveis; não faz parte do runtime entregue.

## Limites de produção
Não há comprovação de publicação, atendimento ou venda comercial em contas reais. Os seletores das plataformas podem divergir das páginas de laboratório. Login, autorização, procedimento revisado e homologação por operação continuam necessários. Não há contorno de CAPTCHA, bloqueios, controles de login ou regras das plataformas. Não ativar publicação real ou registrar capacidade como homologada sem verificação legítima. Edição geral de anúncio e homologação comercial permanecem pendentes. A confirmação de venda é distinta da aprovação de proposta; o estado externo só muda após confirmação da ação.
