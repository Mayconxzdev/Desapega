# Integração seletiva — Desapega-Robo 4.0.2 → Hybrid 3.0
Base: branch hybrid-3-resilience. Código antigo inspecionado localmente, somente fontes e documentação; nenhum dado, credencial, perfil ou sessão copiado.

## Matriz de aproveitamento
| Origem antiga | Decisão na versão híbrida |
|---|---|
| integracoes/olx_browser.py / verified_listing_url | Portado para listing-evidence.js: identidade de anúncio, título, preço e estado ativo no mesmo card, sem confirmação por título isolado. |
| integracoes/facebook_browser.py / verificação de login | Verificação em aba temporária separada, preservando a aba de autenticação. |
| integracoes/resiliencia.py / chamar_ollama_resiliente | API local nativa do Ollama com think=false e limite de geração; catálogo com aliases de modelos realmente instalados. |
| integracoes/whatsapp_bridge/logic.mjs e message_batch.mjs | Modo pessoal padrão, restrição ao próprio chat, proteção contra eco antes de retorno do ID, deduplicação em memória, processamento serial de lotes; validação das imagens pelo upload existente. Não copiadas sessões ou implementação de leitura de mídia view-once. |
| desapega_v2/mobile_commands.py / album | Fotos pendentes persistidas com TTL e limite, registro de atributos do aparelho, intenção de publicação transportada à fila. |
| publicacao_worker.py | Chave global e homologação granular obrigatórias; payload não pode liberar uma operação. |
| integracoes/olx_chat.py e facebook_chat.py | Referência para próxima implementação de mensagens verificadas por anúncio e conversa; não portar IDs derivados de texto ou posição visual como identidade confiável. |
| fill_olx_form, publish_facebook_direct | Referência para procedimentos de formulário futuros. Não portar defaults de condição/armazenamento, truncamento de preço ou cliques genéricos em Continuar/Publicar. |
| wakelock.py, monitor_guard.py | Candidatos para gestão de energia/recursos, não integrados nesta rodada. |
| bridge Baileys 7.0.0-rc14, Nod, OpenCLI, Python, PyInstaller | Não incorporar stack duplicada. Baileys 6.7.24 atual gerou QR real; qualquer migração exige teste isolado e avaliação de compatibilidade. |

## Resultado
- 89/89 testes Node/Playwright aprovados em Windows; 24/24 testes direcionados na rodada final.
- Frontend e sidecar compilados. Build Rust/Tauri release concluído. NSIS final reempacotado; instalador em releases/Desapega-Setup.exe. Instalação em máquina limpa ainda não homologada.
- QR real WhatsApp: qr_ready, PNG presente, connected=false (sem escanear).
- Ollama real Qwen3.5:2b-q4_K_M: extração de iPhone 13 128GB e 190000 centavos em 7744 ms; antes, chamadas expiravam aos 60000 ms. Um caso real, não benchmark completo.
- Teste de persistência, fila e autorização de operações usa ambiente sintético. Nenhuma publicação, resposta a comprador ou venda externa foi realizada.
- A versão antiga também não comprovava publicações/atendimento externos. Não declarar autonomia comercial real até homologar contas e operações permitidas. A automação de edição, inbox e envio externos ainda não está completa.
- A configuração de IA não instala automaticamente novos runtimes/modelos; proteção de energia e fallback completo de conectores continuam pendentes.

- Smoke final do sidecar recompilado em diretório isolado, sem Node no PATH: sete endpoints HTTP 200.
- Instalador NSIS final: 40.548.965 bytes; SHA256 3811B8AE33D5973E5641D9A6C545467B1E91267C54A75316119C332E59541CAF.
