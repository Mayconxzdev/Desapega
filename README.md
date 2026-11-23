# Desapega Hybrid

Assistente desktop local-first para revenda de celulares e eletrônicos usados (OLX Brasil e Facebook Marketplace), controlado por interface própria e WhatsApp.

> **Aviso de homologação:** A base desktop (Tauri v2 + React + Sidecar Node.js 22 + SQLite + DPAPI + Baileys + Playwright Hybrid Engine) está implementada, testada localmente (**40/40** testes automatizados, incluindo **3 fluxos E2E em Chrome headless real** contra o `/lab`) e empacotada no instalador Windows `releases/Desapega-Setup.exe`. **Publicação e mensagens ao vivo em contas reais de OLX e Facebook Marketplace permanecem bloqueadas por padrão (`livePublishingEnabled: false` e portões granulares por operação) até homologação explícita em conta real.**

---

## Documentação

- **Usuário final:** [Guia de Instalação e Uso (`docs/GUIA_INSTALACAO.md`)](docs/GUIA_INSTALACAO.md)
- **Engenharia:** [Arquitetura Técnica (`docs/ARQUITETURA_TECNICA.md`)](docs/ARQUITETURA_TECNICA.md)
- **Qualidade e Limitações:** [Relatório de Homologação (`docs/RELATORIO_DE_HOMOLOGACAO.md`)](docs/RELATORIO_DE_HOMOLOGACAO.md)

---

## O que está implementado

- **Aplicativo Desktop Windows (Tauri v2):** janela nativa WebView2 (`src-tauri/src/lib.rs`), instância única, ícone na bandeja do sistema (*Abrir Desapega*, *Pausar / Retomar automação*, *Sair*), minimização para a bandeja ao fechar e encerramento limpo do sidecar via `taskkill /F /T /PID`.
- **Interface React + Vite (`frontend/`):** assistente de primeira execução em 7 etapas (`SetupWizard.jsx`: Diagnóstico, Preparação, OLX, Facebook, WhatsApp, Regras, Conclusão) e painéis de Visão Geral, Produtos, Anúncios, Conversas, Atividades, Ferramentas Avançadas e Configurações.
- **Backend Sidecar Node.js 22 (`src/`):** servidor HTTP restrito a `127.0.0.1:4177` com validação de `Host`/`Origin` e cookie `HttpOnly; SameSite=Strict`.
- **Persistência SQLite (`src/store.js`):** `node:sqlite` (`DatabaseSync`, WAL + chaves estrangeiras), schema v2 (`products`, `listings`, `jobs`, `skills`, `teach_runs`, `audit`, `settings`, `accounts`, `conversations`, `messages`, `approvals`, `evidences`, `whatsapp_auth`).
- **Segurança (`src/security.js`):** criptografia de sessões e credenciais com Windows DPAPI (`@primno/dpapi`, escopo `CurrentUser`) e fallback AES-256-GCM; redação automática de segredos em logs.
- **WhatsApp (`src/channels/whatsapp.js`):** integração via `@whiskeysockets/baileys` com autenticação persistida criptografada no SQLite (`useSqliteAuthState`), pareamento por QR Code ou código numérico e filtro de número do vendedor. Telegram opcional em `src/channels/telegram.js`.
- **Automação Híbrida & Teach Studio (`src/automation/router.js`, `src/browser/`, `src/platforms/adapters.js`):** Playwright como executor primário (preferindo Chrome/Edge do sistema), `SessionLock` por plataforma, detecção de CAPTCHA/2FA com transição para modo humano assistido, captura de traces/evidências e gravação/replay parametrizado no laboratório.
- **IA Adaptativa & Vendas (`src/ai/router.js`, `src/sales/`):** seleção automática entre Ollama, LM Studio (protegida para máquinas < 8 GB RAM), provedores em nuvem (Gemini, OpenAI, Anthropic) ou modo determinístico sem IA (`rule-based-v1`), além de NLP em português e motor de negociação com aprovação humana obrigatória.
- **Instalador Windows (`releases/Desapega-Setup.exe`):** gerado via NSIS (`currentUser`, `PortugueseBR`, WebView2 bootstrapper silencioso), armazenando dados de usuário em `%LOCALAPPDATA%\Desapega`.

---

## Executar em modo de desenvolvimento

Requisitos: **Node.js >= 22.13.0** (testado com `v22.22.0`).

```bash
# 1. Instalar dependências da raiz e do frontend
npm install
npm --prefix frontend install

# 2. Compilar o frontend React
npm --prefix frontend run build

# 3. Rodar testes e diagnóstico
npm test
npm run doctor

# 4. Iniciar o servidor local (127.0.0.1:4177)
npm start
```

Para desenvolver com a janela Tauri (requer Rust toolchain MSVC e Windows SDK):

```bash
npx tauri dev
```

---

## Gerar o instalador Windows (`Desapega-Setup.exe`)

No Windows com Visual Studio Build Tools (MSVC), Windows SDK, Rust (`stable-x86_64-pc-windows-msvc`) e NSIS instalados:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-installer.ps1
```

O script compila `frontend/dist`, gera o sidecar autônomo em `src-tauri/sidecar/` (`scripts/build-sidecar.mjs`), executa `npx tauri build --target x86_64-pc-windows-msvc` e salva o instalador final em `releases/Desapega-Setup.exe`.

---

## Organização do projeto

```text
frontend/                    Interface React + Vite (views e SetupWizard)
src-tauri/                   Shell desktop Tauri v2 (Rust, tray, sidecar, NSIS)
scripts/
  build-sidecar.mjs          Bundle ESM do backend + node.exe + frontend/dist
  build-installer.ps1        Pipeline completo de build do Desapega-Setup.exe
src/
  server.js                  API HTTP loopback, autenticação local e serving da UI
  config.js                  Resolução portável (%LOCALAPPDATA%\Desapega) e lockfile
  store.js                   SQLite (node:sqlite) com migrações v1/v2
  security.js                Windows DPAPI (@primno/dpapi) + AES-256-GCM fallback
  diagnostics.js             Diagnóstico de ambiente, navegadores, WebView2 e IA
  backup.js                  Backup/restore com verificação SHA-256 sem vazar sessões
  policy.js                  Regras comerciais e gates de segurança
  worker.js                  Fila persistente idempotente com pausa/retomada
  ai/router.js               Roteamento adaptativo (Ollama/LM Studio/Cloud/Determinístico)
  automation/router.js       HybridAutomationEngine, SessionLock e detectSecurityChallenge
  browser/                   Teach Studio, gravação segura e replay
  channels/                  WhatsApp (Baileys) e Telegram
  platforms/                 Adaptadores OLX, Facebook e Lab + registro de domínios
  sales/                     NLP pt-BR e motor de negociação
tests/                       Suíte automatizada (node --test tests/*.test.js)
docs/                        Guias, arquitetura e relatórios de homologação
releases/                    Instalador gerado (Desapega-Setup.exe)
```

---

## Status transparente

| Capacidade | Situação |
|---|---|
| Shell Tauri v2 + Bandeja + Sidecar Node 22 | Implementado e compilado (`releases/Desapega-Setup.exe`) |
| Assistente inicial (7 etapas) + Painel React | Implementado e compilado |
| SQLite (`node:sqlite`) + DPAPI + Backup SHA-256 | Implementado e testado localmente (`40/40` em `npm test`) |
| WhatsApp Baileys (`useSqliteAuthState` + QR/Código + debounce) | Implementado e testado com mocks + E2E `/lab`; aguarda pareamento real |
| Motor Híbrido Playwright + Teach Studio | Implementado e testado em Chrome headless real contra `/lab`; aguarda E2E em conta real |
| Publicação e chat ao vivo na OLX / Facebook | Bloqueado por padrão (`livePublishingEnabled: false` e `homologatedOperations`); exige homologação em conta real |
