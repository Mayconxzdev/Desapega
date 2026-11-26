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
| [Midscene](https://github.com/web-infra-dev/midscene) | visão, localização, planejamento e cache | 1.18.2 com pendências de auditoria de dependências; pode ser avaliado e habilitado após saneamento de dependências e qualificação |
| [Browser Use](https://github.com/browser-use/browser-use) | planejamento de subtarefas e observações | 1.0.8 instalado em QA com pendências de auditoria/Pillow; pode ser utilizado em modo experimental ou integrado após resolução de dependências e qualificação |
| [Skyvern](https://github.com/Skyvern-AI/skyvern) | planejamento de workflows, compilação/cache como referência | 1.0.58 tentativa QA, resultado não confirmado; pode ser qualificado e avaliado conforme maturidade |
| [FlaUI](https://github.com/FlaUI/FlaUI) | UIA nativa do Windows | integrado/testado fisicamente, distribuição a validar |
| Win32 UI Automation | controles nativos com identidade verificada | integrado/testado; complementar File Chooser |
| [Puppeteer Replay](https://github.com/puppeteer/replay) | referência de representação/replay | interoperabilidade JSON integrada no `UniversalSkillCompiler` (`puppeteer-replay` export/import para Skill IR v2) |
| Desapega Companion WebExtension MV3 + Native Messaging | extensão própria (Chrome, Edge, Firefox) + host stdio 4-byte | implementada em `extensions/desapega-companion/`, `src/integrations/native-messaging-host.mjs` e `src/integrations/extension-bridge.js` (`dependencyGroup: browser-extension-native`); ver auditoria expandida em [`qa-audit/ECOSYSTEM_EXPANSION_AUDIT.md`](../qa-audit/ECOSYSTEM_EXPANSION_AUDIT.md) |
| [Playwright CLI](https://github.com/microsoft/playwright-cli), [MCP](https://github.com/microsoft/playwright-mcp) | diagnóstico, desenvolvimento e integração com agentes | ferramentas complementares opcionais; podem ser utilizadas quando úteis sem exigir MCP no fluxo rotineiro do vendedor |
| [Browser Harness](https://github.com/browser-use/browser-harness) | infraestrutura do Browser Use | pode ser avaliado em conjunto com Browser Use ou em cenários compatíveis, verificando versão, acoplamento e complementaridade |

Verificações upstream: [Playwright actionability](https://playwright.dev/docs/actionability), [locators](https://playwright.dev/docs/locators), [codegen](https://playwright.dev/docs/codegen), [Stagehand v4 modelos](https://github.com/browserbase/stagehand/blob/main/packages/docs/v4/configuration/models.mdx), [browser](https://github.com/browserbase/stagehand/blob/main/packages/docs/v4/configuration/browser.mdx), [Agent Browser](https://github.com/vercel-labs/agent-browser), [Midscene caching](https://www.midscenejs.com/caching), [Skyvern code caching](https://github.com/Skyvern-AI/skyvern/blob/main/docs/developers/features/code-caching.mdx). Cache de fornecedor não substitui IR independente. Stagehand v4 não deve ser confundido com v3; checar APIs reais. Compartilham dependências Chromium/CDP; falhas comuns exigem tratamento comum.

## 2. Aprendizado e demonstração

| Projeto | Aplicação |
|---|---|
| [BrowserLearn](https://github.com/droidmaximus/browserlearn) | demonstração → workflow parametrizado, export Playwright/Stagehand; MCP testado isoladamente; incorporar à memória/IR sem obrigar demonstração humana |
| [OpenAdapt](https://github.com/OpenAdaptAI/OpenAdapt) / [docs](https://docs.openadapt.ai/) | compilação de execução verificada e seleção de camada estrutural/visual; referência e avaliação de componentes |
| [rrweb](https://github.com/rrweb-io/rrweb) | gravação, diagnóstico e replay de sessão em complemento aos executores de automação, com redação de dados privados |
| [UI.Vision RPA](https://github.com/A9T9/RPA) | referência de automação visual e macros; pode ser avaliado em cenários onde macros visuais agreguem valor complementar |
| [Playwright Codegen](https://playwright.dev/docs/codegen) | descoberta de locators e gravação em desenvolvimento |
| Teach Studio | nosso componente atual; integrar ao IR/versionamento |
| [Agent Workflow Memory, ICML 2025](https://proceedings.mlr.press/v267/wang25bx.html) | fundamento científico para extrair procedimentos reutilizáveis de experiências |

O Skyvern documenta cache de scripts com recuperação quando páginas mudam; Midscene documenta cache de planos e localização; OpenAdapt descreve compilação de demonstração em programa com verificações; BrowserLearn exporta workflows. Nossa proposta combina esses princípios com qualificação e fronteiras próprias. Não presumir que o Desapega já possui o recurso por citar upstream.

## 3. Referências específicas de marketplace

| Projeto | Aproveitamento possível |
|---|---|
| [Marketplace Lister MCP](https://github.com/noobsplzwin/marketplace-lister-mcp) | organização de mídia e modelo de anúncio; MCP testado em laboratório; pode ser aproveitado mantendo publicação sob governança e validação do núcleo |
| [Sell Hub](https://github.com/Stathsh/sell-hub-public) | inventário e inbox multicanal; referência anterior, compatibilidade BR não verificada |
| [Facebook Marketplace AI Auto Reply](https://github.com/Scratchycarl/Facebook-Marketplace-AI-Auto-Reply) | modelo de atendimento; revisar fatos e limites |
| [facebook-mcp](https://github.com/opsec-bot/facebook-mcp) | referência anterior de operações/contexto; validar existência/versão e licença antes de uso |
| [olx-bot](https://github.com/LimaBrunno/olx-bot) | referência anterior de negociação; não homologado |
| MobileShop, FBOT, marketplace-skills | referências históricas; identificação exata, licença e funcionamento não reconfirmados |

Projetos externos e ferramentas open source podem ser avaliados e aproveitados amplamente quanto a padrões de interface, organização de mídia, atendimento e adaptadores, preservando requisitos de segurança, privacidade, autorização, proteção de credenciais e limites das plataformas. Adaptadores browser-first próprios preservam as regras comerciais, enquanto APIs da OLX ou outras integrações compatíveis podem atuar de forma complementar conforme a necessidade. A compatibilidade com contas brasileiras pessoais deve ser validada caso a caso.

## 4. Orquestração, canais, runtime

| Projeto | Papel |
|---|---|
| [Nod](https://github.com/n8n-io/nod), [OpenClaw](https://github.com/openclaw/openclaw), [OpenCLI](https://github.com/jackwener/opencli) | referências de agente pessoal, gateway, ferramentas e adaptadores; podem ser avaliados para integração seletiva ou composição modular quando oferecerem vantagens claras frente ao núcleo local |
| [Temporal](https://github.com/temporalio/temporal) | referência de execução durável; pode ser avaliado em cenários distribuídos ou de maior escala, sem constituir infraestrutura obrigatória no modo local-first |
| [Baileys](https://github.com/WhiskeySockets/Baileys) | canal WhatsApp Web com sessão própria; pode ser operado individualmente ou avaliado frente a alternativas compatíveis, coordenando sessões para evitar conflitos |
| [Telegram Bot API](https://core.telegram.org/bots/api) | alternativa ou complemento oficial com bot configurado e chat autorizado |
| [whatsmeow](https://github.com/tulir/whatsmeow), [whatsapp-web.js](https://github.com/pedroslopez/whatsapp-web.js), [WPPConnect](https://github.com/wppconnect-team/wppconnect) | alternativas técnicas válidas para o canal WhatsApp, podendo ser avaliadas conforme estabilidade, desempenho e compatibilidade, mantendo coordenação de sessão |
| [Ollama](https://github.com/ollama/ollama), [LM Studio](https://lmstudio.ai), [llama.cpp](https://github.com/ggml-org/llama.cpp) | runtimes de IA locais intercambiáveis, selecionáveis por benchmark, compatibilidade, licenciamento e perfil de hardware |
| Node.js 22, SQLite, React, Vite, Tauri, WebView2, NSIS, DPAPI | base atual de referência; WebView2/DPAPI são componentes Microsoft (distinguir licenciamento proprietário de OSS) |

Conceitos de arquitetura: [Transactional Outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html), [SQLite WAL](https://sqlite.org/wal.html), [Bulkhead](https://learn.microsoft.com/azure/architecture/patterns/bulkhead), [Competing Consumers](https://learn.microsoft.com/en-us/azure/architecture/patterns/competing-consumers), [Circuit Breaker](https://learn.microsoft.com/azure/architecture/patterns/circuit-breaker). Esses padrões podem ser aplicados diretamente no núcleo local e também permitem avaliar serviços gerenciados ou orquestradores externos (como Temporal ou provedores em nuvem) quando o cenário justificar, sem obrigação de adoção.

## 5. Skills de desenvolvimento e QA

Descoberta: [vercel-labs/skills](https://github.com/vercel-labs/skills), [skills.sh](https://skills.sh). Referências úteis incluem [obra/superpowers](https://github.com/obra/superpowers) (systematic-debugging, TDD, verification-before-completion), [anthropics/skills](https://github.com/anthropics/skills) (webapp-testing), [naodeng/awesome-qa-skills](https://github.com/naodeng/awesome-qa-skills) (idempotência, failover, transição de estado e erros), [getsentry/skills](https://github.com/getsentry/skills) e [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), além de outras skills compatíveis que agreguem valor. Confirmar nomes e origem antes de instalar. Skills orientam desenvolvimento, sem substituir prova de execução comercial, e devem complementar — sem contradizer — o `AGENTS.md` e a especificação mestre.

## 6. Inventário histórico completo

[Índice de pesquisas anteriores](PESQUISAS_HISTORICAS.csv) contém os nomes e URLs do catálogo de 23/11. Funciona como inventário bibliográfico de consulta para futuras avaliações técnicas, sem impor instalação automática nem exclusão definitiva. Os registros originais com versões, licenças, testes, avaliações e limitações foram preservados no backup externo. Quando o URL não foi encontrado, manter N/A sem inventar. Decisões anteriores de adoção ou descarte podem ser revistas mediante verificação atualizada da fonte, licença e compatibilidade.

## 7. Qualificação de qualquer integração

Fixar versão, origem e licença; revisar dependências e lock, auditoria de segurança, instalação isolada, smoke físico, contrato tipado, cancelamento e fechamento de processo, limites de dados, teste de cooperação real, fault injection e evidência por capacidade. Manter evidências reais de instalação e qualificação. Se uma dependência apresentar vulnerabilidade ou incompatibilidade, pesquisar versão/fork legítimo, testar patch upstream compatível e auditar, ou mantê-la em modo experimental/alternativo enquanto uma opção saudável assume a operação. Preservar auditorias e resolução real de conflitos. A habilitação de cada integração orienta-se por utilidade técnica real e qualificação, podendo permanecer opcional ou sob demanda.
