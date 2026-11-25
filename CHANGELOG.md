# Changelog — Desapega Hybrid

Todas as mudanças relevantes deste repositório são registradas neste arquivo.

## [0.2.1] — candidata de desenvolvimento (24/11/2026; não publicada)

### Segurança e confiabilidade
- Provas de PID do Ollama gerenciado antes de provisionar e também na conexão TCP exata usada por inventário, pull, chat e visão, antes de enviar qualquer header/corpo.
- Inferência para respostas de compradores condicionada a modelo ativo, benchmark aprovado, identidade, digest e inventário verificados.
- Observers opcionais agora exigem um broker verificável para os SDKs Python/Node; permanecem bloqueados sem ele. Fallback determinístico quando não há transporte verificado.
- Limites de 12 MiB para requests, 16 KiB para headers e tetos por rota para respostas do runtime local; rejeição de compressão e redirecionamento no transporte verificado.
- Confirmação de venda bloqueada enquanto há resposta a comprador running/awaiting verification ou notificação de proposta sending; resolução cancela notificações ainda pendentes.
- Resultado verificado de update-listing com revisão antiga não sobrescreve uma intenção posterior de venda/pausa.
- Reconciliação tardia que confirma um efeito antigo após a conclusão da atualização mais recente agenda uma nova revisão para restaurar a intenção atual; não duplica quando há job atual queued/running/awaiting verification.
- Teste concorrente de ofertas OLX/Facebook verifica identidade independente de conversa/proposta; decisão de proposta não reaproveita autorização.
- Diálogo nativo aguarda o processo e o diálogo exatos; executor FlaUI usa controles Win32 exatos e confirma o valor preenchido.
- Gerador de instalador cria nome candidato único, impede sobrescrita, seleciona apenas o pacote NSIS da versão configurada e confere sua versão interna antes de copiar; registra SHA-256/assinatura.
- Corrigido isolamento de ambiente de dados em teste de configuração.
- Teste de recuperação semântica usa o Chromium QA selecionado pelo gate; health e rodapé da UI agora exibem a versão 0.2.1.

### Verificação
- Suíte integral: 286/286, sem falhas, cancelamentos ou ignorados; Python 3/3; `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib`: 3/3 testes da biblioteca Rust; frontend compilado.
- Instalador candidato passou no teste e extração do 7-Zip. O sidecar extraído respondeu HTTP 200 em QA isolado; a candidata não está assinada e a interface Tauri não foi instalada ou inicializada. Não é uma release.
- Sem homologação de IA local no PC de destino ou operações reais de marketplace.

## [0.2.0 / Desapega Hybrid 2.0] — 2026-11-23

### Adicionado
- **Shell Desktop Tauri v2 + NSIS (`src-tauri/`, `scripts/`):** `Desapega-Setup.exe`, ícone na bandeja do sistema, instância única, autostart opcional em `HKCU`, `embedBootstrapper` para WebView2 e CSP endurecida.
- **Assistente React 19 (`frontend/`):** `SetupWizard.jsx` em 7 etapas com estados explícitos em português, polling de QR Code do WhatsApp, botão `"Terminei o login"` e painéis completos.
- **Persistência SQLite v3 & Contratos (`src/store.js`, `src/contracts.js`, `src/worker.js`):** `settings` com `value_type`, tabelas `operations`, `capabilities`, `outbox`, *circuit breaker* e `reconcileAwaitingVerification()`.
- **WhatsApp Provider & Self-Chat (`src/channels/whatsapp-provider.js`, `whatsapp.js`, `src/sales/nlp.js`):** `SingleActiveProviderLock`, `ExclusiveChannelFallback`, suporte a `@lid` no Self-Chat *"Você"* com invocação explícita `"Desapega,"`, proteção `515`/`428`, debounce de fotos e `useSqliteAuthState` criptografado com DPAPI.
- **Motor Híbrido & Teach Studio IR v2 (`src/automation/`, `src/browser/`, `src/provisioner.js`):** `BrowserCapabilityManager`, `.desapega.lock` com `fencingToken`, liberação via `context.on('close')`, bloqueio de `User Data` pessoal, IR v2 com coalescência de `fill` e rollback de versões em SQLite.
- **IA Adaptativa 2026 (`src/ai/model-registry.js`, `src/ai/eval-engine.js`, `src/ai/router.js`):** `ModelRegistry` (catálogo 2026 com proteção para < 8 GB RAM), `EvalEngine` (`GOLDEN_BENCHMARK_DATASET`) e fallback determinístico.
- **Documentação e Matrizes (`docs/`, `quality/`):** guias sem terminal, arquitetura técnica, matrizes CSV de requisitos e ferramentas, e relatórios de homologação/testes.

### Corrigido
- Aliases `encrypt`/`decrypt` em `src/security.js` para compatibilidade DPAPI entre adaptadores e WhatsApp.
- Normalização de `checkSession(null)` e remoção do limite de 15s em `connectAccount()` (`src/platforms/adapters.js`), além de pré-checagem DNS para `facebook.com`.
- Alinhamento de schema de diagnóstico e estados no `SetupWizard.jsx`.
- Remoção de `a[href*="/conta"]` público de `olx.authIndicator` e correção das URLs da OLX em `src/platforms/registry.js`.

## [0.1.0] — Entrega Inicial
- Núcleo HTTP loopback, SQLite v1 (`node:sqlite`), upload de imagens, regras comerciais básicas (`policy.js`), laboratório `/lab` e 18 testes unitários iniciais.
