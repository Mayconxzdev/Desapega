# Instalar e usar o Desapega em outro computador — guia simples

**Edição:** 04/12/2026. **Público:** quem vende poucos celulares usados e não sabe programação. Este guia descreve a *candidata técnica* 0.2.1 do Desapega. A automação comercial em OLX e Facebook depende de sessões e permissões reais qualificadas; instalar o setup não constitui homologação. Não faça anúncios fictícios em contas reais.

## Antes da instalação

Use Windows 10/11 x64, com espaço livre, internet e um navegador compatível (Chrome, Brave ou Edge, conforme testes da máquina). Não é necessário instalar Python, Rust, npm, Docker, WSL ou Ollama. O setup NSIS inclui Node portátil e prepara WebView2 conforme a política de instalação. Se Windows exibir alerta de assinatura, confira a origem e o SHA-256 publicado no manifesto do candidato; o instalador desta fase é **NotSigned**. Não desative SmartScreen ou antivírus para prosseguir. O navegador e a conexão de marketplaces podem demandar ações manuais de autenticação do titular.

**Download/transferência:** prefira o artefato `desapega-windows-candidate` do run aprovado em GitHub Actions (que inclui EXE, manifesto, pré-check e guia). Alternativamente, copie o executável do diretório `releases/` e o arquivo `.manifest.json` do mesmo nome, com versão, SHA-256, testes e assinatura. Veja [handoff completo e sequência de testes reais](44-HANDOFF-PC-CASA.md). Distribua apenas depois da prova técnica e confira o hash no PC de destino. Não copie o banco do desenvolvedor nem o perfil de navegador de outra pessoa. Para atualização em PC que já usa Desapega, faça backup pelo próprio app antes de instalar uma versão nova e siga o diagnóstico pós-upgrade. Conta e sessões pertencem ao usuário Windows daquela máquina.

## Assistente de instalação (etapas A–G)

| Etapa | O que fazer | O que esperar |
|---|---|---|
| A. Diagnóstico | Abrir o app e conferir sistema, memória, disco, navegadores e WebView2 | Mensagens compreensíveis; erros reais não são ignorados |
| B. Preparação | Clicar em **Preparar ambiente** e, se necessário, **Provisionar navegador** | SQLite, filas, cofre, dependências essenciais e logs; sem instalar modelo pesado |
| C. OLX | Clicar em **Conectar**, entrar na sua própria conta no navegador aberto e **Terminei o login** | Sessão e identidade verificadas; se a plataforma pedir verificação, resolva legitimamente |
| D. Facebook | Repetir na sua conta pessoal com Marketplace | Conferir sessão e autorização da conta; o login não libera todas as operações |
| E. WhatsApp | Vincular por QR/código, escolher o modo pessoal conforme explicação e enviar uma mensagem de teste | Canal do vendedor autenticado, sem usar número de comprador |
| E. Telegram (opcional) | Se usar, criar um bot com BotFather, informar token e ID do chat privado autorizado | Alternativa de mensagens; não necessário quando o WhatsApp funciona |
| F. Regras | Revisar pagamento Pix/dinheiro, local público, sem troca/impulsionamento, descontos e intervalo de inbox | Padrão de consulta **20 minutos**, alterável a 5/10/15/20/30/60 |
| G. Conclusão | Conferir o diagnóstico final, confirmar que é titular e ativar a operação comercial para as contas conectadas | O assistente mostra contas autorizadas, pendências e acesso ao painel; não aprova cada anúncio |

**Autorização única da operação comercial:** na etapa G, após verificar os logins e confirmar as regras, marque a confirmação do titular e clique em **Ativar publicação e atendimento**. Se preferir concluir depois, a mesma ação permanece em **Configurações → Ativar postagem e atendimento real**. Essa ação exige confirmação do proprietário, registra as contas e permissões vinculadas à sessão atual e pode falhar se a sessão não estiver comprovada. Não é uma aprovação por anúncio. Ao voltar ao painel, confira o resultado separado por plataforma. O botão não comprova que a OLX/Facebook realmente publicou — só a verificação independente confirma cada efeito.

**IA gratuita:** a conexão OpenRouter aparece na etapa B; crie uma chave pelo link apresentado, autorize e clique em testar. Sem chave, o Desapega preserva o modo de regras locais; sem Ollama. A transcrição de voz pelo Groq é **opcional**, em um bloco separado: só ative com consentimento para enviar áudio e após conferir que sua conta não tem faturamento habilitado. O software limita o uso local mas **não pode verificar sozinho** se sua conta Groq é realmente gratuita. Sem transcrição, mande texto ou legenda com as fotos.

## Como pedir uma venda

Envie ao WhatsApp autorizado ou ao bot privado do Telegram as **fotos do seu aparelho** e uma instrução específica, por exemplo:

> Desapega, anuncia meu Galaxy S23 de 128 GB, usado, bom estado. Quero R$ 1.800, pode conversar até R$ 1.650. Entrega em shopping, Pix ou dinheiro.

O sistema deve associar as fotos, pedir somente dado essencial que faltar, preparar anúncios e acompanhar separadamente OLX e Facebook. **Só considere que publicou quando aparecer ID, URL e status ativo verificado.** O programa não pode chamar de sucesso um rascunho, análise, rejeição, ausência de URL ou resultado incerto. Se aparecer bloqueio de autenticação, desafio de segurança ou operação não homologada, resolva a exceção na conta; não repita o clique de publicação às cegas.

A caixa de entrada só é consultada em intervalos enquanto houver anúncios ativos. Consultas sem mensagens novas não devem gastar IA. As respostas são curtas, contextualizadas, sem revelar o piso ou inventar garantia, endereço residencial, frete, parcelamento, reserva ou retirada paga. Proposta recebida não significa venda: confirme o negócio pelo canal autorizado. Depois, verifique que o encerramento ocorreu em ambas as plataformas.

## Quando algo não funcionar

| Sintoma | Ação segura |
|---|---|
| Não abre ou fecha no primeiro uso | Verifique WebView2, recursos e portas com diagnóstico; não reinstale indefinidamente |
| OLX/Facebook pede login novamente | Entre manualmente no navegador do titular e execute **Verificar sessão** |
| Desafio de segurança, Cloudflare ou CAPTCHA | Interrompa automação; resolva legitimamente no perfil do titular; não use bypass |
| Anúncio permanece rascunho | Não crie outro igual; solicite verificação do mesmo ID e aguarde reconciliação |
| Mensagem do comprador sem resposta | Confira login, intervalo configurado, anúncio ativo, fila e incidentes |
| Áudio não transcrito | Confira consentimento, conta/cota do provedor e conexão; mande texto |
| IA esgotou cota | O atendimento determinístico continua para perguntas simples, sem cobrança extra |
| Setup atualiza dados antigos | Faça backup antes, mantenha o instalador/manifesto antigo e use restauração verificada se preciso |

**Privacidade:** o Desapega não deve pedir sua senha por chat. Não envie tokens, QR, cookies, logs com dados pessoais ou chave de IA em conversa de suporte. Não copie `%LOCALAPPDATA%\Desapega` inteiro para outras pessoas; a criptografia DPAPI está vinculada ao usuário Windows. Relatórios técnicos devem ser redigidos.

## Estado de homologação

A cada release, confirme o manifesto em `releases/`, o SHA-256, o commit, a revisão da suíte, o resultado de auditorias e o status de assinatura. O perfil leve exclui OmniRoute/Ollama obrigatórios. A operação **A4** ainda exige provas C01–C06/D01–D04 e amostra comercial real do plano mestre. Um instalador tecnicamente válido pode ser utilizado para configurar e verificar o app em outro PC, mas não é garantia de postagem/negociação autônoma em contas reais.

Referências: [Plano mestre](../DESAPEGA-V1-EXECUCAO.md), [Contratos](../CONTRATOS_E_ARQUITETURA.md), [Roadmap](../ROADMAP_E_HOMOLOGACAO.md).
