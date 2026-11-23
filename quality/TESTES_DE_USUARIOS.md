# Testes de Usuários (8 Personas + Layout/Escala/Teclado) — Desapega Hybrid 2.0

**Executor:** `critic-qa`  
**Data:** 23/11/2026 (Rodada 1 pré-correções → Rodada 2 pós-Fase 2 → Rodada 3 Final)  
**Suíte executada:** [`tests/persona-ux-e2e.test.js`](file:///c:/Users/Projeto3/Desktop/MIND/desapega/tests/persona-ux-e2e.test.js)  
**Comando:** `node --test --test-concurrency=1 tests/*.test.js`  
**Ambiente real:** `src/server.js` em porta efêmera (`127.0.0.1:0`) com `dataDir` isolado servindo o build real `frontend/dist`, controlado por **Google Chrome headless via Playwright** (sem bypass por chamadas internas de store para simular UX).

---

## 1. Evolução Rodada 1 → Rodada 2 → Rodada 3 (Final)

| Métrica | Rodada 1 (Pré-Correções) | Rodada 2 (Pós-Fase 2) | Rodada 3 (Final) |
| --- | --- | --- | --- |
| Subtestes Playwright (8 Personas + Layout) | **3 / 8** | **7 / 8** | **8 / 8 (100%)** |
| Erros JS não capturados (`pageerror`) | **0** | **0** | **0** |
| Overflow horizontal (`1366×768`, `1920×1080`, `125%`, `150%`) | **0 px** | **0 px** | **0 px** |
| Suíte completa (`node --test --test-concurrency=1 tests/*.test.js`) | — | **75 / 77** | **77 / 77 (0 falhas, 68,7s)** |

---

## 2. Matriz de Layout, Escala e Acessibilidade por Teclado

| Viewport / Escala | Abas testadas | Overflow Horizontal | Foco por Teclado (`Tab`) | Erros JS (`pageerror`) | Status |
| --- | --- | --- | --- | --- | --- |
| `1366×768` @ `100%` | Todas as 7 abas | `0 px` | OK (`BUTTON`/`INPUT` focado) | 0 | **PASSOU** |
| `1920×1080` @ `100%` | Todas as 7 abas | `0 px` | OK | 0 | **PASSOU** |
| `1366×768` @ `125%` (`1093×614` efetivo) | Todas as 7 abas | `0 px` | OK | 0 | **PASSOU** |
| `1366×768` @ `150%` (`911×512` efetivo) | Todas as 7 abas | `0 px` | OK | 0 | **PASSOU** |

---

## 3. Resultados Finais por Persona (Rodada 3 — 8/8 Aprovados)

| Persona | Cenário testado na UI real | Rodada 1 | Rodada 3 (Final) | Evidência verificada |
| --- | --- | --- | --- | --- |
| **1 — Vendedor iniciante** | First-run `SetupWizard` Etapas A–G, ignorar OLX/FB (`skipped` ≠ `done`), confirmar regras e acessar painel | PASSOU | **PASSOU** | Sem estados técnicos crus; `Ignorar por enquanto` mantém pill `skipped`. |
| **2 — Vendedor ocupado** | Conversas com comprador real (`Carlos Comprador`), resposta manual via UI, aprovação pendente e botão `Pausar automação` → `Retomar automação` | FALHOU | **PASSOU** | Nome real do comprador, badge pt-BR (`Aberta`), bolha outbound correta e alternância `Pausar`/`Retomar`. |
| **3 — Notebook 8 GB** | Selecionar `Sem IA (Modo determinístico offline)` em `Configurações`, salvar e recarregar página | FALHOU | **PASSOU** | Modo `deterministic` persiste após `page.reload()`. |
| **4 — PC potente** | Inspecionar `ModelRegistry` (`qwen3.5-0.8b`+), clicar `Executar benchmark (EvalEngine)` e verificar tabela `Capacidades` | FALHOU | **PASSOU** | Tabela `ModelRegistry` renderiza com compatibilidade real, `EvalEngine` executa sem 404 e tabela `Capacidades por Plataforma e Operação` renderiza. |
| **5 — WhatsApp pessoal** | Desmarcar modo dedicado na Etapa E e verificar ocultação do campo robô + aviso do chat `Você` / `Desapega,` | PASSOU | **PASSOU** | Aviso de invocação `Desapega,` no chat `Você` exibido claramente. |
| **6 — Número dedicado** | Modo dedicado ativo por padrão, ambos os campos visíveis e validação amigável ao parear sem número | PASSOU | **PASSOU** | Validação amigável confirmada. |
| **7 — Vários celulares** | Cadastrar 3 celulares via formulário UI (com bateria `"89%"`, `minPrice`, cidade, bairro), preparar OLX+FB / só OLX e conferir `Anúncios` | FALHOU | **PASSOU** | Títulos reais, datas formatadas e metadados persistidos no SQLite (`metadata_json`). |
| **8 — Usuário pouco experiente** | Criar backup em `Configurações` e conferir nome do arquivo + botão `Restaurar` | FALHOU | **PASSOU** | Nome real do arquivo `.json` e data formatada exibidos corretamente. |
