# 08 — Instalador Windows, Sidecar Tauri v2 e Auto-Recuperação

> **Escopo:** Auditoria read-only da arquitetura atual de empacotamento, diagnóstico, provisionamento e segurança do **Desapega Hybrid** (`src-tauri/`, `scripts/`, `src/`), combinada com boas práticas de produção para Windows (Tauri v2 + Node.js sidecar + NSIS + WebView2 + DPAPI + Chromium + updates assinados + telemetria/logs + testes em VM limpa).

---

## 1. Diagnóstico do Estado Atual no Repositório

| Componente | Arquivo Inspecionado | Estado Atual | Lacunas / Riscos Identificados |
| :--- | :--- | :--- | :--- |
| **Shell Desktop (Rust)** | `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml` | Tauri v2 com `tray-icon` e `tauri-plugin-single-instance`. Sobe `node.exe` + `server.mjs` com `CREATE_NO_WINDOW` (`0x08000000`), remove prefixo `\\?\` (`strip_unc_prefix`), grava `sidecar-boot.log` em `%LOCALAPPDATA%\Desapega` e faz `taskkill /F /T /PID` ao sair. | 1) Não há `panic::set_hook` nem rotação de logs (`sidecar-boot.log` cresce indefinidamente).<br>2) `wait_and_navigate` tenta TCP `127.0.0.1:4177` por 15s (60 × 250ms) e falha silenciosamente se o sidecar morrer antes de abrir a porta (a WebView fica em branco).<br>3) Não há `tauri-plugin-updater` configurado.<br>4) `set_autostart` grava direto no `HKCU\...\Run` via `reg.exe` (sem `tauri-plugin-autostart`). |
| **Configuração Tauri / NSIS** | `src-tauri/tauri.conf.json` | `bundle.targets: ["nsis"]`, `installMode: "currentUser"`, `languages: ["PortugueseBR"]`, `webviewInstallMode: { type: "downloadBootstrapper", silent: true }`, `resources: ["sidecar/**/*"]`, `security.csp: null`. | 1) `downloadBootstrapper` exige internet na instalação; em máquinas corporativas/offline ou Windows Server sem WebView2, falha ou trava.<br>2) `createUpdaterArtifacts` não está habilitado.<br>3) `csp: null` deixa a WebView sem Content Security Policy.<br>4) Porta `4177` fixa pode colidir com outro processo local. |
| **Build do Sidecar** | `scripts/build-sidecar.mjs` | Gera `server.mjs` via `esbuild` (ESM, `node22`), marca módulos nativos/dinâmicos como `external` (`node:sqlite`, `playwright`, `@whiskeysockets/baileys`, `@primno/dpapi`, `sharp`, `jimp`, etc.), copia `frontend/dist`, `node.exe` do host e todo `node_modules` (exceto `@tauri-apps`, `esbuild`, `@esbuild`). | 1) Copia `node_modules` inteiro sem podar `devDependencies`/arquivos `.md`/`.map`/testes e sem `npm prune --omit=dev`, inflando o instalador e a quantidade de arquivos no NSIS.<br>2) Patch via regex em `server.mjs` para `frontend/dist` é frágil a minificações/alterações de código.<br>3) Copia o `node.exe` local do desenvolvedor sem fixar checksum/versão mínima validada. |
| **Script de Build Windows** | `scripts/build-installer.ps1` | Compila `frontend`, empacota sidecar, injeta caminhos **hardcoded** do MSVC `14.44.35207`, Windows SDK `10.0.26100.0` e NSIS, roda `npx tauri build --target x86_64-pc-windows-msvc` e copia para `releases/Desapega-Setup.exe`. | 1) Caminhos hardcoded de MSVC/SDK quebram em qualquer outra máquina ou runner de CI (`windows-latest`).<br>2) Não assina o executável/instalador (Authenticode) nem gera artefatos de updater (`.sig`). |
| **Diagnóstico de Ambiente** | `src/diagnostics.js` | Excelente base: detecta CPU física/lógica, RAM, espaço em disco (`fs.statfsSync`), Chrome/Edge via pastas e Registro (`App Paths`), WebView2 via Registro (`{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`), proxy WinINET (`HKCU\...\Internet Settings`), DNS por domínio (`olx`, `facebook`, `whatsapp`), `ollama`/`lmstudio`, autoteste SQLite + fila + roundtrip DPAPI. | 1) `testBrowserLaunch` usa `headless: true`, que nem sempre reproduz bloqueios de GPU/sandbox em modo visível.<br>2) `checkNetworkAndDns` lê `ProxyEnable`/`ProxyServer`, mas não lê `AutoConfigURL` (PAC) nem variáveis `HTTPS_PROXY`/`HTTP_PROXY`, e `fetch` nativo do Node não aplica proxy WinINET automaticamente sem dispatcher (`undici.ProxyAgent`). |
| **Provisionador** | `src/provisioner.js` | Máquina de estados persistida em SQLite (`nao_iniciado`, `verificando`, `preparando`, `pronto`, `parcial`, `pendente_usuario`, `ignorado`, `falha`, `indisponivel`). Instala Chromium do Playwright sob demanda (`maxRetries: 2`) com checagem de integridade. | 1) Se o usuário tiver proxy WinINET/PAC ou bloqueio corporativo, `playwright install chromium` pode falhar sem repassar `HTTPS_PROXY` ou `PLAYWRIGHT_DOWNLOAD_HOST`.<br>2) Não verifica espaço em disco antes de baixar o Chromium (~350–500 MB descompactado). |
| **Segurança / DPAPI** | `src/security.js` | Usa `@primno/dpapi` (`CurrentUser`) com prefixo `dpapi:v1:` e fallback `AES-256-GCM` (`local:v1:`), além de `redactSecrets()` abrangente para logs/auditoria. | No fallback sem `DESAPEGA_SECRET_KEY` e sem `dataDir`, a chave deriva de `hostname|username|desapega-fallback-v1` (previsível localmente — aceitável apenas para testes, não para produção). |

---

## 2. Boas Práticas Recomendadas para Tauri v2 + Sidecar Node.js + NSIS

### 2.1. WebView2: Estratégia de Distribuição
* **Recomendação padrão (consumidor final):** Manter `embedBootstrapper` (~1,8 MB embutido no setup) em vez de `downloadBootstrapper` para evitar falha quando o download do bootstrapper da Microsoft é bloqueado ou o usuário está atrás de proxy na primeira etapa, **ou** `offlineInstaller` (~127 MB adicionais) se o foco for instalação 100% offline/confiável em PCs antigos ou Windows Server/LTSC.
* **Em runtime:** `src/diagnostics.js` já valida a chave oficial `{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}` em `HKLM\...\WOW6432Node`, `HKLM` e `HKCU`. Manter essa verificação para exibir diagnóstico claro caso o WebView2 tenha sido corrompido após a instalação.

### 2.2. Sidecar Node.js e Empacotamento NSIS
1. **Substituir caminhos hardcoded em `scripts/build-installer.ps1`:** Usar `vswhere.exe` (padrão no Visual Studio Build Tools) ou rodar dentro de `VsDevCmd.bat` / `ilammy/msvc-dev-cmd` no GitHub Actions.
2. **Podar `node_modules` do sidecar:** Antes de copiar para `src-tauri/sidecar/node_modules`, gerar uma staging dir com `package.json` contendo apenas as dependências de produção e rodar `npm install --omit=dev --ignore-scripts` (ou copiar apenas o grafo de produção), removendo `*.map`, `*.d.ts`, `test/`, `docs/`. Isso reduz drasticamente o tamanho do `.exe` e o tempo de descompressão do NSIS.
3. **Porta dinâmica com fallback:** Em vez de travar na porta `4177`, o Rust deve tentar `4177` e, se ocupada (`TcpListener::bind("127.0.0.1:4177")`), alocar porta efêmera (`:0`), passar via `DESAPEGA_PORT` para o sidecar e navegar a WebView para a porta alocada.
4. **Healthcheck e tela de erro de boot:** Em `wait_and_navigate` (`src-tauri/src/lib.rs`), monitorar `child.try_wait()` durante o loop de espera. Se o sidecar encerrar prematuramente, interromper a espera imediatamente e exibir uma página/diálogo de erro com botão para abrir `%LOCALAPPDATA%\Desapega\logs`.

### 2.3. Updates Assinados (`tauri-plugin-updater`) e Bloqueio de Arquivos
* **Assinatura Ed25519 obrigatória:** Habilitar `bundle.createUpdaterArtifacts: true` em `tauri.conf.json` e configurar `plugins.updater.endpoints` + `pubkey`. Gerar chaves com `npx tauri signer generate` e guardar `TAURI_SIGNING_PRIVATE_KEY` apenas em Secrets de CI (nunca no repositório).
* **Armadilha crítica do sidecar no Windows:** O instalador NSIS falha ao sobrescrever `sidecar/node.exe` ou `.node` nativos se o processo ainda estiver vivo. Antes de chamar `update.downloadAndInstall()`, o app deve invocar um comando Rust que chame `kill_sidecar(&state)` (incluindo `taskkill /F /T /PID`) e aguarde a liberação dos handles de arquivo.
* **Assinatura Authenticode (SmartScreen):** Instaladores NSIS não assinados disparam alerta vermelho do Windows SmartScreen. Para distribuição pública, assinar o `Desapega-Setup.exe` e o `desapega.exe` com certificado EV/OV ou **Azure Trusted Signing**.

### 2.4. Provisionamento do Chromium, Rede, DNS e Proxy
* **Pré-cheque de disco:** Exigir pelo menos `800 MB` livres antes de disparar `playwright install chromium`.
* **Suporte a Proxy Corporativo/WinINET:** Ler também `AutoConfigURL` (PAC) em `HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings` e propagar `HTTP_PROXY`/`HTTPS_PROXY` ao `spawn` do `playwright install` quando `ProxyEnable = 1`.
* **Classificação de DNS:** A diferenciação já implementada em `src/diagnostics.js` (`online` vs `local_dns_block` vs `offline`) é excelente. Vale adicionar teste explícito de resolução via DoH (DNS-over-HTTPS) apenas para diagnóstico (sem burlar rede), informando ao usuário se o bloqueio é no DNS do roteador/provedor vs firewall local.

### 2.5. Logs Estruturados, Rotação e Crash Reporting
* **Rust (`src-tauri`):** Substituir `OpenOptions::append` sem limite por `tracing` + `tracing-subscriber` + `tracing-appender::rolling::daily` gravando em `%LOCALAPPDATA%\Desapega\logs\tauri.log`, combinado com `std::panic::set_hook` para registrar panics fatais antes do abort.
* **Node.js (Sidecar):** Emitir logs em **NDJSON** (uma linha JSON por evento: `{ ts, level, component, correlationId, msg, meta }`) passando sempre por `redactSecrets()` (`src/security.js`), com rotação simples por tamanho/dias (ex.: manter últimos 7 dias ou máx. 20 MB).
* **Pacote de Suporte ("Exportar Diagnóstico"):** Botão na UI que gera um `.zip` contendo: saída sanitizada de `runDiagnostics()`, últimos logs do Rust e do sidecar (já redigidos por `redactSecrets()`), versão do app e estado do `Provisioner` — zero envio automático sem consentimento (privacy-first).

---

## 3. Matriz de Testes em Ambiente Limpo (Clean-VM)

| Estratégia | Onde Roda | Vantagens | Limitações | Recomendação para Desapega |
| :--- | :--- | :--- | :--- | :--- |
| **Instalação Silenciosa em Runner CI** (`windows-latest` + `/S /D=...`) | GitHub Actions | Gratuito, rápido, testa build MSVC + NSIS + presença de binários/DLLs e smoke test do sidecar. | Não usa hipervisor isolado; o runner já tem Node/VC++ instalados (pode mascarar DLL ausente). | **Obrigatório em todo PR/release** (`.github/workflows/windows-installer.yml`). |
| **Windows Sandbox (`.wsb`)** | PC local Windows 10/11 Pro/Enterprise ou runner self-hosted com virtualização aninhada | Sobe um Windows 100% limpo em ~10s, descarta tudo ao fechar, ideal para validar WebView2, SmartScreen, primeira execução e desinstalação. | **Não funciona** em `windows-latest` do GitHub Actions (Azure VM sem nested virtualization por padrão). | **Obrigatório antes de cada release** via script `.wsb` versionado no repo. |
| **Vagrant / Hyper-V VM snapshot** | Workstation local ou servidor dedicado | Permite testar versões diferentes (Windows 10 22H2, Windows 11 24H2) e cenários offline sem internet. | Mais pesado em disco/RAM. | Opcional para regressão de SOs antigos. |

### Exemplo de `.wsb` recomendado para validação local pré-release
```xml
<Configuration>
  <Networking>Enable</Networking>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>C:\Users\Projeto3\Desktop\MIND\desapega\releases</HostFolder>
      <SandboxFolder>C:\DesapegaRelease</SandboxFolder>
      <ReadOnly>true</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell -ExecutionPolicy Bypass -Command "Start-Process 'C:\DesapegaRelease\Desapega-Setup.exe'"</Command>
  </LogonCommand>
</Configuration>
```
Checklist no Windows Sandbox: (1) instala sem pedir admin; (2) WebView2 abre sem tela branca; (3) `%LOCALAPPDATA%\Desapega` criado; (4) `diagnostics` passa `storage_db`, `dpapi_security`, `webview2`; (5) desinstalador remove atalhos e encerra `node.exe` sem erro de arquivo em uso.
