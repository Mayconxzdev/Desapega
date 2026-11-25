# Contribuição
Ler [AGENTS.md](AGENTS.md), [especificação](docs/DESAPEGA.md) e [roadmap](docs/ROADMAP_E_HOMOLOGACAO.md). Preservar branch, checkout, dados e regras; commits Conventional Commits em português. Não alterar main/release sem solicitação.

Requisitos desenvolvimento: Windows x64, Node.js >=22.13.0 (checar SDKs; QA usou 22.23.5), MSVC/Rust stable-x86_64-pc-windows-msvc e NSIS para build nativo. Usar versões fixadas e lockfiles, npm ci e auditoria. Não instalar runtime duplicado nem alterar configuração global de npm.

Comandos existentes (confirmar package.json antes de executar):
    npm ci
    npm --prefix frontend ci
    npm --prefix frontend run build
    npm run doctor
    npm run test:homologation
    npm run test:phase2
    py -3.12 -m unittest discover -s tests -p '*_test.py'

Testar com dataDir temporário, publicação externa desabilitada e navegador QA. Usar testes físicos conforme recurso. Verificar cargo e empacotamento NSIS quando aplicável. Não usar dados comerciais em testes. Não commitar .env, SQLite, cookies, tokens, fotos pessoais, sessões ou artefatos de QA. Não instalar SDK vulnerável para contornar gate. Relatar limites e evidências em IMPLEMENTATION_STATUS.md.
