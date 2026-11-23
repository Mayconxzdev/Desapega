# 03 — Navegadores, Protocolos e Gestão de Sessões (Desapega Hybrid)

**Data:** 2026-11-23  
**Escopo:** Avaliação técnica de motores de navegador, protocolos de conexão, gestão de perfis persistentes no Windows, auditoria do código atual do Desapega (`src/automation/browser-manager.js`, `src/automation/router.js`) e resultados empíricos de laboratório isolado.

---

## 1. Matriz Comparativa de Motores, Protocolos e Conectores

| Tecnologia / Projeto | Repositório / Origem | Licença | Versão / Atividade Verificada | Suporte Windows | Consumo RAM / CPU | Adequação ao Desapega Hybrid |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Playwright (Core)** | [`microsoft/playwright`](https://github.com/microsoft/playwright) | Apache-2.0 | `v1.65.1` instalado no repo (releases 2025–2026: 1.50–1.65+) | Nativo (x64/arm64) | ~157 MB Private / ~409 MB WorkingSet (1 aba, medido em lab) | **Núcleo principal.** `launchPersistentContext` + `ariaSnapshot` + `tracing`. |
| **Playwright CLI** | [`microsoft/playwright-cli`](https://github.com/microsoft/playwright-cli) | Apache-2.0 | Alinhado ao ciclo core (`npx playwright cli`) | Nativo | Baixo (CLI stateless sobre daemon) | Útil para inspeção/depuração por agentes de código; não substitui orquestrador em processo. |
| **Playwright MCP** | [`microsoft/playwright-mcp`](https://github.com/microsoft/playwright-mcp) | Apache-2.0 | `v0.0.86` (suporte `--session-name`, Chrome/Chromium) | Nativo | Médio (servidor MCP + browser) | Bom para acoplamento externo com LLMs via accessibility tree; redundante se o Desapega já embute Playwright. |
| **`connectOverCDP`** | API nativa Playwright (`chromium.connectOverCDP`) | Apache-2.0 | Embutido no Playwright `1.65.1` | Nativo (apenas Chromium) | Igual ao Chrome/Edge já aberto | **Uso restrito/fallback.** Menor fidelidade que `launch()`, exige `--remote-debugging-port` + `--user-data-dir` customizado no Chrome 136+, risco de *version skew*. |
| **Browser Harness** | [`browser-use/browser-harness`](https://github.com/browser-use/browser-harness) | MIT | Ativo (2026), bridge CDP leve | Sim (via Chrome/Edge local) | Baixo overhead sobre Chrome real | Excelente referência de bridge leve para sessões já autenticadas via CDP WebSocket. |
| **Extensões Chrome (MV3)** | Ex.: Automa (`AutomaApp/automa`), Ui.Vision, Custom MV3 | AGPL (Automa/Ui.Vision) / Proprietária | Automa `v1.29.12+` | Nativo no Chrome/Edge | ~30–80 MB por extension service worker | Útil apenas como sensor/atuador auxiliar opcional no futuro; **não** deve ser o orquestrador único por limitações de sandbox MV3 (sem acesso direto a arquivos locais/SQLite). |
| **OpenRPA** | [`open-rpa/openrpa`](https://github.com/open-rpa/openrpa) | MPL-2.0 | Ativo (Windows/.NET) | Nativo Windows (.NET/WPF) | Alto (runtime .NET + designer) | Pesado e acoplado ao ecossistema OpenFlow; excessivo para o Desapega. |
| **nut.js** | [`nut-tree/nut.js`](https://github.com/nut-tree/nut.js) | Apache-2.0 (core) / Comercial (plugins) | `v4.2.x` | Nativo (N-API C++) | Baixo (~20–50 MB) | Ideal **apenas** para diálogos nativos do SO (ex.: seletor de arquivos Win32 se `setInputFiles` falhar). |

---

## 2. Limitações Reais do `connectOverCDP` no Windows

Conforme documentação oficial do Playwright e comportamento do Chromium moderno (Chrome 136+):
1. **Apenas Chromium:** Firefox (Remote Protocol) e WebKit (Web Inspector) não suportam CDP.
2. **Fidelidade Reduzida:** Eventos internos, interceptação de rede e *auto-waiting* perdem precisão em comparação ao `launchPersistentContext()`.
3. **Restrição do Chrome 136+:** O Chrome moderno ignora `--remote-debugging-port` quando apontado para o perfil padrão do usuário (`%LOCALAPPDATA%\Google\Chrome\User Data`), exigindo obrigatoriamente um `--user-data-dir` dedicado.
4. **Conflito de Porta e Concorrência:** Múltiplos workers em `localhost:9222` causam *race conditions* no canal WebSocket.
5. **Version Skew:** Descasamento entre a versão do Playwright e o binário local do Chrome gera erros de schema JSON-RPC.

**Conclusão:** O padrão primário do Desapega deve continuar sendo **`chromium.launchPersistentContext(profileDir, { channel })`** com perfis isolados por plataforma/conta, reservando `connectOverCDP` apenas para cenários explícitos de *attach* controlado.

---

## 3. Auditoria do Código Atual do Desapega

Arquivos inspecionados (somente leitura):
- `src/automation/browser-manager.js` (`BrowserCapabilityManager`, `classifyBrowserFailure`, `FAILURE_REASONS`)
- `src/automation/router.js` (`SessionLock`, `HybridAutomationEngine`)

### Pontos Fortes Identificados
1. **Cadeia de Fallback Limpa (`getFallbackChain`):** Prioriza `['chrome', 'msedge', null]` (Chromium embutido por último) e memoriza `this.validatedChannel`.
2. **Política Ética e de Segurança:** Nunca troca de navegador para burlar `PLATFORM_BLOCK` (CAPTCHA/2FA) e faz pré-checagem de DNS (`checkDns`) antes de `page.goto()` para não mascarar `NXDOMAIN` como erro de UI.
3. **Mutex por Plataforma (`SessionLock`):** Impede dois escritores simultâneos na mesma conta.

### Gaps Críticos Encontrados
1. **Ausência de Listener para Fechamento Manual pelo Usuário (`context.on('close')`):**
   - Em `browser-manager.js` (linhas 207–213), `BrowserCapabilityManager.launchPersistentContext` sobrescreve `context.close` para remover a plataforma de `this.activeBrowsers`, **mas não registra `context.on('close', ...)`**.
   - Se o usuário fechar a janela do navegador manualmente pelo botão "X" do Windows, `context.close()` programático nunca é chamado — deixando `activeBrowsers.has(platform) === true` e bloqueando futuras execuções até reiniciar o processo Node.js.
2. **Descasamento de Revisão do Binário Chromium no Windows:**
   - No ambiente analisado, `playwright@1.65.1` espera `chromium_headless_shell-1255`, mas o cache local possui `chromium-1254` / `chromium_headless_shell-1254`. Sem `executablePath` de fallback ou detecção de revisões instaladas em `%LOCALAPPDATA%\ms-playwright`, `channel: null` falha imediatamente quando Chrome/Edge do sistema não estão presentes.
3. **Lock Apenas em Memória (`SessionLock`):**
   - `SessionLock` usa um `Set` em memória do processo. Se houver duas instâncias do Desapega (ex.: CLI + servidor UI) acessando o mesmo `profileDir`, o Chromium falhará com erro de `SingletonLock` / `ProcessSingleton` no Windows.
4. **Detecção Passiva de Sessão Expirada:**
   - Não há um *probe* leve padronizado pós-navegação que valide cookies/estado autenticado antes de iniciar um fluxo de publicação.

---

## 4. Resultados do Laboratório Isolado (Sessão, Perfil Persistente e Memória)

**Ambiente medido:** Windows 11 (`win32 10.0.26100`), Node `v22.22.0`, Playwright `1.65.1`, binário `chromium-1254/chrome-win64/chrome.exe`, servidor HTTP temporário local (`127.0.0.1:52060`).

### Experimento 1: Perfil Persistente + Auth + Fechamento Manual
| Verificação | Resultado Observado |
| :--- | :--- |
| Redirecionamento para `/login` quando não autenticado | `true` |
| Autenticação concluída e redirecionada para `/publish` | `true` |
| Persistência de sessão após `context.close()` e reabertura do mesmo `profileDir` | `true` (cookie `Max-Age=86400` preservado; sem `Max-Age`, cookie de sessão é descartado ao fechar o contexto) |
| Detecção de fechamento manual via `context.on('close')` | `true` |
| Liberação automática do `SessionLock` no evento `close` | `true` |

### Medição Real de Memória (Windows `WorkingSet64` e `PrivateMemorySize64`)
*Nota: O sistema já possuía 54 processos Chromium/Edge de baseline do SO/usuário antes do teste.*

| Estado | Node RSS (MB) | Processos Chromium Totais | Delta Processos | WorkingSet Total (MB) | Delta WorkingSet (MB) | PrivateMemory Total (MB) | Delta PrivateMemory (MB) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Baseline (sem sessão)** | 90.00 | 54 | 0 | 8287.01 | 0.00 | 5625.08 | 0.00 |
| **1 Contexto + 1 Aba** | 95.66 | 63 | **+9** | 8695.62 | **+408.61** | 5782.25 | **+157.17** |
| **1 Contexto + 3 Abas** | 96.05 | 65 | **+11** | 8814.87 | **+527.86** | 5822.77 | **+197.69** |
| **Após `context.close()`** | 96.40 | 54 | **0 (limpo)** | 8290.09 | +3.08 | 5627.36 | +2.28 |

**Implicações para o Desapega Hybrid:**
- Cada sessão ativa de navegador consome **~157 MB de memória privada** (~409 MB *working set*) e **9 processos** no Windows; cada aba extra adiciona **~40 MB privados** (~119 MB *working set*).
- Portanto, o Desapega deve manter **no máximo 1 contexto persistente ativo por plataforma sob demanda** e encerrar contextos ociosos após *timeout* ou conclusão, garantindo 0 processos órfãos.

---

## 5. Recomendações Diretas para `browser-manager.js`

1. Registrar `context.on('close', () => { this.activeBrowsers.delete(platform); onUnexpectedClose?.(); })` imediatamente após `launchPersistentContext`.
2. Adicionar lockfile cooperativo (`<profileDir>/.desapega.lock` com PID) além do `SessionLock` em memória.
3. Na descoberta de binários no Windows, incluir fallback para revisões `chromium-*` já baixadas em `%LOCALAPPDATA%\ms-playwright` caso o Chrome/Edge do sistema não estejam instalados.
4. Implementar `verifyAuthState(page, platformRule)` antes de iniciar qualquer replay/publicação.
