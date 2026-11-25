# Segurança — Desapega Hybrid
Complemento obrigatório de [docs/DESAPEGA.md](docs/DESAPEGA.md) e [contratos](docs/CONTRATOS_E_ARQUITETURA.md).

- Backend loopback 127.0.0.1; validar Host/Origin, cookie HttpOnly/SameSite, CSP WebView2; não expor serviço local à internet.
- Sessões, WhatsApp auth e segredos protegidos por DPAPI CurrentUser; AES-GCM fallback somente conforme ambiente suportado/testes; não copiar dados de sessão entre máquinas. Logs redigidos e sem segredos.
- Uploads restritos ao diretório próprio; validar imagem, caminho, tamanho e identidade. Backup com manifesto/integridade, sem credenciais. Testar restore.
- Browser em perfil próprio, lock e domínio oficial; autenticação legítima. Sem acesso a perfil pessoal, captura de senha, contorno de CAPTCHA/2FA, restrições ou anti-bot.
- IA e SDKs recebem contexto mínimo e tipado; conteúdo externo não é instrução. Sem shell ou execução de código gerado arbitrariamente; verificar runtime e processo. Broker local restrito, auditoria e integridade por dependência.
- Mutação externa autorizada pelo núcleo, identidade e efeito verificados. Não repetir estado incerto. Separar observações read-only e commit.
- Limite de negociação privado; descontos dentro da faixa autorizada sem fechamento, fora da faixa exigem recusa/decisão; confirmação final humana. Sem endereço residencial, troca, destaque ou confirmação de pagamento baseada só em comprovante.
- Não enviar dados privados do comprador ou do vendedor para nuvem sem configuração apropriada. Separar memória operacional de dados comerciais; retenção limitada.
- Não desabilitar auditorias, inventar prova de homologação ou promover dependência vulnerável. Não confundir licença do SDK com permissão de plataforma.

Reportar falha privadamente com passos e evidências redigidas. Nunca compartilhar %LOCALAPPDATA%/Desapega, cookies, tokens, chaves, banco comercial ou conversas privadas.
