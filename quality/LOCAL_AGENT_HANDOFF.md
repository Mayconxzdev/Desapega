# Desapega — passagem para homologação no PC de destino

> Registro cronológico. As seções no fim deste arquivo registram o estado mais recente e substituem contagens/artefatos de rodadas anteriores.

Data: 24/11/2026. Branch: hybrid-3-resilience. Base funcional desta rodada: 232dd92a52dd0265cabb93f46e32cc3320030241.
Estado: candidata de homologação; publicação real desabilitada. Não é autorização de release.

## Evidências verificadas no SERVIDOR
- Diálogo nativo do Chromium real: Win32 com controles exatos e FlaUI 5.0.0 executaram upload de imagens. Rejeição de perfil/owner incorreto, validação de sessão e executável, helper com hash e protocolo 2. Não repetir mutação cujo resultado é incerto.
- MCP BrowserLearn: pacote original instalado, auditado e chamada real verificada com dados sintéticos.
- MCP Marketplace Lister: upstream fixado em e24dd2630653d16dd5cd7f1ac5f0942fede98f87; patch de dependências versionado, npm audit sem vulnerabilidades após correção, build e agrupamento de fotos sintéticas via MCP verificados. Nenhum anúncio real foi enviado.
- Regressão rodada 2: 248/250, ambos os testes nativos aprovados. Timeout do cenário de backup na interface e sua suíte-pai. Reteste isolado da suíte de personas: 10/10, incluindo backup. Não somar os resultados.
- Rust MSVC 3/3, Python contratos 3/3, frontend e sidecar compilados na rodada anterior.
- NSIS debug candidato: 38686457 bytes; SHA256 C16119F31170AF8BB7D60B3681E46C761978510EAA2805351ADF9499520CE7BF. Extração 7-Zip íntegra: 2491 arquivos. Gerado antes das últimas alterações; não distribuir como release.
- qwen3:4b: benchmark físico recusado novamente, 0/5. qwen3.5:2b-q4_K_M: manifesto oficial validado, provisionamento falhou com runtime_or_benchmark_error. Não promover modelo nem ocultar falha.
- SDKs Stagehand/Midscene na combinação original bloqueados por conflitos e vulnerabilidades altas. Stagehand 4.4.0 auditado em ambiente isolado, porém API diferente e inferência local ainda não homologada. SDKs Python originais ainda não comprovados em execução física.

## Procedimento do agente local
1. Trabalhar no clone existente apenas depois de git status; preservar alterações do usuário. Fazer fetch da branch e integrar sem reset destrutivo. Se necessário usar clone separado. Não copiar bancos, sessões, tokens ou perfis do SERVIDOR.
2. Conferir Windows, RAM livre, disco, Node 22.13+ (testado 22.23.5), Python, .NET 8, Rust MSVC, WebView2 e navegadores. Usar pasta de dados de QA separada via DESAPEGA_DATA_DIR. Manter DESAPEGA_LIVE_PUBLISHING=false. Não substituir runtime Ollama alheio nem parar processos não pertencentes ao aplicativo.
3. Instalar dependências pelos lockfiles, auditar raiz e frontend, compilar frontend e sidecar. Instalar Chromium do Playwright; definir DESAPEGA_CHROMIUM_PATH. Compilar helper FlaUI com npm run flaui:install -- --consent, definir DESAPEGA_FLAUI_TEST_ROOT para a raiz que contém external-flaui.
4. Executar npm run test:homologation. Exigir status zero, todos os testes aprovados, nenhum ignorado ou cancelado. Executar testes Rust e Python, guardar logs.
5. Instalar MCPs com npm run mcp:install -- marketplace --consent e npm run mcp:install -- browserlearn --consent. Confirmar auditoria e respostas reais. Não contornar auditoria de SDKs opcionais; só promover após compatibilidade e testes.
6. Provisionar modelo local compatível com hardware e manifesto oficial; medir benchmark e visão reais. Com aplicativo fechado e pasta de QA isolada, executar npm run test:runtime -- --consent e npm run test:external -- --consent. Não aprovar resposta simulada ou fallback como se fosse modelo real.
7. Gerar instalador NSIS de release a partir do commit final; validar instalação limpa, primeiro uso, encerramento, reinício, atualização, backup/restauração e desinstalação preservando dados. Conferir SHA-256 e comportamento do sidecar.
8. Conectar contas pessoais somente com autorização do dono. Validar WhatsApp/Telegram conforme integração disponível, OLX e Marketplace: login guiado, anúncio com fotos, retorno de publicação, deduplicação, mensagem e resposta, pausa/reconexão e regras comerciais. Respeitar termos da plataforma, não burlar bloqueios e não disparar vendas sem autorização. Usar anúncios próprios de teste e registrar evidências sem dados sensíveis.
9. Exigir aceite de todos os gates aplicáveis antes de declarar Partes 1 e 2 concluídas; manter falhas abertas. Não fazer merge automático, não publicar release estável nem habilitar vendas reais antes desse aceite.

Logs físicos ficam em qa-local do clone isolado no SERVIDOR. PC pessoal DESKTOP-8SJUC89 estava offline nesta rodada. Não foi possível transferir ou instalar nele.

## Fechamento da rodada 3
- Gate integral no commit funcional 232dd92: 250/250, 0 falhas, 0 cancelados, 0 ignorados, 78 arquivos, 148451,6419 ms. Exit code 0. Log qa-local/full-gate-round3.log. Supera a regressão da rodada 2; não somar contagens.
- Ambos os executores físicos confirmados no gate: win32-exact-controls e flaui.
- Smoke do candidato NSIS debug extraído: janela Tauri responsiva, sidecar Node embarcado, banco isolado, HTTP 200 na porta 4177, modo seguro confirmado. Não foi feito registro de instalação no Windows, atualização ou desinstalação. Encerramento forçado do processo de QA; taskkill reportou erro em um filho, mas a consulta posterior confirmou ausência dos três PIDs e da porta em escuta.
- Código e regressão aprovados; gates externos de IA/visão, SDKs restantes, ciclo de instalação release e contas comerciais continuam pendentes. O PC de destino não estava acessível.

## Rodada de transferência para a pasta MIND (24/11/2026)
- Cópia de trabalho existente `C:\Users\Projeto3\Desktop\MIND\desapega`: main c043d14 limpa antes da transferência; branch de backup `backup/pre-hybrid-20261124` preserva o HEAD anterior. Checkout para `hybrid-3-resilience`, sem sobrescrever ignorados. Dados e instalador antigo preservados. Não confundir este checkout do SERVIDOR com o PC pessoal.
- Node 22.23.5, npm ci --ignore-scripts para raiz e frontend com configuração npm isolada, auditorias sem vulnerabilidades reportadas, importações DPAPI e Baileys válidas, frontend atualizado compilado.
- Novo comprovante de auditoria vincula manifesto e lockfile por SHA-256, e falha fechada se ausente, alterado ou invalidado. Não é assinatura de todos os arquivos instalados. Reinstalação auditada dos conectores existentes sem comprovante é necessária; não copie marcadores nem dados de outras máquinas. Para Marketplace antigo sem comprovante, preserve/renomeie somente a pasta do pacote antes da reinstalação consentida, sem tocar sessões ou bancos.
- Provisionamento de modelo diferencia falha de download, inventário e execução de benchmark. Mantém aprovação por digest e benchmark real. Manifesto Qwen3.5 2B e HEAD do blob oficial confirmados no SERVIDOR. Ollama da porta 11434 é de outra conta Windows; não parar, substituir ou alterar esse serviço. Homologar a IA no runtime dedicado do PC de destino.
- Testes focados desta rodada: 17/17. Marketplace Lister e BrowserLearn originais reinstalados com auditoria e chamadas reais MCP em laboratório isolado; ambos disponíveis com comprovante. Nenhuma mutação comercial executada.
- Logs desta rodada em `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\mind-*.log`. O navegador de QA está em `qa-browsers` do clone isolado, o Node portátil em `qa-local\node-v22.23.5-win-x64` e o helper verificado em `qa-local\flaui`. No outro PC, instalar dependências e ferramentas novamente pelos procedimentos documentados; não copiar caches ou dados pessoais.
- Primeira regressão na pasta MIND: 250/251, falha EBUSY no encerramento do subprocesso MCP em Windows. Corrigido o transporte para aguardar o evento close com prazo de 4 segundos e falhar se encerramento não for confirmado. Teste agora exige remoção imediata da pasta temporária, sem mascarar a falha com retry. Cinco execuções consecutivas 3/3 e novo probe físico de ambos os MCPs aprovados.
- Browser Use 0.13.11: instalação original em venv isolado e pip check concluídos; pip-audit recusou 98 vulnerabilidades em seis dependências. Não aprovado, nenhum marcador escrito. Stagehand/Midscene também continuam bloqueados até migração e homologação de versões seguras. O núcleo recomendado não depende de SDKs opcionais.
- Regressão final em 08b488e: 251/251, 79 arquivos, 146209,4478 ms, zero falhas/ignorados/cancelados; Win32 e FlaUI físicos aprovados. Python 3/3. Frontend e sidecar atualizados e compilados. Smoke do sidecar portátil com dados isolados na porta 4189: HTTP 200, modo seguro e processo encerrado. Não equivale a uso comercial.
- Skyvern 1.0.58: tentativa em venv isolado interrompida durante download da cadeia extensa de dependências; sem auditoria concluída, sem marcador de instalação e sem aprovação. Não deve ser ativado. Browser Use também não foi aprovado.
- Release otimizado MSVC/NSIS x64 gerado a partir do código 08b488e (documentação fa9851f): `releases/Desapega-Setup-fa9851f-candidate.exe`, 38023255 bytes, SHA-256 `4C880217F9E2715A27DD5E7813A8BC9C41D20B0DB8083B794F32F6D89E75185A`, sem assinatura Authenticode. Extração íntegra de 2491 arquivos, execução da janela Tauri responsiva e sidecar embarcado HTTP 200, dados isolados, modo seguro, encerramento confirmado e porta liberada. Não equivale ao ciclo de instalação/atualização/desinstalação no hardware de destino. Instalador antigo preservado. CI remota estava na fila; nenhum merge/release público realizado.

## Rodada de resiliência e candidata 0.2.1 (24/11/2026)

### Estado e escopo
- Checkout: `C:\Users\Projeto3\Desktop\MIND\desapega`, branch `hybrid-3-resilience`, HEAD-base `547ee39f7a0f8f7379fe2ac801931764ee412edb`. As alterações desta rodada estão locais; nenhum push, merge ou release foi feito.
- Versões registradas: Tauri/Cargo, frontend e pacote raiz alinhados para 0.2.1. Changelog marca 0.2.1 como candidata de desenvolvimento, não publicada.
- Node 22.23.5 e dados de QA isolados em `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local`; publicação ao vivo permaneceu desabilitada. O banco e os perfis existentes não foram usados por testes.

### Correções implementadas
- O runtime Ollama gerenciado verifica o PID do listener loopback em TCP/11434. Após esta rodada, os pedidos Node que carregam inventário, pull, chat ou visão também validam o PID no lado servidor da conexão TCP estabelecida antes de liberar o mesmo socket ao agente HTTP.
- O provisionador falha fechado antes de consultar inventário, baixar, executar benchmark ou ativar quando não comprova a posse do runtime. Smoke tests e observers opcionais aplicam o mesmo gate.
- Respostas automáticas a compradores exigem modelo ativo, benchmark aprovado, tag/runtime compatíveis, identidade estrita, digest SHA-256 coincidente com o inventário e validação posterior à inferência; se alguma condição falhar, usa resposta determinística.
- A inferência Ollama padrão e sugestão visual não enviam conteúdo quando a porta pertence a processo não comprovado. A verificação de status que ainda consulta endpoints é somente leitura. Os SDKs opcionais permanecem bloqueados sem broker local que ofereça prova equivalente.
- Diálogo nativo agora espera o PID e os diálogos exatos. FlaUI confere identidade de janela/processo/controles, usa ações Win32 para controles exatos e verifica o texto preenchido, evitando sucesso aparente de UIA Invoke.
- Build do sidecar pode ser preparado em diretório novo sem apagar a cópia anterior; build do instalador usa nome único por padrão, recusa sobrescrita e imprime hash e status Authenticode. O BOM duplicado no script PowerShell foi removido.
- Ajustado teste de configuração que assumia diretório de dados do repositório mesmo quando o gate define diretório QA isolado. Diretórios de build .NET e `__pycache__` permanecem no disco e ignorados pelo Git.

### Evidência do gate local
- `node scripts/test-phase1.mjs --full`: 269/269 aprovados, 0 falhas, 0 cancelados e 0 ignorados, em 79 arquivos. Log: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-final-20261124-190126-8e727921\test-homologation.log`. Executores observados: `win32-exact-controls` e `flaui-win32-exact-controls`.
- `tests/optional_python_observers_test.py`: 3/3.
- `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib`, toolchain MSVC: 3/3.
- `npm --prefix frontend run build`: passou; Vite 6.4.6.
- Auditoria npm na raiz e frontend: zero vulnerabilidades reportadas.
- FlaUI compilado em ambiente isolado com .NET SDK 10.0.301 e FlaUI.UIA3 5.0.0; helper validado por SHA-256 `0fe2f6ac4f4e148c65c4467ff093dc217c987e1744a77ee903b259b5de185959`.
- Smoke do sidecar candidato com banco isolado: `/api/health` respondeu HTTP 200 em modo draft-only e live=false. O sidecar empacotado na candidata abaixo tem SHA-256 `B17F8DC404551C097EE9319FA82922C37134A273F9039F96F4B7B752E16223B8`.

### Artefato intermediário anterior à validação de versão
- Artefato: `releases/Desapega-Setup-candidate-20261124-190516-f5237e81.exe`, 38.032.456 bytes, SHA-256 `0767AE32E36609C3D12E8EE8B31B83A4C7A98C1566357899B2FBE4C2269E8C8B`, Authenticode `NotSigned`. A versão interna era 0.2.0; não é o pacote 0.2.1.
- 7-Zip 26.02 testou o arquivo sem erro e extraiu 2.491 arquivos. O pacote foi gerado antes da correção de seleção NSIS e foi mantido como histórico.
- Outra cópia intermediária recebeu por engano “0.2.1” no nome apesar do conteúdo interno 0.2.0; após confirmar hash e versão, foi renomeada para `releases/Desapega-Setup-0.2.0-candidate-corrected-name-20261124-45bfac8f.exe`. Nenhum arquivo foi apagado ou sobrescrito.
- Uma candidata 0.2.0 anterior foi inicializada a partir de diretório extraído e respondeu HTTP 200, draft-only com banco QA isolado. Isso não valida o candidato final 0.2.1.
- O comando combinado para iniciar uma candidata e encerrar sua árvore de processos foi bloqueado pela revisão automática de segurança antes da execução; não foi repetido por outra via. Portanto não se declara startup físico para o candidato final.
- Instalação limpa, atualização sobre versão anterior, preservação de dados, reinicialização e desinstalação não foram testadas nesta rodada. O PC pessoal de destino permanece fora de alcance.

### Gates ainda pendentes
- IA/runtime local no PC de destino: instalar runtime próprio em porta comprovadamente gerenciada, provisionar modelo, confirmar digest, executar benchmarks estruturados em pt-BR e visão, medir memória/latência e testar indisponibilidade/recuperação.
- Hardware do PC pessoal: ciclo completo de instalação, primeira configuração, reinicialização, atualização, preservação de dados, backup/restauração e desinstalação.
- OLX, Marketplace, WhatsApp e Telegram: autenticação e homologação com contas e produto verdadeiros, autorização pertinente e confirmação independente; nenhuma publicação, mensagem a comprador ou venda foi realizada.
- SDKs opcionais recusados nas rodadas anteriores continuam bloqueados até auditoria atualizada, execução original e teste integrado. Nenhum pacote opcional reprovado foi habilitado.
- Diagnóstico pode fazer sondagens de status somente leitura no loopback (por exemplo, GET `/v1/models` e `/api/version`); não envia prompt/imagem nem executa pull por essas sondagens.
- A janela TOCTOU de substituição do listener foi fechada para os principais pedidos Node: a prova de PID consulta a linha do lado servidor do 4-tuple já estabelecido, e o mesmo socket verificado é entregue ao agente HTTP antes do envio de headers/corpo. A prova foi exercitada em uma conexão loopback efêmera entre dois processos distintos; nenhum teste consultou a porta 11434 alheia. GETs de diagnóstico continuam somente leitura. Um processo Ollama comprometido que transferisse deliberadamente o socket já aceito exigiria isolamento adicional; não foi observado nem homologado.

## Transporte Ollama atestado por conexão e revisão da candidata (24/11/2026)

### Correção
- Adicionados `src/runtime/windows-tcp-owner.js` e `src/runtime/managed-http.js`. O primeiro confere, via tabela TCP do Windows, o PID e o 4-tuple da conexão estabelecida. O segundo cria conexão loopback, espera essa confirmação e só então chama o callback assíncrono de `http.Agent.createConnection` com o mesmo socket; assim o pedido HTTP não escreve dados antes da verificação.
- Inventário, download de modelo, chat e visão no endpoint Ollama padrão usam esse transporte. O caminho de modelo comprador sem aprovação retorna ao modo determinístico. Requests têm teto de 12 MiB, headers 16 KiB e respostas possuem limites por rota; redirecionamentos e compressão são rejeitados.
- Os observers Stagehand/Midscene/Browser Use/Skyvern ainda usam clientes HTTP próprios. Eles agora exigem um broker local explícito em porta diferente da 11434; nenhum broker foi implementado ou configurado, então o aplicativo os mantém bloqueados.

### Evidências
- Teste de integração no Windows com porta loopback efêmera: a tabela TCP mostrou o PID correto para a ponta servidor e outro PID para o cliente; não acessou 11434.
- Transporte verificado: teste negativo provou que o servidor recebeu zero requisições quando o PID não foi aceito; teste positivo recebeu a requisição somente após a aprovação; limites de bytes também cobertos.
- Testes focados de IA/runtime/provisionamento/observers: 57 concluídos, 56 aprovados e 1 Chromium omitido nessa execução parcial por falta de variável de navegador. O gate integral final abaixo define o resultado oficial.
- Gate integral: 277/277, 0 falhas, 0 cancelados e 0 ignorados, 79 arquivos. Log: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-final-0.2.1-verified-socket-final-20261124\test-homologation.log`.
- Python: 3/3. Sidecar 0.2.1 em staging: página e health HTTP 200; `version: 0.2.1`, `draft-only`, live publishing false.

### Candidata reconstruída
- `releases/Desapega-Setup-0.2.1-candidate-20261124-verified-socket.exe`, 38.027.629 bytes, SHA-256 `434C94D61A8D8D2523F0E59E638C6344464885131B673D04616BF0DCFF531E7E`, Authenticode `NotSigned`.
- 7-Zip 26.02 testou e extraiu 2.491 arquivos. O app extraído declara FileVersion/ProductVersion 0.2.1; `sidecar/server.mjs` SHA-256 `F70F00E4EC00B1443B9BCC8E2CF602C50EA75DC16444F4EF2A661694B51C2FC6`.
- A candidata não foi iniciada nem instalada. A revisão automática de segurança havia bloqueado uma ação combinada de abrir o app e encerrar a árvore de processos; não contornei nem repeti essa ação. Continua pendente o ciclo completo em máquina de destino.

### PC de destino e gates externos
- Remote Desktop Commander confirmou `DESKTOP-8SJUC89` offline, última vez visto há 18 horas; apenas `SERVIDOR` está online nesta conta. Outro perfil conectado não tem dispositivos. Não houve sincronização, instalação ou acesso a dados pessoais no PC de destino.
- Ollama em 11434 neste servidor pertence a outra conta Windows e não foi alterado nem usado para inferência/download.
- Continua sem homologação de modelo local no PC pessoal, operação real de OLX/Facebook/WhatsApp/Telegram e instalação/atualização/recuperação/desinstalação da candidata final.

## Estado atual das ferramentas

| Ferramenta/capacidade | Estado da integração | Evidência observada | Aprovação de uso |
|---|---|---|---|
| Playwright + Chromium | Integrados ao motor principal | Chromium 1255 real em testes /lab; regressão integral 277/277 | Laboratório controlado; não comprova uso comercial |
| Win32 exact controls | Integrado ao seletor de diálogo nativo | Diálogo Chromium real e upload de fixtures em Windows; executor win32-exact-controls | Laboratório controlado |
| FlaUI 5.0.0 | Helper compilado; validação de janela/controles e ações Win32 exatas | Helper isolado, hash verificado e executor flaui-win32-exact-controls nos testes | Laboratório controlado |
| Ollama 0.40.8 gerenciado | Runtime e transporte por conexão integrados no código | PID verificado em listener; PID server-side testado em conexão loopback efêmera; nenhum modelo real homologado | Não aprovado para inferência em produção; aguardando PC de destino e benchmark real |
| LM Studio | Provider local contemplado no roteador | Código e testes/fixtures; nenhum servidor real ou hardware de destino homologado | Não aprovado para dados reais |
| llama.cpp | Provider local opcional contemplado no roteador | Código e testes/fixtures; nenhum runtime real homologado | Não aprovado para dados reais |
| Qwen3:4B | Avaliado anteriormente em benchmark de runtime local | 0/5 no host; não promovido | Bloqueado |
| Qwen3.5:2B | Manifesto/digest conferidos anteriormente; provisionamento não concluiu benchmark | Falha de runtime/benchmark; sem promoção | Bloqueado até novo teste em runtime próprio |
| Gemma e outros modelos | Não homologados nesta rodada | Sem benchmark estrutural e de visão em hardware de destino | Não aprovados |
| Marketplace Lister MCP | Upstream fixado e plugin instalado em isolamento | Auditoria, build e chamada com fotos sintéticas registrados na rodada de transferência | Laboratório; sem criação de anúncio real |
| BrowserLearn MCP | Integrado ao catálogo de ferramentas e testado em isolamento | Instalação auditada e chamada original de listagem de workflows registrada | Laboratório; sem login ou ação comercial |
| Stagehand | Código opcional presente; não habilitado | Versões/compatibilidade anteriores bloqueadas; transporte SDK não recebe atestação por socket | Bloqueado até auditoria/SDK e broker verificável |
| Midscene | Código opcional presente; não habilitado | Versões/compatibilidade anteriores bloqueadas; transporte SDK não recebe atestação por socket | Bloqueado até auditoria/SDK e broker verificável |
| Browser Use | Worker Python opcional presente; não habilitado | pip-audit anterior encontrou 98 vulnerabilidades em seis dependências | Bloqueado |
| Skyvern | Worker Python opcional presente; não habilitado | Instalação/auditoria anterior não terminou | Bloqueado |
| Puppeteer | Não integrado ao runtime | Playwright cobre os fluxos de navegador atuais; nenhum adaptador Puppeteer foi homologado | Não adotado |
| Playwright MCP | Não integrado ao runtime | Sem adaptador ou teste original neste checkout | Não adotado |
| agent-browser | Não integrado ao runtime | Sem adaptador ou teste original neste checkout | Não adotado |
| WhatsApp / Baileys | Integração e máquina de estados no código | Testes automatizados; sem pareamento de celular real nesta rodada | Não aprovado para atendimento comercial real |
| Telegram Bot | Provider opcional no código, desabilitado por padrão | Testes automatizados; sem token ou conta de bot real | Não homologado |
| OLX / Facebook Marketplace | Adaptadores e preparação de rascunho disponíveis | Operações ao vivo permanecem bloqueadas; sem contas/produto real | Bloqueado para publicação e atendimento ao vivo |
| Tauri v2 + NSIS | App e instalador candidatos integrados | Compilação MSVC/NSIS, 7-Zip, sidecar isolado; uma candidata anterior abriu; a atual não foi iniciada | Candidata local unsigned; não é release |
| n8n / Docker | Não são dependências do produto | Nenhum servidor obrigatório instalado ou fluxo exigido | Não necessários para o uso previsto |

## Revalidação final da Parte 2 e pacote sales-final (24/11/2026)

- Regressão integral após as correções comerciais: 285/285, 0 falhas, 0 cancelados e 0 ignorados, 79 arquivos. Log: %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/codex-final-0.2.1-sales-approval-final2-20261124/test-homologation.log.
- Testes focados de store/aprovações/notificações/API: 15/15. Cobrem sale HTTP 409 durante resposta running, resposta awaiting_verification, outbox/proposta sending, cancelamento de alerta pendente, resultado de update-listing obsoleto após venda e ofertas simultâneas em OLX/Facebook vinculadas a conversas separadas.
- Sidecar sales-final responde página e health HTTP 200, version 0.2.1, draft-only, live=false; bundle contém os guards de venda, outbox e reconciliação.
- Instalador candidato: releases/Desapega-Setup-0.2.1-candidate-20261124-sales-final.exe, 38.033.415 bytes, SHA-256 8385FF42E1079360CAA5344098725FA0AF6E9BA3940472D9712E9726D17368C9, Authenticode NotSigned. Teste e extração 7-Zip íntegros (2.491 arquivos), FileVersion/ProductVersion 0.2.1, sidecar SHA-256 D3D54CF1384B7B7E8CDC115C1F0A5BD45DDC23627CFFD1DB29A87A1714E50E6E; asset do painel index-BqUaW3JJ.js inclui a mensagem de broker ausente.
- O candidato sales-final não foi iniciado nem instalado. A revisão automática de segurança bloqueou anteriormente a chamada composta de iniciar o app e encerrar a árvore de processos; não contornei nem repeti.
- DESKTOP-8SJUC89 permanece offline na última checagem remota (visto há 20 horas). Não sincronizei branch, não transferi bancos/sessões e não executei ação em conta real.
- O proprietário recebeu uma pergunta pendente sobre reserva única após aceitar uma proposta e prazo de expiração (sugestão de 24 horas). Nenhuma reserva ou TTL foi implementada sem essa decisão. A expiração atual é acionada somente pela venda confirmada.
- Nenhuma publicação, conversa com comprador, pagamento ou venda real foi realizada. A IA local não foi homologada em hardware de destino; o Ollama de outra conta em 11434 no servidor não foi tocado.

## Correção do build e candidata final 0.2.1 (24/11/2026)

- Uma revisão independente encontrou que o script NSIS antigo escolhia o primeiro `*-setup.exe` encontrado. O Tauri já havia gerado `Desapega_0.2.1_x64-setup.exe`, mas o script copiou um pacote antigo 0.2.0. O script agora procura o nome exato derivado de `tauri.conf.json` e confere `ProductVersion` antes da cópia.
- Candidata final: `releases/Desapega-Setup-0.2.1-candidate-20261124-verified.exe`, 38.030.374 bytes, SHA-256 `572D0A66647EB441138A57043128A4CD690E897CFAB1CFD6B2EE0D44BE59560D`, Authenticode `NotSigned`.
- 7-Zip 26.02: teste e extração íntegros, 2.491 arquivos. O executável extraído declara FileVersion e ProductVersion `0.2.1`; o sidecar extraído tem SHA-256 `B7644E61A08106AF009026110E666840E461D8319C3EBF606A19CD85BBB13BDF`.
- Sidecar 0.2.1 construído em staging e iniciado apenas com dados QA isolados: página HTTP 200, health HTTP 200, resposta `version: 0.2.1`, `mode: draft-only`, live publishing false. Processo encerrado e porta de teste liberada.
- Suíte após alinhar a versão e corrigir o teste de Chromium: 269/269, zero falhas/cancelamentos/ignorados, 79 arquivos. Log: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-final-0.2.1-final-20261124\test-homologation.log`.
- O comando bloqueado pela revisão automática de segurança não foi repetido; assim, não há inicialização física deste NSIS no Windows. A verificação do sidecar e a extração são evidências distintas e não equivalem ao ciclo de instalação.

## Marco de transporte Ollama por conexão atestada (24/11/2026; supersedido pela seção sales-final)

Esta seção registra um marco anterior; use a atualização sales-final no fim do arquivo para o estado corrente.

- Os pedidos Node de inventário, pull, chat e visão conectam a 127.0.0.1:11434, leem a linha TCP do lado servidor para o 4-tuple estabelecido, exigem o PID do runtime gerenciado e só então entregam o mesmo socket ao agente HTTP. O helper não envia headers/corpo antes da confirmação. Redirects e compressão são recusados; requests têm teto de 12 MiB e as respostas têm limites por rota.
- O verificador foi provado com duas conexões loopback efêmeras em processos distintos: PID servidor aprovado e PID cliente rejeitado. O transporte HTTP também foi testado em servidor sintético: validação negativa produziu zero requests; validação positiva enviou pelo socket validado; limites de request/response foram exercitados.
- Medição sintética em 12 GETs verificados, sem uso da porta 11434: p50 93,39 ms, p95 109,33 ms, máximo 109,33 ms; RSS do processo aumentou cerca de 15,98 MB durante a medição. Isso mede o custo do processo/helper local, não latência de inferência Ollama.
- Stagehand/Midscene/Browser Use/Skyvern permanecem bloqueados no aplicativo porque ainda não existe broker local verificável para seus clientes HTTP independentes. Seus workers passam a exigir endpoint proxy local em porta diferente de 11434; os testes de SDK usam stubs.
- Gate integral final depois da atualização do painel de observadores e do limite explícito de header HTTP: node scripts/test-phase1.mjs --full passou 277/277, 0 falhas, 0 cancelados e 0 ignorados, 79 arquivos. Log: %LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-final-0.2.1-final-locked-headers-20261124\test-homologation.log. Python: 3/3. Rust da biblioteca: 3/3 em execução anterior, sem mudança de código Rust nesta rodada.
- Sidecar final da atualização de interface e transporte, iniciado com dataDir QA: / e /api/health HTTP 200, version=0.2.1, draft-only, live publishing false. SHA-256 do server.mjs: EC0AF5366B2D89033E698887F68D9FE458D44CF812CB9D8A1DE8AC4A9C1BA1C3. O asset extraído é index-BqUaW3JJ.js e contém os avisos de broker ausente.
- NSIS final: releases/Desapega-Setup-0.2.1-candidate-20261124-final-ui.exe, 38.033.723 bytes, SHA-256 BA6939891F5C1B194DC5BF57910002F522F0D836E67472958168994A29ED11C2, Authenticode NotSigned; 7-Zip 26.02 validou e extraiu 2.491 arquivos, app versão 0.2.1, sidecar e mensagem de bloqueio conferidos.
- DESKTOP-8SJUC89 continua offline (última conexão remota há 21 horas na checagem mais recente). Não houve sincronização, instalação, início do app candidato atual, operação com conta real ou acesso a dados pessoais. A revisão automática que bloqueou a tentativa composta de iniciar o app e encerrar sua árvore de processos não foi contornada ou repetida.
- Os GETs de diagnóstico continuam status-only. Não executam prompt, imagem ou pull no serviço Ollama pertencente à outra conta Windows.

## Atualização posterior — aceite, venda e NSIS sales-final (24/11/2026)

- Auditoria de contexto da Parte 2 e revisão independente identificaram: envio em andamento durante confirmação de venda; resultado de update-listing obsoleto aplicado durante reconciliação; aviso de proposta pendente após decisão; e falta de cobertura de ofertas concorrentes entre canais.
- Correções: confirmação de venda retorna conflito sem mutar estoque se reply-buyer estiver running/awaiting_verification ou se o aviso de uma proposta estiver sending; a API responde 409 e o comando móvel explica que precisa aguardar. Aprovação/rejeição cancela outbox pending; a entrega revalida a aprovação. Resultados de disponibilidade são rechecados após a chamada externa e antes de atualizar estado local; reconciliação de jobs obsoletos não re-enfileira mutação antiga.
- Teste SQLite QA reproduz a venda durante reply-buyer e uma resposta incerta; outro reproduz venda durante update-listing e confirma que a revisão antiga não altera o status local. Outro cria ofertas OLX/Facebook concorrentes e verifica associação distinta de conversa, produto, plataforma, mensagem e resposta autorizada.
- Testes focados de store, aprovação, notificação e API passaram 15/15. Gate integral final: 285/285, 0 falhas, 0 cancelados, 0 ignorados, 79 arquivos. Log: %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/codex-final-0.2.1-sales-approval-final2-20261124/test-homologation.log.
- Sidecar sales-final: bundle contém guards de seller_notification_in_progress, buyer_reply_in_progress e update-listing-superseded; health respondeu 200 com version 0.2.1, draft-only e live=false.
- Candidata NSIS: releases/Desapega-Setup-0.2.1-candidate-20261124-sales-final.exe, 38.033.415 bytes, SHA-256 8385FF42E1079360CAA5344098725FA0AF6E9BA3940472D9712E9726D17368C9, Authenticode NotSigned. 7-Zip 26.02 testou e extraiu 2.491 arquivos; app FileVersion/ProductVersion 0.2.1; sidecar hash D3D54CF1384B7B7E8CDC115C1F0A5BD45DDC23627CFFD1DB29A87A1714E50E6E; asset do painel index-BqUaW3JJ.js.
- Política comercial ainda precisa da resposta do proprietário: uma proposta aceita reserva o aparelho para um comprador? Qual é o prazo antes de expirar? A pergunta sugere uma reserva única por produto durante 24 horas; não codifiquei isso sem decisão. Hoje propostas pendentes expiram quando a venda é confirmada, sem TTL temporal.
- O PC DESKTOP-8SJUC89 continua offline na checagem remota mais recente. O candidato não foi iniciado nem instalado; nenhuma conta real, conversa, publicação, pagamento ou venda foi usada.

## Correção de convergência tardia e candidata NSIS atual (24/11/2026)

- Revisão independente confirmou um cenário de convergência: o job antigo pode ficar `awaiting_verification`, a venda pode concluir o novo job de disponibilidade e, depois, uma consulta somente leitura pode encontrar externamente o estado antigo. O worker agora conclui o job obsoleto e reavalia a intenção vigente na mesma transação; cria uma revisão corretiva somente quando o job atual está terminal e o estado confirmado antigo difere da intenção atual. Jobs atuais `queued`, `running` ou `awaiting_verification` já cobrem a correção; `needs_attention`/`needs_teaching` permanecem para intervenção. O teste primeiro falhou contra a versão anterior e passou após a mudança.
- `node --test tests/phase2-store-flow.test.js`: 8/8. Regressão integral `node scripts/test-phase1.mjs --full`: 286/286, 0 falhas, 0 cancelados, 0 ignorados, 79 arquivos. Log: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-stale-reconcile-gate2-20261124\test-homologation.log`.
- Complementos da mesma rodada: Python 3.11.9, `tests/optional_python_observers_test.py` 3/3; Rust/MSVC, `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib` 3/3; build Vite 6.4.6 aprovado; diálogo nativo real em Chromium Playwright 1255 e helper FlaUI 5.0.0 atual, 2/2.
- O primeiro gate integral nesta mudança encontrou a helper FlaUI antiga retornando executor `flaui`; o teste exige o executor da implementação atual (`flaui-win32-exact-controls`). Recompilei `integrations/flaui/Program.cs` isoladamente com .NET SDK 10.0.301/FlaUI.UIA3 5.0.0, sem enfraquecer o teste. Manifesto e artefato conferidos: SHA-256 `3B6C264DC7BFEA10D8D275B01FAECE65FDC2E4B5F5EADAC1D588333642DD7467`. O helper anterior foi preservado em `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\flaui`.
- Frontend React/Vite e sidecar foram reconstruídos. Para preservar o sidecar gerado anterior, ele foi movido, sem exclusão, para `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\sidecar-pre-stale-reconcile-20261124`; o frontend `dist` anterior também está preservado em `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\frontend-dist-pre-stale-reconcile-20261124`.
- Sidecar staged e sidecar extraído da NSIS foram iniciados com bancos QA isolados, publicação ao vivo desligada, workers e restauração automática desativados: `/` e `/api/health` responderam HTTP 200; `version=0.2.1`, `mode=draft-only`. Isto não equivale a instalar ou iniciar a interface Tauri.
- Candidata atual: `releases/Desapega-Setup-0.2.1-candidate-20261124-stale-reconcile.exe`, 38.030.874 bytes, SHA-256 `4C79D28FFC7C539E62B5EFB0708D1564303FEF9BCB15C0009B42EAE15477F3CF`, Authenticode `NotSigned`. 7-Zip 26.02 testou e extraiu 2.491 arquivos; `FileVersion`/`ProductVersion` `0.2.1`. Sidecar extraído `server.mjs` SHA-256 `9AC2365B011D1F14F535CFB9F2D683370231549D7A34BC7289AF01FDBDB07D8C`, com a correção incluída; asset frontend `index-BqUaW3JJ.js`. Log do build: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\installer-stale-reconcile-20261124\build.log`.
- A interface deste instalador não foi iniciada/instalada; não há prova de instalação limpa, atualização, preservação/restauração de dados ou desinstalação. O teste ao sidecar extraído é restrito ao health local e ao modo draft-only. A revisão automática de segurança havia bloqueado uma chamada composta anterior para iniciar o app e encerrar a árvore de processos; não repeti essa ação.
- Checagem remota nesta rodada: a conta Desktop Commander com dispositivos listou `SERVIDOR` online e `DESKTOP-8SJUC89` offline, visto há 22 horas; a segunda conta não tem dispositivos conectados. Não houve sincronização, acesso a dados pessoais, transferência de sessões nem ações reais em marketplace ou canais de mensagem.
- Decisão comercial pendente: reserva única após aceite de proposta e prazo de expiração continuam sem resposta; nenhum TTL/reserva foi implementado. IA local não está homologada no hardware de destino; observers sem broker verificável permanecem bloqueados; Gates B e C e instalação no PC pessoal continuam pendentes.
