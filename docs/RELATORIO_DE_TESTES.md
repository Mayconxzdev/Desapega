# Relatório de homologação técnica — Desapega Hybrid v0.1.0

**Data:** 23/11/2026

## Verificações executadas neste ambiente

- `node --test tests/*.test.js`: **18 testes passaram; 0 falharam**.
- Node.js 22.16.0 e SQLite embutido disponíveis.
- A API foi exercitada via HTTP real em porta efêmera: autenticação local, produto, preparação de duas tarefas, processamento de fila e bloqueio de origem não autorizada.
- Persistência de SQLite confirmada após fechar e abrir o banco.
- Fila e rascunhos confirmados sem duplicação por produto e plataforma.
- Regras comerciais e bloqueio de ação crítica validados com mocks.
- Upload de arquivo PNG e rejeição de path traversal confirmados.

## O que NÃO foi comprovado

- Execução do Playwright com navegador real neste ambiente (módulo Playwright não está instalado).
- Gravação e replay E2E com a interface do laboratório em Windows.
- Login real, preenchimento ou publicação na OLX e no Facebook Marketplace.
- Leitura de inbox, mensagens enviadas, negociação por IA, WhatsApp ou Telegram.
- Instalação Tauri/Windows, estabilidade prolongada, atualização automática e performance em notebook de baixo recurso.

**Critério de comunicação:** Testes passando no núcleo não significam produto final pronto. Ação externa não é executada nesta entrega.
