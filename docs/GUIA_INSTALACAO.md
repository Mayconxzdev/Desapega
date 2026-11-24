# Guia de Instalação e Uso — Desapega

Este guia explica, passo a passo, como instalar e configurar o **Desapega** no seu computador Windows, mesmo sem conhecimentos técnicos.

> **Estado do pacote:** use apenas uma versão aprovada para distribuição. A candidata 0.2.1 de 24/11/2026 não tem assinatura digital e ainda não passou pelo ciclo completo de instalação no PC de destino. Não ignore alertas do Windows para executar um pacote de origem não confirmada.

---

## 1. Requisitos do computador

- **Sistema:** Windows 10 ou Windows 11 (64 bits).
- **Navegador:** Google Chrome ou Microsoft Edge instalado (o Microsoft Edge já vem no Windows 10/11).
- **Internet:** necessária para conectar suas contas (OLX, Facebook Marketplace e WhatsApp) e baixar o componente de tela (WebView2) caso o seu Windows ainda não tenha.

> Você **não** precisa instalar Node.js, Python, Docker ou qualquer ferramenta de programação. Tudo o que o Desapega precisa já vai dentro do instalador.

---

## 2. Como instalar (`Desapega-Setup.exe`)

1. Baixe ou abra o arquivo **`Desapega-Setup.exe`**.
2. Se o Windows exibir um alerta de segurança, confirme a origem e a assinatura do arquivo com quem forneceu o instalador. Não escolha **Executar assim mesmo** para um candidato não assinado ou de origem desconhecida.
3. O instalador está em português e instala o aplicativo apenas para o seu usuário (não precisa de senha de administrador na maioria dos casos).
4. Siga as telas clicando em **Avançar** e **Instalar**.
5. Ao finalizar, o atalho **Desapega** aparecerá no **Menu Iniciar** e na **Área de Trabalho**.

---

## 3. Assistente de Primeira Execução

Na primeira vez que você abrir o **Desapega**, aparecerá o **Assistente de Configuração Inicial** com 7 etapas guiadas:

### Etapa A — Diagnóstico
O aplicativo verifica automaticamente se o computador está pronto:
- Banco de dados local (SQLite)
- Navegador disponível (Chrome ou Edge)
- Cofre de proteção do Windows (DPAPI) para guardar suas sessões com segurança
- Conexão com a internet e disponibilidade opcional de IA local; o modo determinístico continua disponível

Clique em **Avançar**.

Se outro processo estiver usando a porta padrão do Ollama (11434), o Desapega não envia prompts/imagens nem solicita downloads de modelos para esse serviço sem confirmar que o listener pertence ao runtime iniciado pelo próprio aplicativo. O diagnóstico pode consultar o estado por uma requisição somente leitura. Se a posse não for confirmada, o modo determinístico continua disponível. Um serviço aparecer na tela de diagnóstico não comprova que a IA ou um modelo foi homologado no seu computador.

### Etapa B — Preparação
Clique no botão para preparar o ambiente local. O Desapega confirma que o servidor interno (`127.0.0.1:4177`), a fila de tarefas, o motor de automação e os registros de auditoria estão funcionando.

### Etapa C — Conectar OLX
1. Clique em **Conectar OLX**.
2. Uma janela do navegador será aberta na página de login da OLX.
3. Faça login normalmente com seu e-mail/telefone e senha (e código de verificação, se a OLX pedir).
4. Assim que sua conta aparecer logada, volte para o Desapega e clique em **Verificar sessão**.
5. A sessão fica salva e criptografada no seu computador pelo próprio Windows.

> **Importante:** o Desapega nunca guarda sua senha da OLX e nunca tenta burlar verificações de segurança (CAPTCHA ou autenticação em duas etapas). Se aparecer algum desafio, você resolve diretamente na janela aberta.

### Etapa D — Conectar Facebook Marketplace
1. Clique em **Conectar Facebook**.
2. Na janela do navegador que abrir, entre na sua conta do Facebook normalmente.
3. Volte ao Desapega e clique em **Verificar sessão** para confirmar que a conta está ativa.

### Etapa E — Vincular WhatsApp (QR Code ou Código de Pareamento)
É pelo WhatsApp que você vai mandar fotos e conversar com o Desapega no dia a dia.

1. Informe o **seu número de WhatsApp** (com DDD, ex.: `11999998888`) — esse é o número autorizado a mandar comandos para o aplicativo.
2. Escolha a forma de conexão:
   - **QR Code:** abra o WhatsApp no celular → **Dispositivos conectados** → **Conectar um dispositivo** → aponte a câmera para o QR Code na tela do Desapega.
   - **Código de pareamento:** informe o número e digite no celular o código de 8 caracteres exibido na tela.
3. Depois de conectado, você pode clicar em **Enviar mensagem de teste** para confirmar que o Desapega está respondendo no seu WhatsApp.

*(Opcional)* Se desejar, você também pode configurar um bot do Telegram na mesma tela ou pular esta opção.

### Etapa F — Confirmar Regras Comerciais
Revise e confirme suas regras de venda antes de começar:
- **Formas de pagamento aceitas:** Pix e Dinheiro (padrão).
- **Local de encontro:** apenas locais públicos (você pode informar o bairro/região de preferência).
- **Trocas:** não aceitar trocas (padrão).
- **Impulsionamentos pagos:** nunca contratar anúncios pagos automaticamente.
- **Privacidade:** nunca informar seu endereço residencial aos compradores.
- **Honestidade técnica:** nunca inventar especificações (ex.: saúde de bateria ou capacidade) que você não informou.
- **Aprovação obrigatória:** o Desapega **nunca** fecha uma venda nem aceita desconto sozinho — ele sempre pede sua confirmação antes.

Marque a caixa de confirmação e avance.

### Etapa G — Conclusão e Diagnóstico Final
O resumo final mostra tudo o que está conectado e pronto. Clique em **Concluir configuração** para abrir o painel principal do Desapega.

---

## 4. Uso diário pelo WhatsApp

Com o Desapega aberto (ou rodando minimizado na bandeja do Windows), você controla tudo enviando mensagens no WhatsApp conectado:

- **Cadastrar e preparar anúncios:**
  1. Envie uma ou mais fotos do aparelho.
  2. Em seguida, mande uma mensagem como:
     > *"Publica esse iPhone 13 de 128 GB, bateria 85%, R$ 1.900"*
- **Consultar propostas e status:**
  - *"Quanto estão oferecendo no iPhone?"*
  - *"Tem alguma proposta boa?"*
  - *"Já vendeu?"*
- **Responder aprovações:**
  - *"Pode aceitar"* ou *"Aceitar R$ 1.850"*
  - *"Recusar"*
- **Pausar ou retomar:**
  - *"Pausar anúncios"*
  - *"Retomar anúncios"*

> **Nota sobre publicação ao vivo:** por segurança, nesta versão o Desapega prepara os rascunhos completos e aguarda homologação/ativação explícita antes de publicar automaticamente em contas reais da OLX ou do Facebook. Você pode revisar todos os rascunhos no painel antes de qualquer envio.

---

## 5. Ícone na bandeja do Windows (System Tray)

Ao clicar no **X** para fechar a janela do Desapega, o aplicativo **não encerra** — ele continua funcionando silenciosamente perto do relógio do Windows (bandeja do sistema) para continuar recebendo suas mensagens do WhatsApp.

Clicando com o botão direito no ícone do Desapega na bandeja, você tem três opções:
- **Abrir Desapega:** traz a janela de volta para a tela.
- **Pausar / Retomar automação:** suspende ou retoma o processamento automático sem fechar o programa.
- **Sair:** encerra completamente o Desapega e o servidor local.

*(Dica: em Configurações dentro do painel, você também pode ativar a opção de iniciar o Desapega automaticamente junto com o Windows.)*

---

## 6. Onde ficam meus dados e como fazer backup

Todos os seus dados (produtos, fotos, histórico, sessões criptografadas e logs) ficam salvos localmente no seu próprio computador, na pasta:

```text
%LOCALAPPDATA%\Desapega
```

Para fazer um backup seguro, você pode usar a opção **Exportar Backup** na aba de ferramentas/configurações do painel, que gera um arquivo protegido por verificação de integridade (SHA-256) **sem expor** suas sessões privadas de login.
