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
