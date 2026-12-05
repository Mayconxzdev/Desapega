# Desapega Hybrid
**Adaptive Cooperative Sales Engine** · Windows local-first

Assistente pessoal para vender celulares usados na OLX Brasil e Facebook Marketplace com contas pessoais gratuitas, a partir de fotos e mensagens naturais via WhatsApp ou Telegram. Navegador como transporte principal, podendo ser combinado com APIs e mecanismos complementares conforme a pertinência técnica. Núcleo cooperativo com execução assíncrona, fallback por causa da falha, memória compartilhada, aprendizado de procedimentos, verificação de resultado e retomada persistente.

![Arquitetura-alvo](docs/ilustracoes/03-arquitetura.svg)

## Documentação oficial
| Documento | Finalidade |
|---|---|
| [Especificação mestre](docs/DESAPEGA.md) | objetivo, regras, métodos, jornada e ilustrações |
| [Contratos técnicos](docs/CONTRATOS_E_ARQUITETURA.md) | fronteiras, eventos, IR, scheduler, segurança |
| [Catálogo tecnológico](docs/CATALOGO_TECNOLOGIAS.md) | todas as referências relevantes e papéis |
| [Roadmap e homologação](docs/ROADMAP_E_HOMOLOGACAO.md) | execução, cenários e gates verificáveis |
| [Guia de primeiro uso](docs/PRIMEIRO_USO.md) | instalação e uso pretendido/limitações |
| [Estado atual](IMPLEMENTATION_STATUS.md) | implementação comprovada, limitações e versões |
| [AGENTS.md](AGENTS.md) | diretrizes operacionais para agentes |
| [Consolidação](docs/CONSOLIDACAO.md) | registro da limpeza e preservação histórica |

**Atualização local do PC de casa — 05/12/2026:** branch `desapega-nuvem`, tela simplificada em **Início / Anúncios / Configurações**, comandos de vendedor em **texto e fotos**, busca de anúncios próprios com rota autenticada, integração de vínculo manual e múltiplos provedores cloud gratuitos com fallback restrito ao custo zero. Suíte completa **632/632 testes em 163 arquivos** com zero falha/skip/cancelamento/TODO, Python 3/3, Rust/MSVC 3/3, auditorias de produção 0/0. Candidato NSIS local: `releases/Desapega-Setup-20261205-161040-e8ac2b66-candidate.exe` (SHA256 `D82101482EFAFC89F5DB15F17CDF590FBED9389B51DB35760F8CC618BB4736B1`); extração **2653/2653 hashes** e smoke UI/API/MCP aprovados. Kit para transferência: `releases/Desapega-PC-Casa-20261205-161040-candidato.zip`. A revisão ainda **não foi instalada sobre o app em uso nem homologada comercialmente**. O Companion não tem handshake ativo no navegador pessoal neste PC, e OLX/Facebook precisam de login e testes legítimos por operação; não há garantia de ausência de bloqueios. Registro integral em [estado atual](IMPLEMENTATION_STATUS.md) e [plano mestre](docs/DESAPEGA-V1-EXECUCAO.md). O instalador está **NotSigned**; não desative proteções do Windows.

**Estado anterior em 05/12/2026:** versão **0.2.1 — candidata técnica para Windows x64**, ainda não homologada comercialmente em ambas as plataformas. O baseline `f00d359` passou **609/609 testes em 154 arquivos**, sem falhas/skips/cancelamentos/TODO, com auditorias de produção raiz/frontend 0/0. O CI dessa revisão passou nos quatro jobs (Windows testes/build, Linux e OpenClaw de laboratório). O NSIS local passou em 2.630/2.630 hashes internos e abriu a janela nativa Tauri, com sidecar e banco isolados. A publicação real do Facebook citada no histórico do projeto é **evidência de uma versão anterior**, não prova de que esta revisão consiga publicar/atender/encerrar nas duas contas. OLX e Facebook exigem teste novo em contas legítimas no PC de casa; C01–C06 e A4 continuam pendentes.

**Instalar no PC de casa:** baixe o artefato `desapega-windows-candidate` na execução **bem-sucedida mais recente** em [GitHub Actions](https://github.com/Mayconxzdev/Desapega/actions). Extraia o ZIP com instalador Windows, manifesto SHA-256, verificador, guia e handoff. Confira o hash, execute o NSIS normalmente, autentique suas contas pelo assistente A–G e teste com um aparelho genuíno. Não precisa de Docker, WSL, Node instalado manualmente, Ollama nem modelos pesados. O kit inclui um ativador opcional de Native Messaging por navegador, que exige ID real e consentimento, sem instalar extensões silenciosamente. O agente com Git e GitHub CLI pode executar `scripts/home-agent-prepare.ps1 -Action status`, `-Action sync` e `-Action download` para obter a revisão exata do CI sem apagar alterações locais. Consulte [handoff completo com os comandos do agente local](docs/v1/44-HANDOFF-PC-CASA.md), [plano mestre](docs/DESAPEGA-V1-EXECUCAO.md) e [evidências técnicas](IMPLEMENTATION_STATUS.md). O pacote é **NotSigned**: não desative SmartScreen ou antivírus; verifique origem e integridade.

Base atual de referência: Node.js 22, SQLite, React/Vite, Tauri/WebView2, NSIS, Playwright, DPAPI, WebExtension MV3 (`extensions/desapega-companion/`) + Native Messaging, FlaUI/Win32 UIA, WhatsApp/Telegram/Mobile Companion/Email Intake — extensível com ferramentas e componentes complementares conforme avaliação técnica. Desenvolvedores: [CONTRIBUTING.md](CONTRIBUTING.md). Segurança: [SECURITY.md](SECURITY.md). Licenças: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
