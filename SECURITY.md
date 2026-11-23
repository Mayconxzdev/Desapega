# Política de Segurança — Desapega Hybrid

## 1. Modelo de Ameaças e Proteções Implementadas

- **Superfície de Rede Restrita (`src/server.js`):**
  - Servidor HTTP escuta exclusivamente em `127.0.0.1` (porta padrão `4177`), sem exposição na rede local ou internet.
  - Validação estrita de cabeçalhos `Host` e `Origin`, bloqueando requisições de origens externas.
  - Sessão local protegida por cookie `HttpOnly; SameSite=Strict` gerado aleatoriamente por execução.
- **Content Security Policy (`src-tauri/tauri.conf.json`):**
  - CSP endurecida na WebView Tauri: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' http://127.0.0.1:4177 ws://127.0.0.1:4177; object-src 'none'; frame-ancestors 'none'`.
- **Criptografia de Credenciais e Sessões (`src/security.js`):**
  - Sessões de navegador (`storageState`), chaves de IA na nuvem e credenciais do WhatsApp (`whatsapp_auth`) são criptografadas com **Windows DPAPI** (`@primno/dpapi`, escopo `CurrentUser`, prefixo `dpapi:v1:`).
  - Fallback AES-256-GCM (`local:v1:`) restrito a ambientes não-Windows ou testes isolados.
  - Redação automática (`redactSecrets`) de chaves sensíveis (`cookie`, `token`, `password`, `encrypted_session`, `pairing_code`, `private_key`) antes de gravar auditoria, logs ou evidências.
- **Proteção de Uploads e Backups (`src/uploads.js`, `src/backup.js`):**
  - Validação de tipo/assinatura de imagem e bloqueio contra *path traversal*.
  - Backups possuem manifesto SHA-256 verificado na restauração e **excluem** sessões privadas e credenciais.
- **Isolamento de Navegador e Anti-Phishing (`src/automation/browser-manager.js`, `src/platforms/registry.js`):**
  - `assertIsolatedProfileDir` impede uso acidental do perfil pessoal `User Data` do Chrome/Edge.
  - `isAllowedUrl` valida domínios oficiais contra URLs similares/phishing.
  - `detectSecurityChallenge` interrompe automação diante de CAPTCHA/2FA sem tentar burlar.
- **Proteção contra Prompt Injection e Fechamento Indevido (`src/sales/negotiation.js`, `src/policy.js`):**
  - Mensagens de compradores passam por sanitização contra *prompt injection*.
  - Nenhuma venda é fechada ou desconto concedido sem aprovação humana explícita.

## 2. Boas Práticas para o Usuário

- Nunca compartilhe a pasta `%LOCALAPPDATA%\Desapega` com terceiros (ela contém seu banco local e sessões criptografadas ao seu usuário Windows).
- Para reportar vulnerabilidades ou comportamentos inseguros, abra uma issue privada no repositório descrevendo passos de reprodução sem incluir tokens, cookies ou dados pessoais.
