# Plano e Restrições de Homologação Externa — Desapega Hybrid

Este documento lista exclusivamente o que **não pode ser comprovado offline ou em laboratório local (`/lab`)** e exige homologação presencial com contas, dispositivos e infraestrutura reais.

---

## 1. Itens Pendentes de Homologação Externa

| Item | O que precisa ser validado | Pré-requisito externo | Critério de aceite |
|---|---|---|---|
| **WhatsApp real (Baileys)** | Leitura real de QR Code ou código de 8 caracteres em celular físico; envio de fotos + comando `"Desapega, ..."` no Self-Chat *"Você"* (`@lid`) e reconexão após queda de rede | Aparelho celular com WhatsApp ativo | Recebimento, download de mídia em `uploads/`, resposta no chat e reconexão estável |
| **OLX Brasil (conta real)** | Login manual assistido (`"Terminei o login"`), verificação real de `authIndicator`, gravação/validação de seletores no Teach Studio, leitura de inbox e publicação controlada | Conta OLX Brasil válida e ativa | Sessão salva com DPAPI validada no reload; zero publicação sem gate explícito |
| **Facebook Marketplace (conta real)** | Acesso DNS real a `facebook.com`, login manual assistido, detecção de checkpoint/2FA (com pausa para humano) e validação de seletores no Teach Studio | Rede com DNS válido para `facebook.com` + conta Facebook ativa | Sessão salva com DPAPI validada; tratamento correto de checkpoints sem bypass |
| **IA Local / Nuvem Real** | Execução ponta a ponta com Ollama/LM Studio locais (ex.: `qwen3.5`, `gemma-4`) ou chaves reais Gemini/OpenAI/Anthropic | Modelo local baixado ou chave de API válida | Passar no `EvalEngine` (`policyViolations === 0`) sem travar hardware de 8 GB |
| **VM Windows Limpa** | Instalação do `releases/Desapega-Setup.exe` em Windows 10/11 virgem (sem Node.js, Git, Rust ou MSVC instalados), incluindo bootstrapper do WebView2 | Máquina ou VM Windows limpa separada | Instalação, abertura da UI, criação de `%LOCALAPPDATA%\Desapega` e desinstalação limpa |
| **Assinatura Digital (Code Signing)** | Assinatura do `Desapega-Setup.exe` e `desapega.exe` com certificado comercial | Certificado EV/OV válido | Redução/eliminação de alerta SmartScreen em máquinas de terceiros |

---

## 2. Riscos e Políticas de Plataformas Externas

- **OLX Brasil e Facebook Marketplace:** ambas as plataformas possuem Termos de Uso restritivos quanto a automação não oficial e aplicam defesas dinâmicas (mudanças de DOM, CAPTCHA, 2FA, bloqueios temporários). O Desapega **não implementa e não implementará** contorno de CAPTCHA/anti-bot; qualquer barreira exige intervenção humana.
- **WhatsApp (`@whiskeysockets/baileys`):** protocolo não oficial sujeito a alterações da Meta e risco de desconexão/restrição em caso de envio em massa.
