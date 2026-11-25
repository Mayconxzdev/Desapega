# Desapega Hybrid
**Adaptive Cooperative Sales Engine** · Windows local-first

Assistente pessoal para vender celulares usados na OLX Brasil e Facebook Marketplace com contas pessoais gratuitas, a partir de fotos e mensagens naturais via WhatsApp ou Telegram. Navegador como transporte principal. Núcleo cooperativo com execução assíncrona, fallback por causa da falha, memória compartilhada, aprendizado de procedimentos, verificação de resultado e retomada persistente.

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
| [AGENTS.md](AGENTS.md) | instruções obrigatórias para agentes |
| [Consolidação](docs/CONSOLIDACAO.md) | registro da limpeza e preservação histórica |

**Estado:** candidata 0.2.1 em desenvolvimento. Não homologada para operação comercial real. A última regressão integral registrada foi 386/386 (112 arquivos, zero falhas/skips/cancelamentos); inclui identidade cooperativa e requalificação de IA, não é evidência de venda. NSIS QA atual não assinado, extraído e validado em perfil isolado no SERVIDOR (2492/2492 hashes, WebView2 e API draft-only); não é release comercial. Consulte estado e roadmap.

Base existente: Node.js 22, SQLite, React/Vite, Tauri/WebView2, NSIS, Playwright, DPAPI. Desenvolvedores: [CONTRIBUTING.md](CONTRIBUTING.md). Segurança: [SECURITY.md](SECURITY.md). Licenças: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
