# Arquitetura — Desapega Hybrid

> Para a especificação técnica detalhada de cada módulo, tabelas e contratos, consulte [`docs/ARQUITETURA_TECNICA.md`](docs/ARQUITETURA_TECNICA.md).

## Visão Geral

```text
+-------------------------------------------------------------------+
|  Windows Desktop Shell (Tauri v2 / Rust - src-tauri/src/lib.rs)   |
|  - Single Instance, System Tray, Autostart HKCU, CSP endurecida   |
|  - Gerencia ciclo de vida do sidecar (taskkill /F /T /PID)        |
+-------------------------------+-----------------------------------+
                                | HTTP/WS Loopback (127.0.0.1:4177)
                                v
+-------------------------------------------------------------------+
|  Backend Sidecar Node.js 22 ESM (src/server.js -> server.mjs)     |
|  - Frontend React + Vite servido de frontend/dist                 |
|  - SQLite nativo node:sqlite (Store v3 em %LOCALAPPDATA%\Desapega)|
|  - DPAPI @primno/dpapi (CurrentUser) + Backups SHA-256            |
|  - WorkerQueue (5 jobs, circuit breaker, reconciliação)           |
|  - WhatsAppChannel (@whiskeysockets/baileys) + Telegram opcional  |
|  - HybridAutomationEngine (Playwright + IR v2 + Teach Studio)     |
|  - ModelRegistry 2026 + EvalEngine + Fallback Determinístico      |
+-------------------------------------------------------------------+
```

## Camadas Principais

1. **Shell Nativo (`src-tauri/`):** empacotado via NSIS (`embedBootstrapper` para WebView2), minimiza para a bandeja ao fechar e mantém processo único. O candidato 0.2.1 está em `releases/`; está sem assinatura Authenticode e não passou pelo ciclo completo de instalação.
2. **Persistência & Contratos (`src/store.js`, `src/contracts.js`):** `node:sqlite` (WAL + FK; schema v3 com `settings.value_type`, `operations`, `capabilities` e `outbox`; tabelas de contas, aprovações, evidências e backups).
3. **Mensageria & Vendas (`src/channels/`, `src/sales/`, `src/policy.js`):** `WhatsAppProvider` com `SingleActiveProviderLock`, `@lid` + `fromMe` + debounce + invocação explícita `"Desapega,"` no Self-Chat *"Você"*, NLP em pt-BR e negociação com aprovação humana obrigatória.
4. **Automação & Adaptadores (`src/automation/`, `src/browser/`, `src/platforms/`):** Playwright determinístico primário, perfis isolados (`.desapega.lock` + `context.on('close')`), Teach Studio IR v2 e adaptadores `olx`/`facebook`/`lab` com portões granulares por operação.
5. **IA Adaptativa (`src/ai/`):** `ModelRegistry` (catálogo 2026 com proteção para < 8 GB RAM), `EvalEngine` (benchmark pt-BR + `policyViolations === 0`) e fallback determinístico sem IA.
6. **Runtime local gerenciado (`src/runtime/ollama-runtime.js`, `src/ai/`):** o Desapega só trata o Ollama padrão como próprio se o PID filho mantiver o listener loopback na porta 11434. O provisionamento exige essa propriedade antes de consultar inventário, baixar, executar benchmark e ativar. Respostas para compradores exigem estado de benchmark, modelo ativo, tag, digest SHA-256 e inventário correspondentes; identidade e digest são conferidos novamente depois da inferência. Diagnósticos podem consultar estado por GET somente leitura sem enviar prompts/imagens ou executar pulls. A verificação do PID e a conexão HTTP não são atômicas; a pequena janela TOCTOU é uma pendência. O runtime/IA ainda não foi homologado no PC de destino.
