# Continuação remota — 25/11/2026

Ambiente: SERVIDOR Windows, HEAD 4b4254407c28a1b2fd72b93f746f6021176c4f4c, branch hybrid-3-resilience, alterações locais preservadas. Node portátil 22.23.5, Chromium real (Playwright), Python 3.12, MSVC. Sem uso de contas reais, credenciais comerciais, produto real ou publicação externa. As 28 somas do manifesto da rodada anterior conferiram. AGENTS, especificação, contratos, catálogo, roadmap, estado, segurança, contribuição, primeiro uso e consolidação relidos; 15 SVGs inspecionados como XML/texto e confrontados com inspeção visual da rodada anterior. Auditoria de código dirigida aos fluxos e dependências afetados, não revisão integral linha por linha.

## Correções comprovadas
- Baseline 343/344 (falha física intermitente: elemento photos ausente após retorno do diálogo). Isolamento do documento QA em aba explícita, URL e load confirmados, sem relaxar leitura física de arquivos. Três retestes consecutivos (6/6) Win32/FlaUI aprovados. A causa específica da intermitência não está demonstrada isoladamente.
- Sessão: upsertAccount preserva session e label quando omitidos; null explícito revoga. Prova local, não prova de duração da sessão de terceiros.
- Backup: allowlist tipada de settings portáveis; recibos monotônicos, rejeição de rollback divergente de vendas, anúncios/efeitos externos e diário de commit. Credenciais e flags de homologação não viajam pelo settings. Destino mantém suas próprias credenciais; contas conectadas marcadas session_unverified, worker/publicação pausados, autorização de homologação removida, setup requer revisão. Skills importadas draft; aprovações pendentes expiradas. Backup contém dados privados comerciais e não deve ser publicado. Não substitui reconciliação externa. TDD 0/3 → foco 29/29.
- Reconcile: reserva persistente por plataforma em awaiting_verification, renovação e fencing da observação, liberação após leitura, recuperação de reserva após reinício exclusivo. TDD 0/3 → foco 26/26. Não é exclusão universal para qualquer consumidor de baixo nível.
- Polling: timer real, inventário ativo, conta/sessão vinculada por ID/digest, autorização antes e após leitura, dedup de slot, cancelamento de leituras obsoletas, cooldown por falha estrutural. Teste E2E pelo servidor e seus timers, sem inserir jobs de inbox, interceptando tráfego: publica, responde, altera preço, encerra e cessa polling quando não há estoque. Foco 6/6.
- Download de release: cache privado vinculado a versão/hash, lease de escritor, ETag forte + If-Range/Range, 206 rigoroso, substituição com 200, limites e SHA-256 integral antes de expor ao extrator. Teste HTTP real local interrompido; 20/20 incluindo ownership/portas. O primeiro ensaio de FileHandle/stream ficou pendente e foi encerrado; corrigido com writes e fechamento explícitos. Teste físico contra GitHub/host oficial retomou com 206 após 114180096 bytes; resultado completo registrado abaixo.
- Cooperação na descoberta: bounded DOM, Testing Library e CDP agora participam do caminho inicial e recompilação da IR em formulário de publicação, apenas leitura local. Identidade fresca obrigatória, conflito válido bloqueia; ausência/timeout de especialista não inventa candidato. Suporta controles sem id/name via aria-label/placeholder restritos e únicos. Teste Chromium nas duas plataformas interceptadas demonstrou contribuição dos três em campo acessível sem ID, ambiguidade bloqueada; publicação completa e readback em variante acessível, aprendizado e rollback focados 5/5. Não implica promoção dos SDKs externos para conta real.
- UI: status de conta a verificar, mensagem de restauração pausada, progresso do arquivo parcial em MiB.

## Evidências de QA
Raiz de logs e artefatos: %LOCALAPPDATA%/Desapega-QA-20261124/qa-local. Gate intermediário 354/354 JS, 105 arquivos, 341277.4129 ms, exit 0, 0 falhas/cancelamentos/skips/TODO; log remote-continuation-gate-20261125.log. Python 3/3 e Rust MSVC 3/3; produção npm audit núcleo/frontend 0/0, git diff --check exit 0. Build atualizado Vite 6.4.6 (1601 módulos), sidecar Node22/Agent Browser0.44.0, smoke localReady=true, commercialReady=false, zero perfis residuais.
- Instalador intermediário QA (antes de download retomável/cooperatividade): installer-remote-continuation-20261125/Desapega_0.2.1_x64-qa.exe, 44502415 bytes, SHA-256 C698D79EA5D0239D3E582922389AE95078C74F5F1D3E3F12CC204DA1B190428B, NotSigned. 7-Zip 26.02 extraiu 2500 arquivos; server.mjs conferiu 108F10CC8504A5197A2ED9FF36DA65925AB2204C54D203B6D8F4B6C405010FDF; smoke do conteúdo extraído passou. Wrapper PowerShell Stop reportou stderr nativo como erro apesar da geração, confirmada por tamanho/hash e extração. Não foi instalado nem promovido a release.
- Gate final e novo NSIS em execução no momento deste registro; números finais acrescentados após confirmação.

## Referências técnicas
SQLite: https://sqlite.org/lang_transaction.html
Range HTTP: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests
Playwright: https://playwright.dev/docs/locators
Ollama release fixada: https://github.com/ollama/ollama/releases/tag/v0.40.8
Tauri Windows installer: https://v2.tauri.app/distribute/windows-installer/
Não houve push/merge/release comercial. SDKs opcionais com auditorias anteriores reprovadas ou inferência não qualificada continuam não promovidos.

## Gate final e distribuição atual
- 358/358 JS, 107 arquivos, 417660.0989 ms, exit 0, 0 falhas, cancelamentos, skips ou TODO; remote-continuation-final-20261125.log. Python/Rust MSVC 3/3 cada, npm audit de produção núcleo/frontend zero achados, diff check exit 0. Gate intermediário não somado ao final.
- Artefato atual: installer-remote-continuation-final-20261125/Desapega_0.2.1_x64-qa.exe, 44499306 bytes; SHA-256 FFA64F79DB41E281D9F4091354724CC87DD9949327EB66557E6345DAEBA713E1, NotSigned. Empacotamento Tauri release x64 MSVC, em staging QA com frontend/sidecar prebuilt; beforeBuildCommand desativado apenas no config de staging para evitar reconstrução. 2500 arquivos extraídos, 184605690 bytes; server.mjs original e extraído SHA-256 531FA8ECFD90A2C6BDF6B2330D27B42DF730248F4BDA7AAE6F0975A44D99380B. Smoke do sidecar extraído: localReady=true, commercialReady=false, zero perfis diagnósticos residuais, exit 0. Log remote-continuation-final-nsis-20261125.log.
- GUI física: primeiro ensaio externo health sem cookie de sessão foi recusado, inspeção CDP não concluiu. Novo ensaio obteve cookie em GET local normal, verificou API draft-only e PID/path do sidecar filho do executável extraído, UIAutomation 61 elementos incluindo Configuração Inicial do Desapega e WebView. Perfil LOCALAPPDATA/APPDATA/WEBVIEW2 isolado, encerramento somente da árvore QA. remote-gui-uia-qa-20261125.log (exit 0). Não testados instalação, upgrade, uninstall no destino.
- Agent Browser 0.44.0 real: snapshot e locator de DOM alterado, rejeição de ambiguidade, ação crítica e operação externa, sem mutação. remote-continuation-agent-browser-20261125.log exit 0. Restrição lab permanece.
- Download físico oficial: primeiro 200 (1582537058 bytes), cancelamento controlado a 114180096, retomada HTTP206 de 114180096, segundo cancelamento a 964804608, terceiro HTTP206 de 964804608. Processo existente 11434 preservado. Resultado final de instalação a acrescentar após prova.

## Matriz de aceitação vigente (escopo desta rodada)
| Gate | Estado e limite |
|---|---|
| A01 | Em progresso: contrato e executores locais comprovados; todos os SDKs ainda não qualificados. |
| A02 | Aprovado em fixture: DOM, Testing Library e CDP convergem sobre campo sem ID no caminho de publicação. |
| A03 | Em progresso: roteamento e fallback locais; especialistas externos ainda não promovidos. |
| A04 | Aprovado em fixture no escopo de duas plataformas: lease de reconciliação, independência e fencing; exclusão universal pendente. |
| A05 | Aprovado em fixture para IR simples/wizard e campos acessíveis. |
| A06 | Aprovado em fixture no escopo dos procedimentos implementados; rollback verificado. |
| A07 | Em progresso: conceitos em duas interfaces interceptadas, generalização arbitrária pendente. |
| A08 | Em progresso: settings portáveis tipados, retenção/segregação; backup comercial continua privado, não equivale a criptografia completa. |
| A09 | Aprovado fisicamente no escopo de download HTTP interrompido/retomado; outros serviços externos pendentes. |
| A10 | Aprovado em fixture no escopo de persistência, reconciliação e restore; crash isolado anterior. |
| A11 | Em progresso: núcleo/frontend auditados, Agent Browser lab físico aprovado; SDKs com auditoria/compatibilidade pendentes não promovidos. |
| A12 | Aprovado em fixture no escopo testado: sem duplicidade observada, inclusive timer e encerramento; sem garantia universal. |
| C01 | Em progresso: entrada natural em fixture; canais reais/QR no destino pendentes. |
| C02 | Em progresso: publicação em Chromium interceptado, sem API; aparelho genuíno e contas reais pendentes. |
| C03 | Em progresso: polling e resposta via timer real em fixture; mensagens reais pendentes. |
| C04 | Em progresso: negociação, decisão humana e fatos parcialmente testados; homologação real e IA pendentes. |
| C05 | Em progresso: preço/disponibilidade em fixture; efeitos reais pendentes. |
| C06 | Em progresso: venda humana, encerramento cruzado e parada de polling em fixture; venda real pendente. |
| D01 | Aprovado fisicamente apenas abertura do setup extraído/QA SERVIDOR; destino Windows limpo/login/QR pendentes. |
| D02 | Aprovado fisicamente no escopo build/extract/hash/GUI; assinatura ausente, instalação/upgrade/uninstall no destino pendentes. |
| D03 | Em progresso: retomada real do runtime; modelo, benchmark e fallback ainda não qualificados. |
| D04 | Aprovado no escopo da regressão e builds atuais; auditoria SDKs externos e homologação completa pendentes. |

Manifesto SHA-256: remote-continuation-source-manifest-20261125.json (26 arquivos alterados/testados, HEAD preservado). Avisos LF/CRLF preexistentes, git diff --check exit 0.

Conferência adicional: 2492/2492 arquivos do sidecar de build presentes no NSIS extraído e com SHA-256 idêntico; 0 divergências. Manifesto remote-continuation-extracted-manifest-20261125.json. Registro oficial confirmou LFM3 1.7B Q4_K_M (1099638680 bytes, digest b36a103fe2f8fbe9df2ceec88b9cfdf842dc04aaabe2b4677d1acf8e16570b5d) e Qwen3.5 0.8B (1322069277 bytes, digest de63045f29755d4721c09d54c9b45c2dadb644f4fd7d604d4cac90d96049971c). Manifesto não é download nem benchmark.

Download integral oficial atingiu 1582537058 bytes em três conexões. SHA-256 independente do arquivo preservado: 04D1D43AC62C2DEB0393307BB49FED7CAF6B192DE41BDD497AAA9488089D5552 (igual à release pinada). O limite de tempo de QA expirou durante extração. Limitação adicional descoberta: após o hash integral e exposição ao staging, o cache parcial é removido; cancelamento durante extração pode descartar o arquivo completo. Para este ensaio preservei por hardlink QA o ZIP integral antes do descarte e revalidei o hash; instalação isolada por fluxo de produção com fetcher local de QA, não nova transferência oficial. Não houve mudança de fonte após o gate 358/358; melhoria de recuperação pós-download/extrator fica aberta.

Runtime físico instalado na raiz QA ollama-verified-runtime-20261125 a partir do ZIP oficial preservado/verificado. Fluxo ManagedOllama real, fonte local de QA explicitamente injetada após download oficial integral e hash independente; extração Windows, manifesto completo, processo próprio, 11435, versão 0.40.8 obtida por transporte atestado. Resultado state=ready, owned=true; encerramento próprio, exit 0, 230.91s. Log remote-verified-archive-install-20261125.log. D03 avança no runtime; não equivale a inferência. Dois retestes E2E adicionais, 3/3 + 3/3, exit 0, 129.54s, remote-continuation-repeat-e2e-20261125.log. Gate integral permanece 358/358, não somar retestes sobrepostos.

### Resultado final do provisionamento real do modelo e limpeza (15:25)
AiRouter.provisionModel real, raiz QA ollama-verified-runtime-20261125, modelId lfm3-1.7b, tentativa lfm3:1.7b-q4_K_M, download autorizado somente para QA, runtime previamente verificado. Resultado `state=failed`, `reason=download_failed`, at 2026-11-25T18:24:51.406Z. Não houve inferência nem benchmark; exit 0 do harness significa encerramento controlado, não aprovação. `owned_model_runtime_closed`; confirmação física posterior de portas: somente 11434, PID 42584 preexistente; 11435 e 4177 livres. Log remote-real-model-qa-20261125.log. Modelo, benchmark e Stagehand com IA real permanecem pendentes; runtime físico aprovado. Nenhuma alteração de fonte posterior ao gate integral; documentação atualizada.
