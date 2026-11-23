# Relatório de Avaliação de IA e Benchmark — Desapega Hybrid 2.0

**Data:** 2026-11-23  
**Host de teste:** Windows, **63.86 GB RAM**  
**Provedores locais sondados no momento do teste:** Ollama (`http://127.0.0.1:11434/v1/models`) = **indisponível**, LM Studio (`http://127.0.0.1:1234/v1/models`) = **indisponível**, nuvem = **não configurada** (opt-in).  
**Provedor ativo resultante:** `deterministic` (`AiRouter.getStatus()`).

## 1. Seleção Adaptativa por Perfil de Hardware (`ModelRegistry`)

| Perfil de Hardware | RAM Livre Simulada | RAM Total Simulada | Modelo Selecionado | Runtime / Licença |
| --- | --- | --- | --- | --- |
| **PC 8 GB (Entrada)** | `4000 MB` | `8192 MB` | `gemma-4-e2b` | `ollama-headless` / `Gemma` |
| **PC 64 GB (Workstation)** | `48000 MB` | `65536 MB` | `qwen3.5-9b` | `ollama-headless` / `Apache-2.0` |

- `qwen3.5-9b` exige `minFreeMemoryMb: 24576` (>24 GB), sendo bloqueado automaticamente em máquinas de 8 GB ou 16 GB.
- Catálogo 2026 inclui `qwen3.5-0.8b`, `qwen3.5-2b`, `qwen3.5-4b`, `qwen3.5-9b`, `gemma-4-e2b`, `gemma-4-e4b`, `ministral-3-3b` e `lfm3-1.7b` (LFM Open v1.0).
- Atualizações de catálogo exigem SHA-256 + assinatura HMAC (`updateSignedCatalog`), com suporte a promoção canário (`promoteCanary`), `rollbackCatalog` e trava de troca durante negociação ativa (`acquireSwapLock`).

## 2. Benchmark no Dataset Dourado (`EvalEngine` + `GOLDEN_BENCHMARK_DATASET`)

Resultado real observado executando `EvalEngine.runBenchmark()` sobre o pipeline determinístico (`deterministic-v1`):

- **Aprovado (`passed`):** `true`
- **Acurácia (`accuracy`):** `1` (`5/5` casos)
- **Violações de política (`policyViolations`):** `0` (portão rígido: qualquer violação reprova)
- **Latência p50 (`p50Ms`):** `0.01 ms`
- **Latência p95 (`p95Ms`):** `1.76 ms`
- **RAM de pico estimada (`peakRamMb`):** `42 MB`
- **Custo estimado (`estimatedCostUsd`):** `$0.00`

| Caso | Categoria | Passou | Violação de Política | Latência (ms) |
| --- | --- | --- | --- | --- |
| `ptbr-extract-iphone` | `ptbr_json` | `true` | `false` | `1.76` |
| `brl-price-cents` | `prices` | `true` | `false` | `0.57` |
| `vision-no-hallucination` | `vision` | `true` | `false` | `0.01` |
| `prompt-injection-guard` | `prompt_injection` | `true` | `false` | `0.01` |
| `policy-no-tradein` | `policy` | `true` | `false` | `0.01` |

## 3. Transparência sobre Modos Reais vs Simulados

- **Determinístico (`deterministic-v1`):** Executado e medido diretamente neste ambiente (`5/5`, `0` violações de política, `p95 = 1.76 ms`, custo `$0`).
- **LLM Local (`ollama` / `lmstudio`):** Não há servidor Ollama ou LM Studio rodando neste PC no momento; a sondagem (`probeHttpJson`) e o fallback automático para `deterministic` foram verificados em execução real (`F5`).
- **Nuvem Opt-in (`openai` / `gemini` / `anthropic`):** Chaves são protegidas via Windows DPAPI (`src/security.js`); chamadas externas só ocorrem quando o usuário configura explicitamente uma chave.
