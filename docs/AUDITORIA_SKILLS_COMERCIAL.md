# Auditoria de prontidão comercial com Skills.sh

## Método e fontes
- Find Skills (vercel-labs/skills): executado localmente com consultas de idempotência, recuperação de agentes e Playwright.
- Skills instaladas e consultadas: systematic-debugging, test-driven-development, webapp-testing, verification-before-completion.
- Skills de desenho de teste consultadas no catálogo: naodeng/awesome-qa-skills/api-idempotency-testing, failover-testing, state-transition-testing, error-handling-design-review. Não são executores de teste nem comprovação comercial.
- Regras da OLX: https://ajuda.olx.com.br/s/article/regras ; anúncios inativos: https://ajuda.olx.com.br/s/article/anuncio-removido-ou-nao-esta-ativo ; Meta termos: https://www.facebook.com/terms.php . Automação deve respeitar autorização e regras aplicáveis; não garantir ausência de bloqueios.

## Achados
- AIT-01/STT-01: sync-inbox aceitava contador sem prova. Teste novo reproduziu falso sucesso, corrigido para exigir verified em plataformas externas.
- EH-01/FAILOVER-01: falha técnica de inicialização do navegador era esquecida ao reiniciar. Teste novo reproduziu reexecução de Chrome indisponível, corrigido por cooldown persistente de 60 segundos, isolado por plataforma. Não aplicado a bloqueios de segurança.
- EH-02: ausência de fluxo de contingência acionável no painel de anúncios. Pacote de publicação assistida disponibiliza título, preço em centavos convertido sem truncamento, descrição, fotos locais e URL oficial; não muda estado de publicação.
- EH-03: adaptadores de envio/inbox/edição reais ainda bloqueiam ou retornam assistido/não implementado. Replay real interrompe antes de upload/commit. Não confundir com implementação completa.
- EH-04: reconciliação externa do servidor não tem handler de verificação independente para todas as mutações. Continuação necessária: comprovar identidade de anúncio e thread, verificar status, validar permissão e manter operação incerta sem retentativa.
- EH-05: publicação não homologada impede que o pedido do WhatsApp complete automaticamente a venda. Isso é um estado comercial real pendente, não falha de instalador.

## Evidências já obtidas
- Rodada anterior (Brave): 89/89; inicialização real de Brave em perfil temporário e liberação do contexto.
- TDD atual: 0/2 antes da correção; 8/8 testes direcionados após correção.
- Frontend recompilado após adicionar contingência. Suíte final e candidato NSIS devem ter resultados registrados após terminar.
- Nenhum anúncio real de teste, nenhuma mensagem enviada a comprador, nenhuma credencial alterada. Sessões reais preservadas.

- Suíte final após a última alteração: 92/92, 0 falhas (qa-skills-final.log). Smoke do sidecar final em PATH restrito e dataDir temporário: sete endpoints HTTP 200.
