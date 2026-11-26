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

**Estado:** candidata 0.2.1 em desenvolvimento. A última regressão integral registrada foi **433/433** JS em 125 arquivos (zero falhas/skips/cancelamentos, incluindo FlaUI `5.0.0`, fluxo calibrado PT-BR do Facebook Marketplace, CORS/token de extensão WebExtension MV3, Native Messaging host stdio, Mobile Companion, Email Intake e failover multi-transporte em 6 grupos independentes). Publicação real verificada no Facebook Marketplace (`Samsung S25 - Preto`, `https://www.facebook.com/marketplace/item/1012106615280048/`); OLX via Playwright encontrou desafio Cloudflare (`Attention Required! | Cloudflare`), atendida via extensão Desapega Companion no navegador Brave do titular. Consulte estado e roadmap.

Base atual de referência: Node.js 22, SQLite, React/Vite, Tauri/WebView2, NSIS, Playwright, DPAPI, WebExtension MV3 (`extensions/desapega-companion/`) + Native Messaging, FlaUI/Win32 UIA, WhatsApp/Telegram/Mobile Companion/Email Intake — extensível com ferramentas e componentes complementares conforme avaliação técnica. Desenvolvedores: [CONTRIBUTING.md](CONTRIBUTING.md). Segurança: [SECURITY.md](SECURITY.md). Licenças: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
