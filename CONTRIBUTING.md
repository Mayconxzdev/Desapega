# Contribuição

Ler [AGENTS.md](AGENTS.md), [especificação](docs/DESAPEGA.md) e [roadmap](docs/ROADMAP_E_HOMOLOGACAO.md). Preservar branch, checkout, dados e regras; commits Conventional Commits em português. Não alterar main/release sem solicitação.

Requisitos de desenvolvimento (referência): Windows x64, Node.js >=22.13.0 (checar SDKs; QA usou 22.23.5), MSVC/Rust stable-x86_64-pc-windows-msvc e NSIS para build nativo. Recomenda-se utilizar versões fixadas, lockfiles, `npm ci` e auditorias de segurança. A adoção de runtimes adicionais ou ajustes na configuração do npm pode ser avaliada conforme a necessidade do ambiente, preferencialmente de forma isolada para preservar a configuração global.

Comandos existentes (confirmar package.json antes de executar):
    npm ci
    npm --prefix frontend ci
    npm --prefix frontend run build
    npm run doctor
    npm run test:homologation
    npm run test:phase2
    py -3.12 -m unittest discover -s tests -p '*_test.py'

Testar com dataDir temporário, publicação externa controlada (desabilitada por padrão em ensaios automatizados, podendo ser habilitada mediante validação controlada) e navegador QA. Utilizar testes físicos conforme disponibilidade de recursos. Verificar cargo e empacotamento NSIS quando aplicável. Manter dados comerciais isolados fora dos testes e não commitar .env, SQLite, cookies, tokens, fotos pessoais, sessões ou artefatos de QA. Ferramentas e dependências adicionais necessárias para executar ou diagnosticar gates podem ser avaliadas e instaladas de forma auditada e isolada conforme pertinência. Relatar limites e evidências em IMPLEMENTATION_STATUS.md.
