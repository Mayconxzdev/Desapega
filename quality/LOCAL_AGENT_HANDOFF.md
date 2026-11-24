# Desapega — passagem para homologação no PC de destino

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
- O runtime Ollama gerenciado só é considerado proprietário da porta padrão quando o PID do processo filho aparece como listener loopback em TCP/11434. Estados de posse são rechecados; processo externo na porta não é parado, atualizado, usado para inferência ou usado para download.
- O provisionador falha fechado antes de consultar inventário, baixar, executar benchmark ou ativar quando não comprova a posse do runtime. Smoke tests e observers opcionais aplicam o mesmo gate.
- Respostas automáticas a compradores exigem modelo ativo, benchmark aprovado, tag/runtime compatíveis, identidade estrita, digest SHA-256 coincidente com o inventário e validação posterior à inferência; se alguma condição falhar, usa resposta determinística.
- A inferência Ollama padrão e sugestão visual não fazem probing ou envio quando a porta pertence a processo não comprovado. A verificação de status que ainda consulta endpoints é somente leitura.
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
- Há uma janela TOCTOU residual entre verificar o PID do listener e estabelecer a conexão HTTP. Ela pode afetar uma inferência ou uma solicitação POST de pull se o listener for substituído exatamente nesse intervalo. A checagem pós-inferência impede aceitar resposta inconsistente, mas não recolhe o prompt já enviado; ela também não desfaz um pull já solicitado. É necessária mitigação de transporte/isolamento e nova homologação antes de considerar esse caminho completamente fechado.

## Correção do build e candidata final 0.2.1 (24/11/2026)

- Uma revisão independente encontrou que o script NSIS antigo escolhia o primeiro `*-setup.exe` encontrado. O Tauri já havia gerado `Desapega_0.2.1_x64-setup.exe`, mas o script copiou um pacote antigo 0.2.0. O script agora procura o nome exato derivado de `tauri.conf.json` e confere `ProductVersion` antes da cópia.
- Candidata final: `releases/Desapega-Setup-0.2.1-candidate-20261124-verified.exe`, 38.030.374 bytes, SHA-256 `572D0A66647EB441138A57043128A4CD690E897CFAB1CFD6B2EE0D44BE59560D`, Authenticode `NotSigned`.
- 7-Zip 26.02: teste e extração íntegros, 2.491 arquivos. O executável extraído declara FileVersion e ProductVersion `0.2.1`; o sidecar extraído tem SHA-256 `B7644E61A08106AF009026110E666840E461D8319C3EBF606A19CD85BBB13BDF`.
- Sidecar 0.2.1 construído em staging e iniciado apenas com dados QA isolados: página HTTP 200, health HTTP 200, resposta `version: 0.2.1`, `mode: draft-only`, live publishing false. Processo encerrado e porta de teste liberada.
- Suíte após alinhar a versão e corrigir o teste de Chromium: 269/269, zero falhas/cancelamentos/ignorados, 79 arquivos. Log: `%LOCALAPPDATA%\Desapega-QA-20261124\qa-local\codex-final-0.2.1-final-20261124\test-homologation.log`.
- O comando bloqueado pela revisão automática de segurança não foi repetido; assim, não há inicialização física deste NSIS no Windows. A verificação do sidecar e a extração são evidências distintas e não equivalem ao ciclo de instalação.
