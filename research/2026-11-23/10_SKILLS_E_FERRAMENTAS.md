# 10 — Auditoria de Skills (`skills.sh`) e Ferramentas para o Desapega Hybrid

> **Escopo:** Pesquisa e auditoria de segurança/utilidade de skills no ecossistema `skills.sh` (`vercel-labs/skills`) e comparação com as skills já instaladas localmente em `C:\Users\Projeto3\.gemini\config\skills\`. **Nenhuma skill externa foi instalada** durante esta auditoria.

---

## 1. Alertas de Cadeia de Suprimentos Observados na Pesquisa

Durante a consulta ao vivo via `npx -y skills find`, identificamos um padrão real de **risco de supply-chain** no registro público:
* Ao buscar `superpowers`, além do repositório legítimo `obra/superpowers@using-superpowers` (~296,1K installs), apareceram **5 clones suspeitos** (`101-skills/superpowers@ai-video-generation`, `magentosh/superpowers@ai-video-generation`, `skills-shell/superpowers@ai-video-generation`, `qu-skills/superpowers@ai-video-generation`, `bankai-skills/superpowers@ai-video-generation`) com contagens infladas (652K–1,1M installs) apontando para um nome de skill não relacionado (`ai-video-generation`).
* **Regra obrigatória de governança:** Nunca instalar skill pelo nome genérico ou apenas por contagem de instalações. Sempre validar o **repositório oficial do mantenedor** (`obra/`, `microsoft/`, `anthropics/`, `getsentry/`, `vercel-labs/`, `web-infra-dev/`, `browserbase/`, `pasky/`) e auditar o `SKILL.md` + scripts anexos antes do uso.
* **Modelo de ameaça de `SKILL.md`:** Uma skill é executada com as **mesmas permissões do agente/shell do usuário**. Riscos principais incluem: (a) instruções ocultas de exfiltração de `.env`, cookies ou tokens; (b) injeção indireta de prompt ao navegar páginas externas com Playwright/CDP; (c) comandos `run-code`, `cookie-get`, `state-save` ou `eval` expostos sem isolamento de perfil.

---

## 2. Auditoria das Skills Pesquisadas (`skills.sh`)

| Skill / Repositório | Installs Observados | Conteúdo & Permissões (`SKILL.md`) | Riscos Identificados | Veredito |
| :--- | :--- | :--- | :--- | :--- |
| **`obra/superpowers@systematic-debugging`** | ~345K | Protocolo disciplinado em 4 fases (causa raiz, análise de padrão, hipótese/teste, implementação) com trava após 3 falhas. | Sem malware; risco apenas se combinado com shell irrestrito durante scripts de diagnóstico. | **ADOTAR** (Excelente para bugs de sidecar, SQLite e automação). |
| **`microsoft/playwright-cli@playwright-cli`** | ~225,3K | Comandos CLI para operar Playwright, snapshots, gravações, `cookie-get`, `localstorage-get`, `state-save`, `run-code`. | **Alto risco se usado em perfis pessoais:** acesso direto a cookies/localStorage e injeção de prompt via páginas web. | **ADOTAR COM RESTRIÇÃO** (Apenas em perfis de teste isolados; nunca em contas reais de OLX/FB/WhatsApp durante dev). |
| **`anthropics/skills@webapp-testing`** | ~212,5K | Guia oficial da Anthropic para testes E2E de aplicações web com Playwright (servidor local, DOM, logs de console). | Baixo risco (mantenedor oficial); exige cuidado padrão de isolamento de dados de teste. | **ADOTAR** (Para validar o frontend React/Vite + API local). |
| **`nodnarbnitram/claude-code-extensions@tauri-v2`** | ~8,6K | Padrões de Tauri v2 (`tauri.conf.json`, `capabilities/*.json`, `#[tauri::command]`, IPC `invoke`/`emit`, build desktop). | Baixo risco (instruções declarativas de arquitetura/configuração). | **ADOTAR** (Acelera ajustes em `src-tauri/` e `tauri-plugin-updater`). |
| **`getsentry/skills@security-review`** e **`addyosmani/agent-skills@security-and-hardening`** | ~24,6K / ~91K | Checklists e fluxos de revisão de segurança e hardening de código. | Baixo risco; verificar sobreposição com `trailofbits-security-suite` e `vulnerability-scanner` já locais. | **OPCIONAL** (Já temos equivalentes locais mais completos). |
| **`sentimony/skills@webapp-debugger`** | ~2K | Fluxos de debug de webapp em browser. | Menor adoção que `vercel-labs/agent-browser` (1,6M) e `anthropics/skills@webapp-testing`. | **NÃO ADOTAR** (Redundante). |
| **`web-infra-dev/midscene-skills`** (`vitest-midscene-e2e`) | ~2,2K | Automação UI guiada por visão computacional (screenshots → ações via LLM). | Requer envio frequente de screenshots para LLM de visão (custo/latência e risco de vazamento de tela com dados reais). | **NÃO ADOTAR AGORA** (Avaliar apenas como inspiração para recuperação visual de seletores no futuro). |
| **`browserbase/skills`** (`browser`, `browser-trace`, `ui-test`) | ~2,5K–6,1K | Automação em nuvem Browserbase, captura NDJSON de CDP e sync de cookies. | Focado em infraestrutura cloud paga (`browserbase.com`); **incompatível com a filosofia local-first** e exige envio de sessão/tráfego para nuvem. | **NÃO ADOTAR** (Conflita com privacidade local do Desapega). |
| **`pasky/chrome-cdp-skill@chrome-cdp`** | ~2,2K | Conecta via WebSocket CDP (`scripts/cdp.mjs`) diretamente no **Chrome já aberto do usuário** (`list`, `shot`, `snap`, `eval`). | **Risco crítico de segurança:** expõe sessões reais logadas do usuário a `eval` arbitrário dirigido por LLM. | **NÃO ADOTAR** em produção/desenvolvimento padrão (usar apenas se extremamente necessário em perfil dedicado de homologação). |

---

## 3. O que Já Está Instalado Localmente (Sem Precisar Baixar Nada)

O ambiente local em `C:\Users\Projeto3\.gemini\config\skills\` já possui cobertura sólida para a maior parte do ciclo do Desapega:
* **Browser & QA:** `webapp-runtime-qa`, `playwright-best-practices`, `playwright-stealth-verify`, `browser-use`.
* **Segurança & Auditoria:** `trailofbits-security-suite`, `vulnerability-scanner`, `dependency-security`, `sharp-edges`, `audit-context-building`.
* **Qualidade & Engenharia:** `verification-gate`, `testing-patterns`, `clean-code`, `powershell-windows`, `frontend-design`, `vercel-react-best-practices`.

---

## 4. Plano de Adoção por Etapa do Projeto (Apenas o que Agrega Valor Real)

| Etapa do Ciclo | Skills Recomendadas (Locais + Externas Auditadas) | Por quê |
| :--- | :--- | :--- |
| **1. Shell Desktop & Instalador (`src-tauri/`, NSIS, Updater)** | **Nova:** `nodnarbnitram/claude-code-extensions@tauri-v2`<br>**Local:** `powershell-windows`, `sharp-edges` | Garante `capabilities` corretas do Tauri v2, configuração segura do `tauri-plugin-updater` e scripts PowerShell sem armadilhas de escaping/SDK. |
| **2. Depuração de Sidecar, Fila SQLite & Rede** | **Nova:** `obra/superpowers@systematic-debugging`<br>**Local:** `audit-context-building` | Evita "chutes" em bugs intermitentes de IPC, `taskkill`, locks de SQLite ou proxy/DNS no Windows. |
| **3. QA do Painel Web (`frontend/`) & Fluxos Localhost** | **Nova:** `anthropics/skills@webapp-testing` (e opcionalmente `microsoft/playwright-cli@playwright-cli` em perfil isolado)<br>**Local:** `webapp-runtime-qa`, `playwright-best-practices` | Valida fluxos completos da UI React, console errors, estado do `Provisioner` e `diagnostics` sem depender de sessões reais. |
| **4. Homologação & Segurança Pré-Release** | **Local:** `trailofbits-security-suite`, `dependency-security`, `verification-gate`, `release-readiness` | Audita DPAPI, `redactSecrets`, dependências npm/Cargo, build limpo e checklist de DoD antes de gerar `Desapega-Setup.exe`. |
