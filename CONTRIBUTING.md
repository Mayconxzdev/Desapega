# Contribuindo com o Desapega Hybrid

Este guia define as práticas de desenvolvimento, testes e qualidade para contribuições no repositório `desapega`.

---

## 1. Pré-requisitos de Desenvolvimento

- **Windows 10/11 (64 bits)** (para builds Tauri/DPAPI nativos)
- **Node.js >= 22.13.0** (`node:sqlite` nativo)
- **Rust (`stable-x86_64-pc-windows-msvc`)**, **MSVC Build Tools**, **Windows SDK** e **NSIS** (apenas para gerar `Desapega-Setup.exe`)

---

## 2. Fluxo Local

```bash
# Instalar dependências
npm install
npm --prefix frontend install

# Compilar frontend React + Vite
npm --prefix frontend run build

# Executar suíte completa de testes (execução sequencial recomendada)
node --test --test-concurrency=1 tests/*.test.js

# Diagnóstico do ambiente
npm run doctor
```

---

## 3. Regras Obrigatórias do Projeto

1. **Idioma:** código comentado e documentado em **português do Brasil**; mensagens de commit no padrão Conventional Commits em português (ex.: `feat: adiciona ...`, `fix: corrige ...`, `docs: atualiza ...`).
2. **Zero Segredos:** nunca commitar `.env`, `.sqlite`, `.db`, `data/`, sessões de navegador, cookies, tokens ou chaves privadas.
3. **Sem Contorno de Segurança:** nunca implementar ou aceitar código que tente burlar CAPTCHA, reCAPTCHA, Turnstile, 2FA ou bloqueios anti-bot. Ao detectar desafio de segurança, o sistema deve transicionar para intervenção humana assistida.
4. **Gates de Segurança:** ações ao vivo em plataformas externas (`olx`, `facebook`) devem permanecer bloqueadas por padrão (`livePublishingEnabled: false` e `homologatedOperations`) até homologação explícita.
5. **Transparência nos Relatórios:** nunca reportar testes com mocks como equivalentes a homologação em conta real.
