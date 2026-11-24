# Relatório de Testes no Windows — Desapega Hybrid

> **Snapshot histórico de 23/11/2026.** O candidato corrente 0.2.1 é unsigned e ainda não passou pelo ciclo completo de instalação. Consulte `IMPLEMENTATION_STATUS.md` e `quality/LOCAL_AGENT_HANDOFF.md`.

**Sistema operacional do host:** Windows 10/11 (build `10.0.26100`, x64)  
**Node.js:** `v22.22.0`  
**Artefato gerado:** `releases/Desapega-Setup.exe` (**37.437.143 bytes / 35,70 MiB**, SHA-256: `1AA7EBF76BE1DB5B5825289C7AAAC43D157927AD29BE20B81387B4910641485C`)

---

## 1. O que foi Verificado no Windows Local

1. **Diagnóstico CLI (`npm run doctor`):**
   - Node `v22.22.0`, SQLite embutido `OK`, Playwright `instalado`, `OLX/Facebook: aguardando homologação. Nenhuma publicação ao vivo habilitada.`
2. **DPAPI nativo no Sidecar (`@primno/dpapi`):**
   - Verificado em `tests/installed-and-failures.test.js` executando `src-tauri/sidecar/node.exe` com round-trip `dpapi:v1:` (`CurrentUser`).
3. **Empacotamento Tauri v2 + NSIS (`scripts/build-sidecar.mjs` + `scripts/build-installer.ps1`):**
   - Frontend React compilado em `frontend/dist`.
   - Sidecar Node.js 22 empacotado em `src-tauri/sidecar/` sem `.env`, `.sqlite` ou sessões pessoais.
   - Instalador `releases/Desapega-Setup.exe` gerado com `webviewInstallMode.type = "embedBootstrapper"` e `installMode = "currentUser"` (`PortugueseBR`).
   - Ciclos anteriores validaram instalação silenciosa (`/S /D=...`) e desinstalação silenciosa (`uninstall.exe /S`) com código `0` e `0` processos `node.exe` órfãos. *(A revalidação completa da versão `37.437.143 bytes` recém-gerada em diretório limpo é executada pelo auditor independente.)*

---

## 2. Limitações de Ambiente Windows

- **Ausência de VM Windows limpa separada:** `WindowsSandbox.exe`, Hyper-V, VirtualBox, VMware e QEMU não estão disponíveis neste host. Portanto, ainda não foi testado em uma instalação virgem do Windows sem ferramentas de desenvolvimento pré-existentes.
- **Assinatura digital (Code Signing):** `Desapega-Setup.exe` não possui certificado EV/OV comercial; o Windows SmartScreen exibirá alerta na primeira execução em máquinas de terceiros.
