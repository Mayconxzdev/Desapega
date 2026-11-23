# Histórico e Relatório de Testes — Desapega Hybrid

> **Nota de atualização:** Este documento preserva o registro da entrega inicial (`v0.1.0`) e aponta para o relatório unificado atual da Fase 8 em [`docs/RELATORIO_DE_HOMOLOGACAO.md`](RELATORIO_DE_HOMOLOGACAO.md).

## Estado Atual (23/11/2026)

- **`npm test` (`node --test tests/*.test.js`):** **40/40 testes passaram, 0 falharam** (`duration_ms ~3976ms`), incluindo testes unitários, de integração HTTP/SQLite/DPAPI/WhatsApp e **3 testes E2E em Chrome headless real** contra o laboratório `/lab` (`tests/teach-e2e.test.js` e `tests/e2e-sales-flow.test.js`).
- **`npm run doctor`:** Node `v22.22.0`, SQLite embutido `OK`, Playwright `instalado`, `OLX/Facebook: aguardando homologação. Nenhuma publicação ao vivo habilitada.`
- **Detalhes completos e tabela unificada de homologação:** consulte [`docs/RELATORIO_DE_HOMOLOGACAO.md`](RELATORIO_DE_HOMOLOGACAO.md).

---

## Registro Histórico — Entrega Inicial (v0.1.0)

Na entrega inicial (pré-Tauri/Baileys/E2E), a suíte executava 18 testes unitários/API sem Playwright instalado. Todos os itens então listados como pendentes de implementação (Playwright, Tauri v2 + NSIS, WhatsApp Baileys, DPAPI, IA adaptativa e E2E no `/lab`) foram implementados posteriormente, restando apenas a homologação em contas reais de OLX, Facebook Marketplace e pareamento WhatsApp em aparelho físico.
