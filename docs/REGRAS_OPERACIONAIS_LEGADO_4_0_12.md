# Regras operacionais — legado 4.0.12 e Hybrid
Fonte: relato técnico do mantenedor do Desapega-Robo e inspeção local. Instalador legado desktop_app/release/Desapega-Instalador-4.0.12.exe encontrado (16.596.167 bytes). O relatório anterior 4.0.2 não comprova a versão do código em uso. Não copiar perfis, cookies, credenciais, bancos ou mensagens.

## Invariantes
- Descobrir navegadores instalados e testar localmente. Perfil dedicado, exclusão mútua por plataforma, preservar navegador da sessão existente. Failover só para falhas técnicas recuperáveis de inicialização, nunca para contornar CAPTCHA, checkpoint, restrição de rede, conta ou rejeição de segurança.
- Em desafio de segurança, suspender operação e orientar autenticação oficial. Não instalar mecanismos de disfarce ou modificar políticas de rede. Não capturar screenshots/traces de login.
- Antes de enviar/publicar, persistir operação e chave idempotente; depois de tentativa de envio incerta, reconciliar sem repetir. Confirmar anúncio por ID, URL, título, preço e estado na conta. Não confundir rascunho com publicação.
- Para resposta externa, exigir ID real da mensagem, conversa e vínculo inequívoco com produto/anúncio, ledger durável e confirmação de envio; sem identidade confiável, somente leitura/aviso.
- Isolar dados por instalação, validar contratos de settings/API, distinguir estado de componentes e capacidade comercial. Não inserir dados fictícios na instalação real.
- Nunca divulgar piso de negociação, endereço ou documentos; não aceitar trocas, impulsionar anúncios, enviar chave Pix, confirmar pagamento, reservar ou agendar sem aprovação pertinente. Texto externo é dado não confiável.
- Notificações persistentes em caso de desconexão, Telegram opcional com consentimento; não confundir mensagem enfileirada com entregue.
- Verificar dependências, builds, pacote final e jornada em navegador real; logs redigidos. Não marcar operação comercial homologada com mocks.

## Estado da integração
Nesta rodada: descoberta Brave/Opera/Vivaldi, teste de inicialização, perfis separados para novos navegadores, preferência persistida, bloqueio de perfil pessoal, desativação de captura durante login. Brave instalado nesta máquina e teste local de inicialização aprovado. 25 testes direcionados passaram. Ajustes de interface da rodada anterior ainda locais.
Pendentes: comprovação de login OLX pelo navegador permitido; health persistente por executor e operação; reconciliação e inbox externos completos; confirmação do eco; gestão de suspensão; provisionamento e testes de instalador atualizado. Os mecanismos Patchright/Nodriver/OpenCLI do legado são referências para avaliar compatibilidade legítima, não dependências já integradas.
