# 14 — Riscos, Licenças e Limites Operacionais — Desapega Hybrid

**Data:** 2026-11-23  
**Escopo:** Matriz consolidada de riscos jurídicos/licenciamento, riscos de plataforma (WhatsApp, OLX Brasil, Facebook Marketplace), riscos de segurança/privacidade (DPAPI, skills, CDP) e riscos de distribuição Windows (Tauri v2, sidecar, NSIS).

---

## 1. Matriz de Licenças de Dependências e Referências

| Componente / Repo | Licença | Compatibilidade com Desapega | Regra de Uso |
| :--- | :--- | :--- | :--- |
| `microsoft/playwright` (`v1.65.1`) | **Apache-2.0** | Total | Permitido uso comercial/proprietário mantendo avisos de copyright. |
| `WhiskeySockets/Baileys` (`^6.7.24`) | **MIT** | Total | Permitido uso comercial/proprietário; manter copyright MIT. |
| `ollama/ollama`, `llama.cpp` | **MIT** | Total | Se distribuído separadamente (ou CLI/servidor), compatível. |
| `nut-tree/nut.js` (core) | **Apache-2.0** (plugins são comerciais) | Parcial | Usar apenas core Apache-2.0 se necessário; evitar plugins comerciais pagos. |
| `tulir/whatsmeow` | **MPL-2.0** | Condicional | Copyleft fraco por arquivo; se usado como sidecar separado, modificações em arquivos MPL devem ser abertas. |
| `AutomaApp/automa`, `A9T9/RPA` (Ui.Vision) | **AGPL-3.0 / Comercial** | **Incompatível** | **Não acoplar código** (AGPL exige abertura do código-fonte ao distribuir/servir). |
| `GeorgiKeranov/facebook-marketplace-bot` | **GPL-3.0** | **Incompatível** | **Proibido incorporar** em projeto fechado/proprietário sem relicenciar todo o app em GPL-3.0. |
| `noobsplzwin/marketplace-lister-mcp`, `Scratchycarl/...`, `dngda/self-bot`, `aronk254/...` | **Sem `LICENSE` explícita** | **Restrita** | Sem licença explícita, todos os direitos são reservados ao autor. **Usar apenas como referência arquitetural; nunca copiar código.** |

---

## 2. Riscos de Plataforma e Regras Anti-Ban

### 2.1. WhatsApp (`Baileys` / Protocolo WebSocket)
1. **Risco de Banimento / Restrição de Conta:**
   - **Causas principais:** Envios em rajada sem intervalo humano, dois conectores simultâneos na mesma conta (`440 connectionReplaced`), disparo automático para terceiros desconhecidos sem consentimento, ou `syncFullHistory: true` excessivo em contas recém-pareadas.
   - **Mitigação obrigatória:** Manter `RateLimiter` (`>= 800 ms` entre envios, `<= 20/min`), `markOnlineOnConnect: false`, `syncFullHistory: false`, lock exclusivo garantindo **1 único provedor ativo**, e foco em Self-Chat ("Você") / número dedicado autorizado.
2. **Desconexões de Protocolo (`428`, `515`, `408`, `401`):**
   - `428 Precondition Required`: mitigado com delay de estabilização (`2–3s`) antes de `requestPairingCode()`.
   - `515 Stream Restart`: esperado após pareamento, mas exige teto de retries para não entrar em loop infinito.
   - `@lid` sem `remoteJidAlt`: pode causar perda silenciosa de mensagens no Self-Chat se `sock.user.lid` não for comparado.

### 2.2. OLX Brasil (`olx.com.br`) e Facebook Marketplace
1. **Termos de Serviço (ToS) e Anti-Bot (Cloudflare / Meta Integrity):**
   - Nenhuma das duas plataformas oferece API pública gratuita para vendedores PF (C2C).
   - Automação totalmente autônoma (*unattended*), *delete & relist* em loop, múltiplas sessões simultâneas ou uso de IPs de datacenter disparam rapidamente checkpoints, "Limit Reached" (24h–7+ dias) ou suspensão da conta.
   - **Política inegociável do Desapega:** **Zero contorno de CAPTCHA, 2FA, SMS ou bloqueios.** Sempre operar com perfil persistente local, IP residencial do próprio usuário, e **Modo Assistido (HITL)** com confirmação humana antes de publicar, excluir ou enviar mensagens a compradores.
2. **Cotas Gratuitas PF na OLX:**
   - Excluir um anúncio na OLX **não libera a cota gratuita** antes do ciclo da categoria (ex.: 1 anúncio a cada 3/6 meses em Imóveis/Autos). `updateAvailability` deve alertar explicitamente o usuário antes de excluir/desativar.
3. **Criptografia E2EE do Messenger:**
   - O inbox do Facebook Marketplace pode exigir PIN E2EE do Messenger. O Desapega **nunca** deve solicitar ou armazenar esse PIN — deve pausar em `assisted_required` para o usuário digitar diretamente na janela do navegador.

---

## 3. Riscos de Segurança, Privacidade e Empacotamento Windows

| Risco | Severidade | Detalhe Técnico | Mitigação |
| :--- | :---: | :--- | :--- |
| **Fallback previsível de criptografia** (`src/security.js`) | **Média** | Sem DPAPI, sem `DESAPEGA_SECRET_KEY` e sem `dataDir`, a chave deriva de `hostname|username|desapega-fallback-v1`. | Aceitável apenas em testes unitários; em produção Windows, exigir DPAPI (`@primno/dpapi`) e falhar fechado se indisponível. |
| **CSP desabilitada na WebView2** (`tauri.conf.json`) | **Média** | `"csp": null` permite execução irrestrita caso haja XSS futuro no frontend. | Definir CSP restrita para `127.0.0.1:<porta>` e assets locais. |
| **Porta fixa `4177` e falha silenciosa do sidecar** (`lib.rs`) | **Média** | Se `4177` estiver ocupada ou o sidecar morrer antes de subir, a WebView2 fica em branco após 15s. | Alocação dinâmica de porta + `child.try_wait()` com tela de erro e botão para logs. |
| **Lock de arquivos no auto-update NSIS** | **Alta** | NSIS falha ao sobrescrever `node.exe` / `.node` se o sidecar ainda estiver rodando. | Invocar `kill_sidecar` + aguardar liberação de handles antes de `update.downloadAndInstall()`. |
| **SmartScreen sem assinatura Authenticode** | **Alta** | `Desapega-Setup.exe` não assinado dispara alerta vermelho do Windows Defender SmartScreen. | Assinar com certificado OV/EV ou Azure Trusted Signing antes de distribuição pública. |
| **Supply-chain em `skills.sh` / `chrome-cdp`** | **Alta** | Clones falsos detectados em busca pública (`101-skills/superpowers`, etc.) e risco de `eval` em sessões reais via `chrome-cdp`. | Instalar apenas de mantenedores oficiais verificados; nunca conectar `chrome-cdp` ao perfil pessoal do usuário. |
