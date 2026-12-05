# Desapega — entrega para o PC de casa e retomada do agente local

**Emissão: 05/12/2026 (Brasil/RJ).** Missão: instalar a V1 cloud-first em outro Windows, autenticar as contas legítimas do titular e comprovar um ciclo com telefone genuíno. Este é um handoff executável; o único backlog continua sendo docs/DESAPEGA-V1-EXECUCAO.md.

## Estado comprovado que o agente NÃO deve reimplementar

- Repositório: https://github.com/Mayconxzdev/Desapega. Evolução: branch desapega-nuvem, PR #15 contra main.
- Baseline técnico f00d3594b3387e9e754b5de3cf45b02148bb0e28: 609/609 testes, 154 arquivos, zero falhas/skips/cancelamentos/TODO e npm audit de produção 0/0 (raiz e frontend). Evidência em %LOCALAPPDATA%\Desapega-QA-W12-Final-b1a27224c0d44fdebd40fb8e3758d7d7\qualification, conferida por artefato SHA-256.
- CI run 47463063773: quatro jobs verdes (Windows testes/segurança/sidecar; Core Linux; OpenClaw laboratório; build Windows NSIS). O novo workflow gera também manifesto e verificador no próprio artefato. Antes de usar artefato da nova revisão, conferir seu run/HEAD, não reutilizar indevidamente o antigo.
- Release técnico f00d359, versão 0.2.1, Windows x64: releases/Desapega-V1-W12-f00d359-candidate.exe, 42.261.386 bytes, SHA-256 27FC9864B387C7EAA1783F205B4AD08305BF341C7182F70E80581CC54223DCE7, Authenticode NotSigned.
- Prova física no Windows Server: 2630/2630 arquivos extraídos idênticos; smoke HTTP/UI/MCP; janela Tauri (29 elementos UIA); um sidecar Node próprio; autenticação local ativa; banco isolado; Rust/MSVC 3/3; Playwright primeira configuração 10/10. A medição Tauri+Node 183,9 MiB foi nesse servidor de 64 GiB, não em notebook fraco.
- Arquivo releases/Desapega-V1-W12-f00d359-candidate.manifest.json: manifesto técnico aprovado, commercialProof=false e autonomyA4=false.
- Não há prova atual de publicação e negociação real em ambas as plataformas. No SERVIDOR o perfil local de vendas não possuía produtos/contas e o DNS de www.facebook.com falhava. O PC de casa é um novo ambiente a qualificar; não herda sessões.

**Não faça:** apagar trabalho local; reset hard/clean/force-push; criar branches por tarefa; copiar cookies, DPAPI ou perfis entre Windows; publicar produtos falsos em contas reais; usar automação para passar por CAPTCHA/2FA/WAF; enviar mensagem a comprador sem autorização; iniciar plano pago; declarar A4 com fixture ou dados sintéticos.

## Baixar e preparar (sem ambiente de desenvolvimento)

No GitHub, abra Actions → Desapega Hybrid CI → última execução bem-sucedida da revisão atual → Artifacts → desapega-windows-candidate → Download ZIP. O workflow novo deve incluir na mesma pasta:

1. Desapega-V1-CI-[sha]-candidate.exe (NSIS);
2. Desapega-V1-CI-[sha]-candidate.manifest.json (hash, tamanho, versão, origem);
3. Desapega-Verificar-e-Instalar-PC-Casa.ps1 (inspeção e instalação assistida);
4. LEIA-ME.txt (guia curto);
5. 44-HANDOFF-PC-CASA.md (este protocolo completo, também offline dentro do kit);
6. home-agent-prepare.ps1 (assistente de sincronização e download, quando houver Git e gh CLI no PC do agente);
7. Desapega-Ativar-Companion.ps1 (assistente opcional para registrar host Native Messaging por navegador com ID real, só após instalação do app e da extensão).

Alternativa no SERVIDOR: os arquivos EXE, manifesto técnico, relatórios de integridade e smoke físico e ZIP histórico já existem em releases/. Não inclua segredos, bancos, sessões, uploads ou dados pessoais no ZIP de distribuição.

**Não executar Desapega-Preparacao-PC.bat/ps1 antigos:** pertencem ao fluxo legado que instalava Ollama e ferramentas pesadas. Esses arquivos foram mantidos apenas como referência avançada e por padrão não instalam mais nada. Use o NSIS do kit e o assistente A–G.

Windows 10/11 x64, internet, navegador Edge/Chrome/Brave e WebView2 são o alvo. O usuário final não precisa de Rust, Python, Git, Node, Docker, WSL, n8n ou Ollama. Não desligue antivírus/SmartScreen para compensar Authenticode NotSigned.

### Comandos do agente local

Em checkout existente, **primeiro inspecione alterações**, sem sobrescrever nada:

    git status --short --branch
    git worktree list
    git remote -v
    git fetch origin
    git log -3 --oneline origin/desapega-nuvem
    git switch desapega-nuvem
    git pull --ff-only origin desapega-nuvem
    git rev-parse HEAD

Se houver modificações não commitadas, pare esse switch, preserve-as e use outra pasta limpa para o checkout.

**Alternativa automatizada para o agente com Git:** no repositório atualizado execute:

    .\scripts\home-agent-prepare.ps1 -Action status
    .\scripts\home-agent-prepare.ps1 -Action sync
    .\scripts\home-agent-prepare.ps1 -Action download

O pacote de um **Pull Request** é compilado sobre o commit de merge gerado pelo GitHub. Seu manifesto distingue `gitCommit` e `ci.sha` (HEAD real da branch) de `ci.buildSha` (merge efetivamente compilado). O agente seleciona os quatro checks verdes vinculados ao HEAD exato e obtém o ID do run do job Windows; não aceita um CI verde da revisão anterior. O comando `download` deve ser executado após `sync`, e só criará kit quando a nova execução encerrar em sucesso. Para a `main` após merge, o workflow de `push` produz o pacote referenciado pelo commit de `main`. Não misture o executável de uma execução com o manifesto de outra.

O modo `sync` só usa fast-forward e rejeita alterações **em arquivos rastreados**; preserva pastas não rastreadas como `.serena`, e o próprio Git recusa conflitos de nomes. Não apaga, faz force-push ou rebase. O modo `download` precisa do GitHub CLI (`gh`) conectado à conta do proprietário, escolhe apenas CI `success` cujo SHA coincide exatamente com a branch, baixa um kit numa pasta exclusiva, confronta o verificador do artefato com o código rastreado e valida EXE/manifesto antes de qualquer instalação. Se `gh` não estiver disponível, abra o artefato Actions manualmente. Para instalar explicitamente pelo agente: `-Action install -PackageDir <pasta-do-kit>`; se houver banco preexistente, interrompa, faça backup pelo app e solicite consentimento antes de `-AllowExistingDataUpgrade`. Não deixe o próprio script concluir um login externo, pagar um serviço ou confirmar venda. Depois de qualquer merge na main, confira que origin/main contém o HEAD da evolução antes de adotá-la. Nunca usar reset --hard ou rebase para forçar atualização.

No PC de casa sem Git, extrair o artefato e clicar duas vezes no EXE é o caminho mais simples. O script permite uma inspeção prévia:

    .\Desapega-Verificar-e-Instalar-PC-Casa.ps1 -Mode inspect
    .\Desapega-Verificar-e-Instalar-PC-Casa.ps1 -Mode install -LaunchAfterInstall
    .\Desapega-Verificar-e-Instalar-PC-Casa.ps1 -Mode postinstall

O script só abre o instalador quando explicitamente executado com Mode install. Sem isso, não altera dados nem credenciais; valida SHA256, Authenticode, espaço, Windows x64, RAM, WebView2, navegadores, porta 4177 e DNS, e grava um JSON sem segredos na pasta temporária. Upgrade com banco preexistente exige backup pelo aplicativo e confirmação separada (AllowExistingDataUpgrade), sem cópia a quente de SQLite.

## Protocolo de homologação no PC de casa — ordem obrigatória

1. **Pré-instalação D01:** rodar check de hash e ambiente; verificar DNS de OLX, Facebook e WhatsApp pelo sistema; não alterar DNS/proxy. Conferir 4177 livre. Não rodar outro sidecar em paralelo.
2. **Primeira execução D01:** instalar NSIS por interface normal do Windows, abrir app, passar pelo assistente A–G. O app prepara dependências essenciais, sem modelos pesados. Se algum download exigir consentimento, pedir uma única ação clara. Verifique em **Ferramentas avançadas → Extensão** se há heartbeat real. O instalador contém os arquivos do Companion e do host Native Messaging, mas **copiar esses arquivos não equivale a instalar a extensão/registrar HKCU**; a rota `register-manifests` apenas materializa os arquivos. Se o transporte exigir a extensão no navegador utilizado, o agente local deve completar a ativação permitida com o titular, verificar ID/origem real e testar `extensionBridge.connected`, sem simular conexão. O observador de formulários do Chromium é distinto do Companion.
3. **Conectar OLX:** conta pessoal gratuita do titular, autenticar no navegador aberto, realizar a verificação legítima e confirmar identidade/sessão. Não copiar storageState de outro PC.
4. **Conectar Facebook:** conta pessoal apta a Marketplace, repetir login e verificação. Se DNS, elegibilidade ou desafio externo bloquear, marcar BLOCKED nessa plataforma; a outra plataforma segue disponível. Não insistir ou contornar CAPTCHA/2FA.
5. **Canal vendedor C01:** parear WhatsApp via QR/código ou Telegram privado autorizado. Enviar “Desapega, testar conexão” pelo chat autorizado e conferir resposta de ida e volta. Cadastrar um celular com texto e fotos. O produto aceita comandos por texto; voz/transcrição não fazem parte do fluxo.
6. **Regras e ativação:** etapa F com Pix/dinheiro, local público, sem troca/impulsionamento/reserva, piso privado e desconto autorizado; na G o titular autoriza a operação uma vez. Autorização NÃO é evidência de sucesso da plataforma; o painel precisa diferenciar conta conectada, operação permitida e anúncio comprovadamente ativo.
7. **Celular genuíno:** enviar fotos reais + modelo/armazenamento/estado/preço/piso/local público. Sem endereço residencial, IMEI, RG, telefone pessoal do vendedor no anúncio ou fatos inventados. Conferir que nasce uma única intenção por plataforma.
8. **C02 publicação:** observar formulário, fotos, preço, categoria, submit e readback. Em OLX e FB, somente classificar PASS se ID, URL, título, preço, estado ativo e conta correta forem verificados independentemente. Um rascunho ou revisão não é ativo. Commit incerto: reconciliar antes de repetir. Corrigir seletor real no código/skill, não criar outro bot.
9. **C03 atendimento:** testar mensagem de uma segunda pessoa autorizada em anúncio real, respeitando intervalos de consulta (20 min por padrão, configurável de 5 a 60). Conferir thread, ID, mensagem recebida, resposta curta PT-BR e eco do envio; impedir resposta duplicada e vazamento de piso.
10. **C04 negociação:** oferta dentro do limite, abaixo do piso e ambígua; medir se decide pela política, sem prometer reserva, garantia ou parcelamento. Se for necessário, pedir ao titular somente decisão de preço/finalização.
11. **C05/C06 encerramento:** apenas depois de venda confirmada de verdade pelo vendedor, atualizar ou encerrar anúncios nas duas plataformas. Verificar status externo por ID e URL. Se uma falhar, registrar efeito incerto sem relistar automaticamente.
12. **Persistência:** reabrir aplicativo após fechamento normal, conferir filas, conta, inventário, próximas consultas, logs e dados. Upgrade/desinstalação somente após backup e em ambiente autorizado. Não apagar dados de terceiros.
13. **UX:** para o vendedor, mostrar principalmente Produto recebido; OLX (ativo/pendente/erro); Marketplace (ativo/pendente/erro); Próxima consulta; Exceções. Histórico, A0-A4, traces, modelos e logs ficam em ferramentas avançadas.

## Gates e o que conta como prova

| Gate | Aceite real | Não é prova |
|---|---|---|
| D01 | Instalação limpa no PC de casa, app aberto, login/QR, restart | Somente NSIS extraído no SERVIDOR |
| D02 | Backup, upgrade preservado e desinstalação controlada no Windows destino | Compilar instalador |
| D03 | Rota gratuita real com consentimento (quando configurada), fallback determinístico sem chave | Inferência simulada |
| D04 | Testes e logs da revisão exata, sem falhas ou skips escondidos | CI de outra revisão |
| C01 | Envio WhatsApp/Telegram com fotos de produto verdadeiro | Evento fixture |
| C02 | Publicação autêntica nas duas contas, URL/ID/estado ativo, sem duplicatas | Rascunho ou botão Publicar clicado |
| C03 | Inbox e resposta reais, com dedup e eco externo em ambas | Chromium interceptado |
| C04 | Ofertas verificadas com piso e consentimento preservados | Texto gerado sem envio |
| C05 | Edição/remoção/encerramento verificados em ambas | Status alterado só no SQLite |
| C06 | Venda verdadeira confirmada pelo vendedor, ambos anúncios encerrados | Inferência de venda por silêncio |
| A4 | Amostra/72h do plano mestre, inclusive 20 anúncios/plataforma, 10 vendas e 50 respostas, sem violação | Poucos celulares ou dados inventados |

Se o irmão tem poucos aparelhos, não crie anúncios falsos para bater a amostra A4: registre A4 PENDENTE por amostra insuficiente mesmo que C01–C06 funcionem.

Relatório final do agente: por gate, PASS/FAIL/BLOCKED/NOT_RUN, data, máquina, revisão, evidência redigida, conta autorizada por plataforma (sem cookies), causa, correção, reteste, instalação/rollback e último hash do NSIS. Se não houver comprador real para C03, registrar NOT_RUN, não “pass”.

## Prompt de retomada pronto para Codex / Antigravity

> Você é o agente de engenharia do Desapega no computador local. Leia integralmente AGENTS.md, docs/DESAPEGA-V1-EXECUCAO.md, docs/v1/44-HANDOFF-PC-CASA.md, IMPLEMENTATION_STATUS.md, contratos e testes relevantes. Confira git/worktrees, alterações locais, HEAD, branch, versão do instalador/manifesto e os resultados de CI antes de mudar arquivos. Preserve tudo que funciona, nunca aplique hard reset, nunca republique efeito externo incerto. Use a branch atualizada desapega-nuvem ou a main quando integrada, sem criar ramificações paralelas. No PC de casa faça pré-check, instalação e assistente A–G com o titular, depois valide C01–C06 com produto, fotos e contas reais, autorização expressa e mensageria periódica. Diante de falha de DOM, sessão, rede ou resposta, reproduza com tela real, corrija no módulo existente e teste positivo/negativo antes de continuar. Respeite CAPTCHA/2FA, escopo, limite de preço privado e confirmação final da venda; não use APIs pagas nem falsifique prova. Ao concluir, repita testes, compile novo NSIS Windows, gere SHA/manifesto e relatório de QA, atualize somente os IDs do plano mestre e informe PASS/FAIL/BLOCKED/NOT_RUN com links e evidências. Não afirme 100% comercial ou A4 sem provas e amostra real.

## Triagem de falhas frequentes

- Companion/Native Messaging sem conexão: arquivos estão no sidecar, mas registro do host no Windows e carregamento no navegador não são automáticos; um manifesto com ID `aaaaaaaa...` é placeholder e não prova conectividade. Teste heartbeat de aba legítima, autenticação local e operação qualificada, respeitando permissões do navegador. O formulário Playwright/observador pode continuar independente.
- Facebook não abre: diagnostique DNS da máquina de casa, não presuma o bloqueio visto no SERVIDOR. Não modificar DNS silenciosamente.
- Sessão expirada: login de novo pelo titular, não importar sessão antiga ou completar CAPTCHA por automação.
- Rascunho após submit: localizar ID e status do anúncio existente, reconciliar, não publicar duplicata.
- Mensagem duplicada: conferir thread, buyer-message ID, lease e eco do envio; não reenviar depois de commit incerto.
- IA indisponível: voltar às regras determinísticas sem custo, não habilitar modelo pago ou revezar contas para fugir de limites.
- NotSigned: confira hash e origem, não desative SmartScreen ou antivírus.
- Porta 4177 ocupada: identificar app/processo dono; fechar pelo caminho legítimo, não matar terceiros.
- Upgrade: backup pelo app, nunca copiar SQLite a quente nem migrar cookies de outro Windows.

### Companion pelo aplicativo

Em Configurações → Suporte e manutenção → navegador habitual, escolha Brave, Chrome ou Edge. Abra a página de extensões do navegador, ative modo de desenvolvedor e carregue sem compactação a pasta exata mostrada pelo Desapega. Copie o ID real de 32 letras, volte ao app, cole o ID e confirme o registro. O app atualiza apenas a chave Native Messaging daquele navegador e preserva registros de outros programas. Depois, abra uma aba legítima da OLX ou Marketplace e use “Verificar conexão da extensão”. O host registrado ou extensão carregada não comprova heartbeat, login verificado ou anúncio ativo.

### Companion opcional — configuração legítima pelo script manual

O instalador contém o Companion MV3 e o script do host, **mas não inscreve a extensão automaticamente nem garante permissão de marketplace**. No PC de casa, o titular deve permitir o carregamento da extensão. O agente pode executar `./Desapega-Ativar-Companion.ps1 -Action inspect -Browser Brave` a partir do kit, e ler o `companionFolder` retornado. Em `brave://extensions` (ou `chrome://extensions` / `edge://extensions`), ativar modo de desenvolvedor, escolher **Carregar sem compactação**, selecionar exatamente a pasta mostrada pelo inspect e copiar o ID de 32 letras da extensão. Só então executar `./Desapega-Ativar-Companion.ps1 -Action register -Browser Brave -ExtensionId <ID_REAL>` com autorização do titular. O script cria manifesto limitado ao ID indicado, escreve apenas a chave HKCU específica do navegador e não acessa sessão/cookies. `-WhatIf` faz prévia, `-Action unregister` desfaz essa inscrição sem afetar outros navegadores. Testar o popup/heartbeat em uma aba de marketplace autorizada e o status no aplicativo. `register` bem-sucedido **não é heartbeat**, nem habilitação de publicação comprovada; em caso de falha use o fluxo Playwright autorizado. Fonte técnica: https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging e https://learn.microsoft.com/en-us/microsoft-edge/extensions/developer-guide/native-messaging.

**Limite explícito:** o kit e a suíte demonstram engenharia técnica. A prova de autonomia em OLX/Facebook depende de instalação em casa, sessões do titular, produto genuíno e observações externas reais.
