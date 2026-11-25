# Estado de Implementação — Desapega Hybrid

Este documento resume honestamente o estado atual de cada módulo, separando o que foi **implementado e testado localmente** do que **ainda exige homologação em contas reais ou ambiente externo**.

| Área | Implementado | Testado (Mocks) | Testado (Browser Real `/lab`) | Homologado em Conta Real | Estado Atual |
|---|---|---|---|---|---|
| **Tauri v2 Shell + NSIS** | Sim | N/A | Sim (WebView2 local em candidata anterior) | N/A | Versão candidata 0.2.1; pacote mais recente extraído com 7-Zip (2.491 arquivos) e sidecar executado em QA isolado; SHA-256 no handoff; sem assinatura, inicialização da interface deste pacote ou ciclo de instalação/atualização/desinstalação |
| **Frontend React 19 + `SetupWizard.jsx`** | Sim | Sim | Sim (`tests/persona-ux-e2e.test.js`) | Não | Build Vite aprovado; 10/10 verificações de persona e jornada na rodada atual |
| **SQLite v3 + DPAPI + Backups SHA-256** | Sim | Sim | Sim (via E2E `/lab`) | N/A | Operacional localmente em `%LOCALAPPDATA%\Desapega` |
| **WorkerQueue + Contratos + Reconciliação** | Sim | Sim | Sim (`tests/e2e-sales-flow.test.js`) | Não | Operacional para rascunhos e `/lab`; revisão obsoleta confirmada depois de uma atualização mais nova agenda correção da intenção atual |
| **WhatsApp (`baileys` 6.7.24 + `@lid` + Self-Chat)** | Sim | Sim (`tests/gate-b-whatsapp.test.js`) | N/A | **Não** | Pronto para pareamento; aguarda celular físico real |
| **Telegram Bot** | Sim | Sim | N/A | **Não** | Opcional; desabilitado por padrão |
| **Motor Híbrido + Teach Studio IR v2** | Sim | Sim | Sim (`tests/teach-e2e.test.js`) | **Não** | Operacional no `/lab`; modo assistido em sites reais |
| **Adaptador OLX Brasil** | Sim | Sim | Não | **Não** | Publicação e envio ao vivo **bloqueados** (`livePublishingEnabled: false`) |
| **Adaptador Facebook Marketplace** | Sim | Sim | Não | **Não** | Publicação e envio ao vivo **bloqueados** (`livePublishingEnabled: false`) |
| **IA Adaptativa (`ModelRegistry` + `EvalEngine`)** | Sim | Sim | N/A | **Não** | Pedidos Node ao Ollama padrão exigem o PID do processo dono da conexão TCP que carrega a requisição; respostas de comprador exigem modelo ativo, identidade, digest e benchmark aprovados. Observers com transporte SDK próprio ficam bloqueados até broker verificável. Nenhum modelo foi homologado no PC de destino; modo determinístico permanece disponível |

## Evidência da rodada de 24/11/2026

- Suíte integral Node: **286/286 aprovados**, 0 falhas, 0 cancelados e 0 ignorados, em 79 arquivos; executores nativos observados: `win32-exact-controls` e `flaui-win32-exact-controls`.
- Python: 3/3; `cargo test --manifest-path src-tauri/Cargo.toml --locked --lib`: 3/3 testes da biblioteca Rust; build do frontend: aprovado; auditorias npm da raiz e frontend: 0 vulnerabilidades reportadas.
- O instalador candidato 0.2.1 passou no teste e extração do 7-Zip. O sidecar extraído respondeu HTTP 200 em modo `draft-only`, com publicação ao vivo desligada e dados de QA. A inicialização física da interface Tauri registrada pertence a uma candidata anterior. Não houve ciclo completo de instalação, atualização, preservação de dados ou desinstalação nesta candidata.
- Fase 2: respostas e confirmações de venda são bloqueadas durante envio externo em andamento/incerto; resultados antigos de disponibilidade não substituem revisões mais novas, e efeito antigo confirmado depois da revisão atual agenda uma atualização corretiva quando nenhuma atualização atual está ativa. A expiração por tempo e a política de reserva de proposta ainda aguardam decisão do proprietário.
- Não houve publicação, conversa ou venda real. A homologação de runtime/IA local e a instalação no PC de destino seguem pendentes.
- Logs, hashes e limitações estão em `quality/LOCAL_AGENT_HANDOFF.md`.
