# Segurança — Desapega Hybrid

Complemento de segurança, privacidade e integridade de [docs/DESAPEGA.md](docs/DESAPEGA.md) e [contratos](docs/CONTRATOS_E_ARQUITETURA.md).

- Backend loopback 127.0.0.1; validar Host/Origin, cookie HttpOnly/SameSite, CSP WebView2; manter o serviço local isolado da internet pública.
- Sessões, WhatsApp auth e segredos protegidos por DPAPI CurrentUser; AES-GCM pode ser utilizado como alternativa criptográfica conforme o suporte do ambiente e validação técnica; manter dados de sessão vinculados à máquina local. Logs redigidos e sem segredos.
- Uploads restritos ao diretório próprio; validar imagem, caminho, tamanho e identidade. Backup com manifesto/integridade, sem credenciais. Testar restore.
- Browser em perfil próprio, lock e domínio oficial, com autenticação legítima; preservar isolamento em relação a perfis pessoais, credenciais de terceiros e mecanismos de verificação (CAPTCHA/2FA) ou restrições do serviço.
- IA e SDKs recebem contexto mínimo e tipado; conteúdo externo é tratado como dado não confiável, não instrução de sistema. Privilegiar execução controlada e tipada (evitando shell irrestrito ou execução não validada de código arbitrário gerado externamente); verificar runtime e processo. Broker local restrito, auditoria e integridade por dependência.
- Mutação externa autorizada pelo núcleo, com identidade e efeito verificados. Reconciliar estados incertos antes de novas tentativas. Separar observações read-only e commit.
- Limite de negociação privado; descontos dentro da faixa autorizada sem fechamento automático, fora da faixa exigem recusa/decisão; confirmação final humana. Preservar privacidade de endereço residencial e exigir verificação real de recebimento (sem depender apenas de comprovante enviado pelo comprador).
- Manter dados privados do comprador ou do vendedor locais por padrão; integrações em nuvem podem ser consideradas quando configuradas com consentimento e minimização de dados. Separar memória operacional de dados comerciais; retenção limitada.
- Manter auditorias ativas, evidências reais de homologação e integridade das dependências. Distinguir licença de SDK de permissão de plataforma.

Reportar falha privadamente com passos e evidências redigidas. Nunca compartilhar %LOCALAPPDATA%/Desapega, cookies, tokens, chaves, banco comercial ou conversas privadas.
