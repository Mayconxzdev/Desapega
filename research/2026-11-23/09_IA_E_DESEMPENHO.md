# 09 — IA Local vs Nuvem, Roteamento por Tarefa e Desempenho

> **Escopo:** Análise comparativa de runtimes locais (`Ollama`, `llama.cpp`, `LM Studio`), modelos compactos em `pt-BR`, modelos multimodais/visão leves para fotos de celular e provedores em nuvem (`Gemini`, `OpenAI`, `Anthropic`, `Groq`), além de arquitetura de roteamento híbrido baseada no hardware real observado e no código atual (`src/ai/router.js`).

---

## 1. Medição Real do Ambiente Atual (Este PC)

Levantamento read-only realizado nesta máquina em 23/11/2026:
* **SO:** Microsoft Windows Server 2025 Standard (`10.0.26100`)
* **CPU:** Intel(R) Xeon(R) CPU E5-2680 v4 @ 2.40GHz (**14 núcleos físicos / 28 threads**)
* **RAM:** **63,86 GB totais** (~**36,32 GB livres** no momento da coleta)
* **GPU:** Microsoft Remote Display Adapter / Adaptador de Vídeo Básico da Microsoft (**sem GPU dedicada CUDA/Vulkan** — inferência local 100% em **CPU + RAM**)
* **Ollama:** Instalado (`v0.31.1` em `C:\Users\Projeto3\AppData\Local\Programs\Ollama`), **0 modelos baixados** (`%USERPROFILE%\.ollama\models\manifests` inexistente).
* **Achado operacional crítico:** Ao executar `ollama list`, o binário tentou iniciar a interface desktop (`app_windows.go: starting ui server`) e falhou com `Failed to start: Unable to init instance: Unspecified error` / `timed out waiting for server to start` em sessão RDP/Server.
  * **Impacto para o Desapega:** Em sessões Windows sem aceleração gráfica ou headless, depender do tray app do Ollama pode falhar; o diagnóstico/usuário deve preferir `ollama serve` em segundo plano ou `llama-server` (`llama.cpp`) gerenciado.

---

## 2. Comparativo de Runtimes Locais no Windows (CPU/RAM vs GPU)

Todos os três usam `llama.cpp` por baixo para GGUF, mas diferem em sobrecarga e controle operacional:

| Critério | **Ollama** | **llama.cpp (`llama-server`)** | **LM Studio** |
| :--- | :--- | :--- | :--- |
| **Velocidade CPU/RAM** | Próxima ao `llama.cpp` (~2–5% de overhead). | **Mais rápido** (zero overhead de daemon/Electron, controle fino de `-t`, `--mlock`, NUMA). | Ligeiramente mais pesado com GUI aberta; bom via `lms daemon`. |
| **Consumo de RAM base** | Baixo (~100–200 MB além do modelo). Contexto padrão conservador (4K). | **Mínimo** (~50–100 MB além do modelo). | Maior quando a UI Electron está aberta (~400–800 MB extras). |
| **API OpenAI-compatível** | Sim (`http://127.0.0.1:11434/v1`). | Sim (`http://127.0.0.1:8080/v1`). | Sim (`http://127.0.0.1:1234/v1`). |
| **UX para usuário final** | **Alta** (CLI simples + serviço), mas app desktop pode falhar em RDP/Server. | **Baixa** se exposto ao usuário; **Excelente** se embutido/gerenciado pelo app. | **Muito alta** para entusiastas (interface visual + sliders de RAM/GPU). |
| **Veredito Desapega** | **Recomendado** como runtime local primário (já integrado em `src/ai/router.js`). | Ideal para **fallback avançado/embutido** no futuro em PCs sem Ollama. | **Manter suporte** via `127.0.0.1:1234/v1` (já suportado). |

---

## 3. Modelos Locais Compactos (`pt-BR` e Visão para Fotos de Celular)

### 3.1. Modelos Texto/JSON em `pt-BR` (Quantização `Q4_K_M`)
*Nota: Em CPUs comuns de usuários finais (4–8 núcleos, 8–16 GB RAM, sem GPU), a banda de memória DDR4/DDR5 limita o decode a ~8–25 tok/s em modelos 3B–4B e ~4–12 tok/s em 7B–8B.*

| Modelo | Tamanho em Disco (`Q4_K_M`) | RAM Mínima Recomendada (Sistema) | Qualidade `pt-BR` & JSON Estruturado | Latência Estimada (CPU-only) | Indicação no Desapega |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Qwen2.5 3B Instruct** *(atual default no `router.js`)* | ~2,0 GB | **8 GB** (consome ~2,8–3,5 GB com contexto 4K) | Boa para títulos, tags e extração simples; ocasional erro em JSON complexo. | ~15–25 tok/s (~1,5–3s por resposta curta) | **Bom padrão leve** para PCs de 8 GB. |
| **Qwen3 4B / 8B** | ~2,6 GB (4B) / ~5,0 GB (8B) | **8 GB** (4B) / **16 GB** (8B) | **Excelente** em português, raciocínio e JSON estrito; modo `no_think` reduz latência. | ~10–18 tok/s (4B) / ~5–10 tok/s (8B) | **Upgrade recomendado** sobre Qwen2.5 3B em 8–16 GB RAM. |
| **Gemma 3 4B (IT)** | ~2,8–3,3 GB | **8–12 GB** | Muito bom em `pt-BR` natural (respostas humanizadas de atendimento) + **visão nativa**. | ~12–20 tok/s | **Melhor candidato tudo-em-um (texto + foto)** para 8–16 GB RAM. |
| **Llama 3.2 3B** | ~2,0 GB | **8 GB** | Rápido, porém `pt-BR` e JSON são inferiores ao Qwen2.5/Qwen3 no mesmo porte. | ~18–28 tok/s | Apenas fallback se já instalado. |

### 3.2. Modelos Multimodais / Visão Leves (Inspeção de Fotos de Produtos)
Fotos de celular (1–4 MB) precisam ser **redimensionadas determinísticamente** antes da inferência (ex.: `768px` ou `1024px` no maior lado via `sharp`/`jimp`) para evitar estouro de tokens visuais e latência excessiva em CPU.

| Modelo Visão Local | VRAM/RAM Extra (com projetor visual) | Pontos Fortes | Limitações em CPU-only |
| :--- | :--- | :--- | :--- |
| **Gemma 3 4B (Multimodal)** | ~3,5–4,5 GB RAM | Texto + imagem no mesmo modelo, ótimo para identificar categoria, marca, estado de conservação e defeitos visíveis em `pt-BR`. | Processamento de imagem em CPU leva ~3–8s por foto. |
| **Qwen2.5-VL 3B / 7B** | ~3,0 GB (3B) / ~6,0 GB (7B) | **Melhor OCR** (etiquetas, modelos de celular, caixas, notas fiscais, especificações). | 7B é pesado para PCs de 8 GB sem GPU. |
| **Moondream2 (~1.86B)** | ~2,0–2,5 GB RAM | Ultraleve, responde em milissegundos/segundos curtos em edge. | Inglês nativo; qualidade inferior em `pt-BR` e JSON estruturado. |

---

## 4. Comparativo de Provedores em Nuvem (Referência 2025–2026)

| Provedor / Modelo | Custo Input / Output (por 1M tokens) | Latência (TTFT) | Visão (Fotos) | Confiabilidade & Observações |
| :--- | :--- | :--- | :--- | :--- |
| **OpenAI `gpt-4o-mini`** | ~$0,15 / ~$0,60 | ~0,4s – 1,7s | Sim (alta precisão) | Altíssima estabilidade, JSON mode/Structured Outputs maduro, ótimo custo-benefício. |
| **Google `gemini-2.5-flash`** *(ou `2.0-flash` já no `router.js`)* | ~$0,30 / ~$2,50 (`2.5-flash`) | ~0,7s – 1,4s | Sim (nativo, excelente em fotos) | Melhor janela de contexto (1M), ótimo para analisar múltiplas fotos + catálogo. |
| **Anthropic `claude-3-5-haiku`** | ~$0,80 / ~$4,00 | ~0,1s – 0,5s | Sim | Excelente redação em `pt-BR` e seguimento de regras, porém ~5× mais caro no output que `gpt-4o-mini`. |
| **Groq (LPU — modelos open)** | ~$0,075–$0,15 / ~$0,30–$0,60 | **< 0,5s E2E** (>300 tok/s) | Limitado aos modelos hospedados | Melhor latência absoluta para chat em tempo real; sujeito a rate limits no tier gratuito. |

> **Estimativa de custo real no Desapega:** Um anúncio completo (1–3 fotos redimensionadas + extração JSON + geração de título/descrição, ~2.500 tokens input + 400 tokens output) custa **< US$ 0,001** no `gpt-4o-mini` ou `gemini-2.5-flash` — ou seja, **1.000 anúncios por menos de US$ 1,00**.

---

## 5. Arquitetura de Roteamento por Tarefa (Regras Determinísticas Primeiro)

O `src/ai/router.js` atual já implementa uma excelente proteção de hardware (`LOW_RAM_BYTES = 8 GB`) e fallback determinístico (`deterministicChat`, `deterministicExtractJson`). O próximo passo arquitetural é evoluir de um roteamento apenas por **provedor** para um **roteamento por tipo de tarefa**, respeitando uma fronteira rígida: **IA nunca decide política comercial**.

### 5.1. Matriz Tarefa → Camada Responsável

| Tarefa | Camada Primária | Fallback | Regra de Segurança / Negócio |
| :--- | :--- | :--- | :--- |
| **Cálculo de preço mínimo, margem, desconto máximo, aprovação de oferta, horário/limite de publicação** | **100% Determinístico** (`src/policy.js`) | Nenhum (nunca delegar à IA) | **Inviolável:** A IA pode *sugerir* ou *extrair* o valor ofertado pelo comprador (`offerAmount`), mas `policy.js` decide aceitar/recusar/escalar. |
| **Extração simples de preço/título em comando curto** | **Determinístico** (`deterministicExtractJson` + regex `R$`) | LLM local/nuvem (JSON schema) | Evita gastar tokens ou esperar 3s de LLM quando regex já resolve com 100% de precisão. |
| **Classificação de intenção e atendimento em `pt-BR` (WhatsApp/OLX/FB)** | **LLM Rápido** (Groq / `gpt-4o-mini` / `gemini-2.5-flash` ou local `Qwen3 4B` / `Gemma 3 4B`) | Templates determinísticos por intenção | Prompt injetado com limites de `policy.js` como fatos imutáveis; saída validada antes de enviar. |
| **Análise de fotos de celular (identificar produto, defeitos, OCR de etiqueta)** | **Visão Nuvem** (`gemini-2.5-flash` / `gpt-4o-mini`) ou **Local** (`Gemma 3 4B` / `Qwen2.5-VL 3B` se RAM ≥ 12 GB) | Formulário manual assistido | Sempre redimensionar imagem localmente para máx. `1024px` antes de enviar à API ou ao runtime local. |
| **Recuperação de seletores quebrados no Playwright (DOM drift)** | **Determinístico** (lista de seletores + `aria-label`/texto) → **LLM** apenas se falhar | Pausa segura + pedido de intervenção humana (`teach-by-demonstration`) | Nunca executar código arbitrário gerado por LLM; o LLM apenas ranqueia candidatos de seletor extraídos do DOM. |

### 5.2. Melhorias Concretas Recomendadas no `AiRouter`
1. **Separar `taskType` (`extract`, `chat`, `vision`, `dom_recovery`)** em `AiRouter`, permitindo usar modelo leve local para texto e nuvem apenas para visão quando a máquina tem ≤ 8 GB RAM ou não tem modelo multimodal local.
2. **Suporte a Groq** como provedor OpenAI-compatible pré-configurado (`https://api.groq.com/openai/v1`) usando a mesma infraestrutura de chave protegida por DPAPI (`ai.key.groq`).
3. **Verificação de RAM livre (não apenas RAM total):** Um PC com 16 GB totais mas 13 GB ocupados por Chrome/Playwright não deve carregar um modelo de 6 GB em CPU — checar `os.freemem() >= 4 GB` antes de acionar Ollama/LM Studio.
4. **Budget & Circuit Breaker:** Contador diário simples no SQLite de chamadas/tokens em nuvem e backoff automático após 3 timeouts consecutivos do Ollama (evitando travar a fila de publicação por 15s em cada item).
