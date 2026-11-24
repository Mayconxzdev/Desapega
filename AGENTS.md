# Desapega Hybrid — regras para manutenção

Antes de trabalhar, leia docs/REGRAS_OPERACIONAIS_LEGADO_4_0_12.md e docs/INTEGRACAO_LEGADO_3_0.md. Não confunda a versão do instalador com a versão de um relatório.

## Descoberta de skills
Use a Find Skills de vercel-labs/skills (skills.sh e npx skills find). Verifique origem, escopo e conteúdo antes de instalar ou executar. Priorize systematic-debugging, test-driven-development, webapp-testing, verification-before-completion; use api-idempotency-testing, failover-testing, state-transition-testing e error-handling-design-review (naodeng/awesome-qa-skills) para desenhar casos e riscos. Skills de planejamento não são evidência de execução. Não instalar suites inteiras nem serviços desnecessários no PC do vendedor.

## Gates
1. Reproduzir com teste que falha antes de corrigir; executar após correção. Manter testes em dataDir temporário, sem dados privados ou contas reais.
2. Separar disponibilidade local, autenticação, autorização da plataforma, capacidade implementada e resultado externo verificado. Nunca transformar HTTP 200, fixture, preview, rascunho ou uma tentativa de clique em sucesso comercial.
3. Em falhas técnicas, utilizar alternativas compatíveis; não contornar CAPTCHA, bloqueios de conta, políticas de rede, limites ou restrições da plataforma. Não acessar o perfil pessoal nem coletar credenciais durante login.
4. Nunca repetir mutação externa incerta. Confirmação independente de identidade e efeito antes de reexecutar. Inbox: vínculo inequívoco entre anúncio, conversa, mensagem e produto. Envio: confirmar eco e ID. Sem evidência, interromper e manter a fila.
5. Respeitar regras comerciais do legado. Não comprar destaque, compartilhar piso/endereço ou confirmar pagamento/fechamento sem aprovação.
6. Verificar build do frontend, suíte completa, sidecar portátil, instalador atualizado e jornada de usuário. Relatórios devem distinguir testes simulados, navegador real de laboratório, conta real e homologação de produção. Não liberar main/release se gates falharem.
7. Teste comercial real exige produto verdadeiro e autorização para a operação e conta/plataforma; não criar anúncio fictício nem enviar mensagens de teste a compradores reais.

## Retomada pelo agente local
Leia primeiro `quality/LOCAL_AGENT_HANDOFF.md`, especialmente a última rodada, antes de mudar arquitetura ou repetir trabalho já comprovado. A branch `hybrid-3-resilience` é candidata e não deve ser confundida com `main`. Preserve o diretório de dados existente e não execute testes nele. Nunca usar pacotes opcionais que não passaram na auditoria, nem transferir sessões/credenciais de outra máquina. Concluir os gates externos e a instalação no hardware de destino antes de liberar operações comerciais reais.
