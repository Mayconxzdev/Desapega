# Licenças de Terceiros — Desapega Hybrid

Este documento lista as dependências diretas declaradas em `package.json`, `frontend/package.json` e `src-tauri/Cargo.toml`.

## 1. Backend & Core (`package.json`)

| Pacote | Versão | Uso no Projeto |
|---|---|---|
| `@primno/dpapi` | `^2.0.1` | Criptografia Windows DPAPI (`CurrentUser`) |
| `@whiskeysockets/baileys` | `^6.7.24` | Cliente WhatsApp WebSocket (QR Code / pairing code) |
| `playwright` | `^1.65.1` | Automação determinística de navegador e Teach Studio |
| `qrcode` | `^1.5.4` | Geração de QR Code (`dataURL`) para pareamento WhatsApp |
| `@tauri-apps/cli` *(dev)* | `^2.12.6` | Empacotamento Tauri v2 e gerador NSIS |
| `esbuild` *(dev)* | `^0.28.2` | Bundle ESM do sidecar Node.js (`scripts/build-sidecar.mjs`) |

## 2. Frontend (`frontend/package.json`)

| Pacote | Versão | Uso no Projeto |
|---|---|---|
| `react` | `^19.0.0` | Biblioteca de interface |
| `react-dom` | `^19.0.0` | Renderização DOM React |
| `lucide-react` | `^0.475.0` | Ícones da interface |
| `@vitejs/plugin-react` *(dev)* | `^4.3.4` | Plugin React para Vite |
| `vite` *(dev)* | `^6.2.0` | Bundler do frontend |

## 3. Shell Desktop Rust (`src-tauri/Cargo.toml`)

| Crate | Versão | Uso no Projeto |
|---|---|---|
| `tauri` | `2` (`tray-icon`) | Shell desktop WebView2 e ícone na bandeja |
| `tauri-build` *(build)* | `2` | Scripts de compilação Tauri |
| `tauri-plugin-single-instance` | `2` | Garantia de instância única no Windows |
| `serde` / `serde_json` | `1` | Serialização de comandos/configurações |

> Para a licença do próprio projeto, consulte [`LICENSE`](LICENSE). Para inspeção detalhada das licenças transitivas de cada pacote instalado, consulte os respectivos `node_modules/<pacote>/LICENSE` ou `Cargo.lock`.
