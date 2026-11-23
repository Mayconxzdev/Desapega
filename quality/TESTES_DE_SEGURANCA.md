# Auditoria de Segurança e Cadeia de Suprimentos — Desapega Hybrid 2.0

**Data:** 23/11/2026  
**Branch de auditoria:** `audit/desapega-2.0-qa` (tag de backup: `backup/pre-audit-2026-11-23` em `3168586`)  
**Escopo:** Cadeia de suprimentos (`npm audit`, `cargo audit`), varredura de segredos no working tree e histórico Git, superfície HTTP/IPC (`src/server.js`, `src-tauri/tauri.conf.json`), criptografia DPAPI (`src/security.js`) e defesa contra prompt injection (`src/sales/negotiation.js`).

---

## 1. Resumo Executivo

- **Vulnerabilidades P0 (Bloqueadores):** **0**
- **Vulnerabilidades P1 (Críticas):** **0**
- **Achados P2 (Importantes / Endurecimento):** **4**
- **Achados P3 (Melhorias):** **1**

---

## 2. Cadeia de Suprimentos (Supply-Chain)

| Alvo | Comando | Resultado |
|---|---|---|
| Raiz Node.js (`package.json`) | `npm audit --json` | **0 vulnerabilidades** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`) |
| Frontend React (`frontend/`) | `npm --prefix frontend audit --json` | **0 vulnerabilidades** (`info: 0, low: 0, moderate: 0, high: 0, critical: 0`) |
| Rust / Tauri (`src-tauri/Cargo.lock`) | `cargo audit` (471 crates) | **6 avisos** (`1` unsound em `glib 0.18.5` `RUSTSEC-2024-0429` + `5` `unmaintained`: `chrono 0.4.45`, `proc-macro-error 1.0.4`, `zbus_names 4.3.5`, `zvariant 5.15.1`, `zvariant_derive 5.15.1`) |

> **Nota sobre `cargo audit`:** `glib`, `zbus_names` e `zvariant` são dependências transitivas Linux/GTK do ecossistema Tauri e não são compiladas no binário Windows (`x86_64-pc-windows-msvc`).

---

## 3. Varredura de Segredos (Histórico Git e Working Tree)

- **Histórico Git (`git log --all --name-only`):** Nenhum arquivo `.env`, `.sqlite`, `.pem`, `.key`, credencial ou sessão pessoal comitado.
- **Varredura por regex (`src/`, `frontend/src/`, `src-tauri/src/`, `docs/`):** Nenhuma chave de API (`sk-*`, `AIza*`, `ghp_*`, `xoxb-`) ou chave privada (`BEGIN PRIVATE KEY`) encontrada em texto claro.
- **Destino GitHub (`https://github.com/Mayconxzdev/Desapega.git`):** Repositório acessível e não vazio (`refs/heads/main` em `0bc391e77409aa1b9451f1c526b11de0d1d2490a`), com credenciais HTTPS configuradas para `Mayconxzdev` via Git Credential Manager.

---

## 4. Auditoria de Controles de Segurança

### 4.1 Servidor Local (`src/server.js`)
- **Binding:** Loopback estrito (`127.0.0.1:4177`).
- **Host & Origin (`ensureLocal`, linhas 86–110):** Rejeita com HTTP `403` qualquer `Host` ou `Origin` fora de `127.0.0.1:<port>`, `localhost:<port>`, `tauri://localhost`, `http://tauri.localhost`.
- **Sessão & CSRF (`desapega_session`, linhas 256–295):** Token aleatório de 32 bytes (`randomBytes(32).toString('hex')`), cookie `HttpOnly; SameSite=Strict` (ou header `x-desapega-session`), retornando `401` sem sessão válida.
- **Headers:** `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, CSP `default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'`.

### 4.2 Tauri Desktop (`src-tauri/tauri.conf.json`)
- **CSP (linha 27):** `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:4177 ws://127.0.0.1:4177; object-src 'none'; frame-ancestors 'none'`. Sem `unsafe-inline` ou `unsafe-eval` em `script-src`.
- **IPC (`withGlobalTauri`, linha 13):** Habilitado (`true`).

### 4.3 Criptografia e Redação (`src/security.js`)
- **DPAPI (`encryptSecret`/`decryptSecret`, linhas 56–111):** Usa `@primno/dpapi` (`CurrentUser` scope) no Windows, prefixo `dpapi:v1:`, e fallback AES-256-GCM (`local:v1:`) com chave aleatória em `.local-key` (`0o600`) quando `dataDir` é fornecido.
- **Redação (`redactSecrets`, linhas 136–181):** Redige tokens (`sk-`, `AIza`, `ghp_`), headers `Bearer`/`Basic`, cookies de sessão (`desapega_session`, `c_user`, `xs`, `fr`, `datr`) e chaves sensíveis antes de gravar logs/evidências.

### 4.4 Prompt Injection (`src/sales/negotiation.js`)
- **`detectPromptInjection` (linhas 5–26):** Neutraliza padrões comuns de injeção em pt-BR e inglês e substitui por `[Conteúdo bloqueado por política de segurança]`. Decisões de preço mínimo, desconto e fechamento permanecem protegidas deterministicamente em `assessOffer` (`src/policy.js`) e exigem aprovação humana.

---

## 5. Pendências Classificadas (P0 / P1 / P2 / P3)

| Severidade | Local | Descrição | Mitigação Recomendada |
|---|---|---|---|
| **P2** | `src-tauri/tauri.conf.json:13` | `withGlobalTauri: true` expõe `window.__TAURI__` globalmente na webview | Definir `false` se o frontend não precisar de `__TAURI__` global, mantendo apenas HTTP loopback autenticado |
| **P2** | `src-tauri/Cargo.lock` | `cargo audit` reporta `glib 0.18.5` (`RUSTSEC-2024-0429` unsound) e 5 crates `unmaintained` | Atualizar dependências Tauri quando houver release upstream; impacto nulo no target Windows MSVC |
| **P2** | `src/security.js:48` | Se DPAPI falhar **e** `dataDir` não for informado, `getFallbackKey()` usa seed determinística (`hostname\|username`) | Exigir `dataDir` ou `DESAPEGA_SECRET_KEY` em produção fora de testes |
| **P2** | `src/sales/negotiation.js:5-26` | `detectPromptInjection()` usa apenas lista fixa de regex (passível de ofuscação caso chegue a um LLM) | Nunca passar transcrição bruta de comprador como instrução `system` ao LLM; manter `assessOffer` determinístico como gate final |
| **P3** | `src/server.js:248`, `tauri.conf.json:27` | `style-src 'self' 'unsafe-inline'` permite estilos inline | Migrar estilos inline residuais do JSX para classes CSS e remover `'unsafe-inline'` |
