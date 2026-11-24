# Primeiro Uso Sem Terminal — Guia Rápido para Windows

Este guia foi feito para qualquer pessoa usar o **Desapega** no Windows **sem abrir terminal, sem digitar comandos e sem instalar ferramentas de programação**.

> **Estado do pacote:** use apenas uma versão aprovada para distribuição. A candidata 0.2.1 de 24/11/2026 não tem assinatura digital e ainda não passou pelo ciclo completo de instalação no PC de destino. Não ignore alertas do Windows para executar um pacote de origem não confirmada.

---

## 1. Instalar o programa (`Desapega-Setup.exe`)

1. Dê um duplo clique no arquivo **`Desapega-Setup.exe`**.
2. Se o Windows mostrar um alerta de segurança, confirme a origem e a assinatura do arquivo com quem forneceu o instalador. Não escolha **Executar assim mesmo** para um candidato não assinado ou de origem desconhecida.
3. Clique em **Avançar** e **Instalar** até concluir.
4. Ao terminar, abra o **Desapega** pelo atalho na **Área de Trabalho** ou no **Menu Iniciar**.

---

## 2. Configurar pela primeira vez (7 etapas na tela)

Ao abrir o Desapega pela primeira vez, você verá o assistente guiado com 7 etapas:

1. **Diagnóstico:** o aplicativo confere automaticamente seu computador (banco local, navegador Chrome/Edge e cofre de proteção do Windows). Clique em **Avançar**.
2. **Preparação:** clique para preparar o ambiente. Se o navegador de automação ainda não estiver pronto, clique no botão de preparação automática exibido na própria tela.
3. **Conectar OLX:**
   - Clique em **Conectar OLX**.
   - Uma janela do navegador vai abrir na página da OLX.
   - Faça seu login normalmente (e-mail, senha e código de verificação, se pedir).
   - Quando terminar o login, volte para o Desapega e clique em **"Terminei o login"** para confirmar a sessão.
4. **Conectar Facebook Marketplace:**
   - Clique em **Conectar Facebook**.
   - Entre na sua conta do Facebook na janela que abrir e depois clique em **"Terminei o login"**.
   - *(Se sua internet ou rede bloquear o acesso ao Facebook, o aplicativo avisará na hora com um botão para tentar novamente quando a conexão normalizar.)*
5. **Vincular WhatsApp:**
   - Informe o seu número de WhatsApp (com DDD) para autorizar quem pode mandar comandos.
   - Escolha **QR Code** (escaneie a imagem na tela pelo celular em *Dispositivos conectados*) ou **Código de pareamento** (digite o código de 8 caracteres no celular).
   - Se desejar, envie uma mensagem de teste na própria tela.
6. **Confirmar Regras Comerciais:**
   - Confira as regras de segurança (pagamento por Pix/Dinheiro, encontro em local público, sem trocas, sem anúncios pagos automáticos e **sua aprovação obrigatória** antes de aceitar qualquer desconto ou fechar venda).
   - Marque a confirmação e avance.
7. **Conclusão:** revise o resumo final e clique em **Concluir configuração**.

### IA local (opcional)

O modo determinístico continua funcionando quando a IA local não está disponível. Se outro processo já estiver usando a porta padrão do Ollama (11434), o Desapega não envia prompts ou imagens nem solicita downloads de modelos para esse serviço sem confirmar que o listener pertence ao runtime iniciado pelo próprio aplicativo. O diagnóstico ainda pode consultar estado por uma requisição somente leitura. Se a posse não for confirmada, use o modo determinístico e confira o aviso em Configurações. Essa verificação não significa que um modelo esteja homologado no seu computador.

---

## 3. Como usar no dia a dia pelo WhatsApp

Você pode mandar comandos para o Desapega usando o seu próprio chat **"Você"** no WhatsApp (ou um número dedicado, se tiver configurado um).

> **Regra importante no chat "Você":** para o Desapega não confundir suas anotações pessoais com comandos, **comece suas mensagens com `Desapega,`** (ou envie fotos junto com o comando começando por `Desapega,`). Mensagens comuns sem `Desapega,` são ignoradas!

Exemplos do que você pode enviar:
- **Criar anúncio:** envie as fotos do celular e depois escreva:
  > `Desapega, publica esse iPhone 13 de 128 GB, bateria 85%, R$ 1.900`
- **Ver propostas:**
  > `Desapega, tem alguma proposta boa?`
- **Aprovar ou recusar um desconto:**
  > `Desapega, pode aceitar`
  > `Desapega, recusar`
- **Pausar ou retomar:**
  > `Desapega, pausar anúncios`
  > `Desapega, retomar anúncios`

---

## 4. Ícone perto do relógio (Bandeja do Windows)

Quando você clica no **X** para fechar a janela do Desapega, ele **não desliga**: o aplicativo fica minimizado perto do relógio do Windows para continuar respondendo no WhatsApp.

Clicando com o **botão direito** no ícone do Desapega perto do relógio, você pode:
- **Abrir Desapega** — mostra a janela novamente.
- **Pausar / Retomar automação** — pausa ou volta a processar tarefas.
- **Sair** — fecha completamente o aplicativo.
