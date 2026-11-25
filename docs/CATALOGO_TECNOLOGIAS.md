# Catálogo de tecnologias, pesquisas e referências
**Normativo quanto ao papel de cada componente; evidência histórica não implica integração.**

A adoção depende de licença, versão fixa, segurança, compatibilidade, teste real e valor no fluxo. “Referência” não exige instalação. O catálogo preserva os projetos pesquisados sem promover automaticamente todos a dependências. As fontes upstream descrevem capacidades dos próprios projetos, não a maturidade do Desapega. Revisão web: 25/11/2026.

## 1. Execução e especialistas
| Projeto | Papel / cooperação | Estado e direção |
|---|---|---|
| [Playwright](https://github.com/microsoft/playwright) | executor principal, locators, auto-wait, File Chooser, contextos isolados, trace e replay | integrado; alimentar memória e consumir IR |
| [CDP](https://github.com/ChromeDevTools/devtools-protocol) | observação/diagnóstico de Chromium | integrado; fornecer contexto, sem acesso indevido |
| [DOM Testing Library](https://github.com/testing-library/dom-testing-library) | rótulos/roles semânticos | integrado; observação comum |
| [Agent Browser](https://github.com/vercel-labs/agent-browser) | CLI e snapshot de acessibilidade compacto | 0.44.0 empacotado na candidata anterior; lab; qualificar observação e capacidades |
| [Stagehand](https://github.com/browserbase/stagehand) | interpretação e extração semântica, interação tipada quando qualificada | 4.4.0 instalado em QA, broker local e smoke físico com inferência sintética; falta IA real |
| [Midscene](https://github.com/web-infra-dev/midscene) | visão, localização, planejamento e cache | 1.18.2 auditoria reprovada; resolver dependências e qualificar |
| [Browser Use](https://github.com/browser-use/browser-use) | planejamento de subtarefas e observações | 1.0.8 instalado em QA, audit reprovado; compatibilidade com Pillow pendente |
| [Skyvern](https://github.com/Skyvern-AI/skyvern) | planejamento de workflows, compilação/cache como referência | 1.0.58 tentativa QA, resultado não confirmado; qualificar |
| [FlaUI](https://github.com/FlaUI/FlaUI) | UIA nativa do Windows | integrado/testado fisicamente, distribuição a validar |
| Win32 UI Automation | controles nativos com identidade verificada | integrado/testado; complementar File Chooser |
| [Puppeteer Replay](https://github.com/puppeteer/replay) | referência de representação/replay | referência, não duplicar executor |
| [Playwright CLI](https://github.com/microsoft/playwright-cli), [MCP](https://github.com/microsoft/playwright-mcp) | diagnóstico e desenvolvimento | referência; não exigir MCP para vendedor |
| [Browser Harness](https://github.com/browser-use/browser-harness) | infraestrutura do Browser Use | confirmar versão e acoplamento; não duplicar capacidade |

Verificações upstream: [Playwright actionability](https://playwright.dev/docs/actionability), [locators](https://playwright.dev/docs/locators), [codegen](https://playwright.dev/docs/codegen), [Stagehand v4 modelos](https://github.com/browserbase/stagehand/blob/main/packages/docs/v4/configuration/models.mdx), [browser](https://github.com/browserbase/stagehand/blob/main/packages/docs/v4/configuration/browser.mdx), [Agent Browser](https://github.com/vercel-labs/agent-browser), [Midscene caching](https://www.midscenejs.com/caching), [Skyvern code caching](https://github.com/Skyvern-AI/skyvern/blob/main/docs/developers/features/code-caching.mdx). Cache de fornecedor não substitui IR independente. Stagehand v4 não deve ser confundido com v3; checar APIs reais. Compartilham dependências Chromium/CDP; falhas comuns exigem tratamento comum.

## 2. Aprendizado e demonstração
| Projeto | Aplicação |
|---|---|
| [BrowserLearn](https://github.com/droidmaximus/browserlearn) | demonstração → workflow parametrizado, export Playwright/Stagehand; MCP testado isoladamente; incorporar à memória/IR sem obrigar demonstração humana |
| [OpenAdapt](https://github.com/OpenAdaptAI/OpenAdapt) / [docs](https://docs.openadapt.ai/) | compilação de execução verificada e seleção de camada estrutural/visual; referência e avaliação de componentes |
| [rrweb](https://github.com/rrweb-io/rrweb) | gravação/replay para diagnóstico, não executor de vendas; redigir dados privados |
| [UI.Vision RPA](https://github.com/A9T9/RPA) | referência visual/macros, não instalar redundância |
| [Playwright Codegen](https://playwright.dev/docs/codegen) | descoberta de locators e gravação em desenvolvimento |
| Teach Studio | nosso componente atual; integrar ao IR/versionamento |
| [Agent Workflow Memory, ICML 2025](https://proceedings.mlr.press/v267/wang25bx.html) | fundamento científico para extrair procedimentos reutilizáveis de experiências |

O Skyvern documenta cache de scripts com recuperação quando páginas mudam; Midscene documenta cache de planos e localização; OpenAdapt descreve compilação de demonstração em programa com verificações; BrowserLearn exporta workflows. Nossa proposta combina esses princípios com qualificação e fronteiras próprias. Não presumir que o Desapega já possui o recurso por citar upstream.

## 3. Referências específicas de marketplace
| Projeto | Aproveitamento possível |
|---|---|
| [Marketplace Lister MCP](https://github.com/noobsplzwin/marketplace-lister-mcp) | organização de mídia e modelo de anúncio; MCP testado em laboratório; não importar publicação irrestrita |
| [Sell Hub](https://github.com/Stathsh/sell-hub-public) | inventário e inbox multicanal; referência anterior, compatibilidade BR não verificada |
| [Facebook Marketplace AI Auto Reply](https://github.com/Scratchycarl/Facebook-Marketplace-AI-Auto-Reply) | modelo de atendimento; revisar fatos e limites |
| [facebook-mcp](https://github.com/opsec-bot/facebook-mcp) | referência anterior de operações/contexto; validar existência/versão e licença antes de uso |
| [olx-bot](https://github.com/LimaBrunno/olx-bot) | referência anterior de negociação; não homologado |
| MobileShop, FBOT, marketplace-skills | referências históricas; identificação exata, licença e funcionamento não reconfirmados |

Não usar projetos para scraping não pertinente, contorno de restrições, operação em massa, acesso a dados de terceiros ou exposição de credenciais. Adaptadores browser-first próprios preservam as regras comerciais; APIs OLX são complementares, não requisito. Um projeto encontrado no GitHub não comprova funcionamento em conta brasileira pessoal.

## 4. Orquestração, canais, runtime
| Projeto | Papel |
|---|---|
| [Nod](https://github.com/n8n-io/nod), [OpenClaw](https://github.com/openclaw/openclaw), [OpenCLI](https://github.com/jackwener/opencli) | referências de agente pessoal, gateway, ferramentas e adaptadores; não instalar orquestradores concorrentes |
| [Temporal](https://github.com/temporalio/temporal) | referência execução durável, não infraestrutura obrigatória |
| [Baileys](https://github.com/WhiskeySockets/Baileys) | canal WhatsApp Web não oficial, sessão própria; revalidar compatibilidade e regras; evitar dois providers ativos |
| [Telegram Bot API](https://core.telegram.org/bots/api) | alternativa oficial com bot configurado e chat autorizado |
| [whatsmeow](https://github.com/tulir/whatsmeow), [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js), [WPPConnect](https://github.com/wppconnect-team/wppconnect) | referências/alternativas de canal; sem duplicar sessões e processos |
| [Ollama](https://github.com/ollama/ollama), [LM Studio](https://lmstudio.ai), [llama.cpp](https://github.com/ggml-org/llama.cpp) | runtimes de IA; escolher por benchmark e identidade; LM Studio não é integralmente open source |
| Node.js 22, SQLite, React, Vite, Tauri, WebView2, NSIS, DPAPI | base atual; WebView2/DPAPI são componentes Microsoft, não classificar tudo como OSS |

Conceitos de arquitetura: [Transactional Outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [SQLite WAL](https://sqlite.org/wal.html), [Bulkhead](https://learn.microsoft.com/azure/architecture/patterns/bulkhead), [Competing Consumers](https://learn.microsoft.com/en-us/azure/architecture/patterns/competing-consumers), [Circuit Breaker](https://learn.microsoft.com/azure/architecture/patterns/circuit-breaker). Usar conceitos dentro do núcleo local, não instalar AWS/Azure/Temporal por obrigação.

## 5. Skills de desenvolvimento e QA
Descoberta: [vercel-labs/skills](https://github.com/vercel-labs/skills), [skills.sh](https://skills.sh). Priorizar [obra/superpowers](https://github.com/obra/superpowers) (systematic-debugging, TDD, verification-before-completion), [anthropics/skills](https://github.com/anthropics/skills) (webapp-testing), [naodeng/awesome-qa-skills](https://github.com/naodeng/awesome-qa-skills) (idempotência, failover, transição de estado e erros), [getsentry/skills](https://github.com/getsentry/skills), [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills). Confirmar nomes e origem antes de instalar. Skills orientam desenvolvimento, não são prova de execução comercial. Não permitir que instruções de terceiros substituam AGENTS.md ou a especificação mestre.

## 6. Inventário histórico completo
[Índice de pesquisas anteriores](PESQUISAS_HISTORICAS.csv) contém os nomes e URLs do catálogo de 23/11. É inventário bibliográfico, não decisão vigente nem lista para instalar. Os registros originais com versões, licenças, testes, avaliações e limitações foram preservados no backup externo. Quando o URL não foi encontrado, manter N/A, não inventar. As decisões antigas de adotar/descartar foram substituídas pela direção normativa acima; verificar fonte antes de usar.

## 7. Qualificação de qualquer integração
Fixar versão, origem e licença; revisar dependências e lock, auditoria de segurança, instalação isolada, smoke físico, contrato tipado, cancelamento e fechamento de processo, limites de dados, teste de cooperação real, fault injection e evidência por capacidade. Proibir falsa prova de instalação/qualificação. Se uma dependência estiver vulnerável ou incompatível, pesquisar versão/fork legítimo, testar patch upstream compatível e auditar, ou manter indisponível com alternativa saudável. Não remover auditoria, ignorar conflitos ou promover pacote inseguro. Não instalar tudo só para aparecer no painel.
