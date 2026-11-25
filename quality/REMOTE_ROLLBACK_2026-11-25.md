# Evidência — recuperação de IR e regressão Windows (25/11/2026)

Fonte normativa: docs/DESAPEGA.md, CONTRATOS_E_ARQUITETURA.md, ROADMAP_E_HOMOLOGACAO.md. SERVIDOR / Projeto3, branch hybrid-3-resilience, HEAD 4b42544, checkout local já modificado; nenhum reset, commit, push, merge ou release.

## Implementação
- src/browser/publish-procedure-memory.js: após falha de recompilação da revisão vigente, quarentena e tentativa de recompilação das revisões históricas do mesmo escopo previamente verificadas; inclui revisões superseded e antigas quarentenas com motivo explícito de falha de revalidação. Reconfere versão/estado após await. Não usa seletores ou dados de produto persistidos. Não promove até efeito verificado; preserva gate de commit e verificação independente. Histórico limitado ao TTL e retenção existentes.
- src/platforms/adapters.js: caminho de rollback integrado ao fluxo browser-first existente, retorno procedureSource=learned-rollback, não altera autorização.
- tests/phase1-publish-rollback.test.js: TDD falhou antes da implementação, depois passou. Chromium físico com rotas interceptadas, ambas plataformas, rejeição de campo obrigatório desconhecido, ausência de promoção após evidência negativa, requalificação com prova sintética explícita.
- tests/phase1-learned-publish.test.js: estende a jornada existente com alteração de rótulo e retorno ao layout anterior, efeito verificado na fixture, nova revisão e contagem de commits. Primeiro teste de integração falhou (discovered em vez de learned-rollback); corrigido.
- src/config.js: elimina detecção incorreta de modo empacotado por localização genérica do node.exe; Tauri define DESAPEGA_PACKAGED=1 em src-tauri/src/lib.rs. Modo dev com Node instalado em Program Files voltou a usar dataDir correto.
- tests/native-dialog-live.test.js: aceita os dois executores FlaUI já permitidos no runtime; continua exigindo seleção física dos arquivos, readback e rejeição de perfil alheio. Nenhuma alteração de segurança no executor.

## Evidência nova
- Primeira regressão: Node 26.11.1, 312/314, 92 arquivos, 2 falhas, 0 ignorados/cancelados/TODO; config (detecção empacotado) e ausência de DESAPEGA_FLAUI_TEST_ROOT. Log %TEMP%/desapega-remote-baseline-20261125.log. Execução iniciou antes das alterações, não constitui snapshot imutável.
- Após correções: testes de rollback/descoberta/fencing 6/6, 0 falhas, exit 0, log %TEMP%/desapega-rollback-focused-20261125.log.
- Config + diálogos Windows 9/9, 0 falhas, exit 0, log %TEMP%/desapega-config-native-final-20261125.log. Executores observados win32-exact-controls e flaui. Helper QA FlaUI 5.0.0 protocolo 2, SHA-256 verificado pelo runtime, escopo lab-only.
- Python 3/3 e frontend Vite build exit 0. git diff --check exit 0 (avisos de CRLF).
- Sidecar isolado Node 22.23.5, Agent Browser 0.44.0 auditado incluído. %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/sidecar-remote-rollback-20261125. Build e smoke exit 0; preparation pronto, localReady true, browser e security prontos, commercialReady false, zero perfis de diagnóstico remanescentes, processo próprio encerrado. Logs remote-rollback-sidecar-20261125.log e remote-rollback-sidecar-smoke-20261125.log no qa-local. Não é NSIS.

## Limites
A06: rollback de publicação simples aprovado em fixture; não é rollback universal, não mede desempenho real. P0: leitura normativa, textos dos 15 SVGs e inventário do código, auditoria dirigida, não revisão linha a linha de todo o repositório. P1/P2/P3/P4/P5/P6/P7/P8 permanecem parcialmente implementados conforme roadmap; não houve login, anúncio, atendimento, venda real, novo instalador ou promoção de SDK vulnerável. Sem alteração nas permissões comerciais. Regressão integral adicional concluída com Node 22.23.5 e helper QA: 315/315, 93 arquivos, 0 falhas/cancelados/ignorados/TODO, exit 0, 225988.6633 ms. Log %LOCALAPPDATA%/Desapega-QA-20261124/qa-local/remote-rollback-final-20261125.log. O ajuste do teste FlaUI ocorreu durante a execução e foi também validado separadamente.
