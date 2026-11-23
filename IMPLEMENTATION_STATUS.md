# Estado de Implementação — Desapega Hybrid

Este documento resume honestamente o estado atual de cada módulo, separando o que foi **implementado e testado localmente** do que **ainda exige homologação em contas reais ou ambiente externo**.

| Área | Implementado | Testado (Mocks) | Testado (Browser Real `/lab`) | Homologado em Conta Real | Estado Atual |
|---|---|---|---|---|---|
| **Tauri v2 Shell + NSIS (`Desapega-Setup.exe`)** | Sim | N/A | Sim (WebView2 local) | N/A | Compilado (`releases/Desapega-Setup.exe`, 37.437.143 bytes); sem VM Windows limpa separada e sem Code Signing |
| **Frontend React 19 + `SetupWizard.jsx`** | Sim | Sim | Sim (`tests/persona-ux-e2e.test.js`) | Não | Implementado; 8/8 personas passaram na verificação final (`77/77` no total) |
| **SQLite v3 + DPAPI + Backups SHA-256** | Sim | Sim | Sim (via E2E `/lab`) | N/A | Operacional localmente em `%LOCALAPPDATA%\Desapega` |
| **WorkerQueue + Contratos + Reconciliação** | Sim | Sim | Sim (`tests/e2e-sales-flow.test.js`) | Não | Operacional para rascunhos e `/lab` |
| **WhatsApp (`baileys` 6.7.24 + `@lid` + Self-Chat)** | Sim | Sim (`tests/gate-b-whatsapp.test.js`) | N/A | **Não** | Pronto para pareamento; aguarda celular físico real |
| **Telegram Bot** | Sim | Sim | N/A | **Não** | Opcional; desabilitado por padrão |
| **Motor Híbrido + Teach Studio IR v2** | Sim | Sim | Sim (`tests/teach-e2e.test.js`) | **Não** | Operacional no `/lab`; modo assistido em sites reais |
| **Adaptador OLX Brasil** | Sim | Sim | Não | **Não** | Publicação e envio ao vivo **bloqueados** (`livePublishingEnabled: false`) |
| **Adaptador Facebook Marketplace** | Sim | Sim | Não | **Não** | Publicação e envio ao vivo **bloqueados** (`livePublishingEnabled: false`) |
| **IA Adaptativa (`ModelRegistry` + `EvalEngine`)** | Sim | Sim | N/A | **Não** | Modo determinístico ativo; modelos reais Ollama/LM Studio/Cloud não testados ao vivo |
