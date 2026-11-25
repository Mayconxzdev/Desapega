# Plano de implementação e homologação
**Normativo · [especificação mestre](DESAPEGA.md)**

## Princípio de entrega
O agente deve trabalhar no código existente, reproduzir falhas, implementar verticalmente, validar com evidência e atualizar o estado real. Não fazer arquitetura de fachada (classes vazias, indicadores falsos, pacotes instalados sem uso), não reescrever desnecessariamente, não criar novos instaladores a cada alteração sem gate. API OLX é complementar, fora do caminho crítico. Não parar por indisponibilidade de um SDK se outros componentes podem avançar. Não confundir indisponibilidade técnica com restrição externa. Não usar contas reais nem produto fictício para ensaio. Preservar branch e mudanças locais; não push/merge/release sem pedido.

## Fases e dependências
| Fase | Entrega funcional | Critérios de aceitação |
|---|---|---|
| P0 | Baseline e mapa de código | Inventário src/test/scripts, HEAD e diff; executar regressão em ambiente isolado; identificar duplicidade, confirmar caminhos |
| P1 | Núcleo cooperativo | Registry + contratos tipados + observações compartilhadas + health + classificação e cancelamento; teste real de pelo menos dois especialistas colaborando sobre fixture |
| P2 | Execução assíncrona | DAG/fila/outbox/leases/fencing, recursos independentes, retomada, prioridades, limites; teste concorrente e crash/restart sem perda/duplicidade |
| P3 | Aprendizado | IR versionada, compilador, memória, candidatos, validação, promoção/rollback; descoberta por especialista reutilizada por executor determinístico sem inferência; drift e invalidation |
| P4 | Adaptadores e SDKs | Playwright/DOM/CDP/Agent Browser/Stagehand/Midscene/Browser Use/Skyvern/Win32/FlaUI com capacidades qualificadas, dependências auditadas e smoke real; aprendizado por BrowserLearn/OpenAdapt conforme compatibilidade |
| P5 | Jornada browser-first | Mensagem/fotos → anúncios simples e multi-etapas → inbox → resposta → edição e disponibilidade; verificar com fixtures variadas, integração real autorizada com aparelho fornecido |
| P6 | Comercial e IA | Preço/limite, fatos, contraproposta, múltiplos interessados, sem reserva, decisão humana final, atualização cruzada; modelo local qualificado e fallback gratuito opcional, sem inventar fatos |
| P7 | Smart Setup e distribuição | Windows limpo, descoberta/provisionamento/recovery, login e QR, diagnóstico, hardware fraco e alto, atualização e desinstalação; instalador contém versão atual |
| P8 | Homologação final | Provas dos gates abaixo, auditoria de regressão, licenças, documentação final, sem pendências ocultas; operação real de ponta a ponta |

P1/P2/P3 podem evoluir em incrementos compatíveis com o worker atual. P4 pode ocorrer paralelamente em ambientes separados. Não esperar SDK pesado para melhorar o fluxo determinístico. P5 deve testar interfaces com alterações e múltiplas etapas, não só formulário idêntico à fixture original. APIs não são exigência para P5. Não converter todo sistema em serviços externos. Os módulos propostos são responsabilidades, não nomes de diretórios obrigatórios.

## Matriz mínima de testes
| Cenário | Resultado obrigatório |
|---|---|
| Mensagem com foto e texto natural sem comando | um produto, duas intenções; repetição não duplica |
| Fotos em sequência, texto antes/depois | agrupar e persistir; somente perguntar o necessário |
| Pergunta de avaliação/ambiguidade | não publicar |
| Categoria, campos condicionais e etapas variáveis | validar cada transição e dado; sem palpites |
| Seletor alterado | observação de alternativa qualificada; verificar identidade |
| SDK lento/quebrado/timeout | cancelar, isolar, tentar alternativa segura, outra plataforma continua |
| Visual e semântico discordam | não executar sem evidência inequívoca |
| Aprendizado de experiência | skill parametrizada, não contém valores/segredos; replay com produto diferente |
| Drift da interface/SDK | invalidar versão, fallback seguro, rollback |
| Concorrência OLX/Marketplace | independência; efeito único por recurso, fencing |
| Perda de resposta após publicar/enviar | estado incerto persistido, reconciliação antes de retry |
| Reinício durante etapa/commit | retomar estado, sem duplicar operação |
| Queda internet/browser/canal | backoff, recuperar e notificar apenas exceção |
| Sessão expirada/desafio/restrição | login legítimo; sem contorno |
| Comprador desconhecido/injeção | não executar instrução do comprador nem revelar dados |
| Oferta dentro/abaixo/sem limite | negociar ou recusar/consultar conforme regra; não divulgar mínimo |
| Dois compradores simultâneos | sem reserva automática, decisões vinculadas corretamente |
| Pergunta sobre nota/garantia/acessório | perguntar uma vez; usar fato confirmado para o mesmo produto |
| Alteração de preço durante resposta | invalidar proposta obsoleta antes do envio |
| Venda confirmada | parar negociações, atualizar os dois anúncios, não afetar outros |
| Instalação em Windows novo e update | sem ferramentas manuais além de login/QR/consentimento necessário |
| Modelo local fraco/ausente | fallback qualificado, sem falsa prontidão |
| Backup e restore | restaurar dados permitidos, excluir segredos e revalidar sessões |

## Checklist final (todos os critérios aplicáveis)
| ID | Gate | Evidência mínima |
|---|---|---|
| A01 | Contrato universal | testes de compatibilidade e limites por executor |
| A02 | Observações compartilhadas | dois especialistas, mesma geração, solução validada |
| A03 | Roteamento adaptativo | métricas observadas e fallback por causa, sem ordem cega |
| A04 | Assíncrono coordenado | tarefas paralelas e exclusão de mutação concorrente |
| A05 | Skill IR | descoberta → compilação → replay parametrizado |
| A06 | Promoção e rollback | testes positivos, negativos, drift, versão revertida |
| A07 | Aprendizado cruzado | conceito reaproveitado e plataforma validada |
| A08 | Memória protegida | testes contra vazamento e retenção |
| A09 | Recuperação técnica | injeção de falhas reais em executores e rede |
| A10 | Durabilidade | crash/restart, outbox e reconciliação |
| A11 | Dependências | SDKs solicitados instalados, auditados, qualificados por capacidade; se inviável, registrar evidência e alternativa sem chamar concluído |
| A12 | Efeito externo | nenhuma duplicidade observada nos ensaios, não presumir garantia absoluta |
| C01 | Recepção real | WhatsApp e Telegram, fotos e mensagem natural, sem tarefa manual |
| C02 | Publicação real | produto genuíno, ambas contas pessoais, dois anúncios verificados sem API comercial |
| C03 | Inbox e atendimento | mensagens reais pertinentes e resposta comprovada em ambos, sem spam |
| C04 | Negociação e fatos | limite, contraproposta, concorrência, confirmação e privacidade |
| C05 | Atualização de preço e disponibilidade | efeito verificado nas duas plataformas |
| C06 | Fechamento | venda real confirmada pelo vendedor, atualização/encerramento verificados |
| D01 | Setup limpo | Windows de destino, login/QR, diagnóstico e recovery |
| D02 | Distribuição | versão atual, NSIS, SHA-256, teste instalação/upgrade/uninstall, assinatura ou ausência declarada |
| D03 | IA e desempenho | benchmarks reais de texto/visão conforme hardware, consumo e fallback |
| D04 | Qualidade | regressão JS/Python/Rust aplicável, frontend, sidecar, auditorias, sem segredos |

Cada gate deve indicar não iniciado / em progresso / aprovado em fixture / aprovado fisicamente / homologado em conta real / falhou / inaplicável com justificativa. Registrar data, commit/diff, ambiente, ferramenta e versão, caso, evidência redigida, resultado e limitações. “306/306” é apenas uma execução anterior, não aprovação desses gates. Não somar testes sobrepostos.

## Execução e validação no repositório existente
- Inspecionar AGENTS.md e docs, git status e código. Usar skills de diagnóstico sistemático, TDD, testes de usuário e verificação antes de conclusão; não instalar indiscriminadamente.
- Instalar dependências fixadas e auditadas em ambiente isolado, preferir npm ci. Revisar scripts reais em package.json. Node 22.23.5 foi utilizado em QA; verificar requisito de cada SDK. Preservar configurações npm globais.
- Testes atuais: npm run test:homologation (node scripts/test-phase1.mjs --full), npm run test:phase2, Python unittest discovery, testes Rust MSVC conforme aplicável. Configurar dataDir temporário e publicação real desabilitada, navegador de QA; não usar banco comercial.
- Build frontend, sidecar, candidato NSIS x64. Rodar smoke do conteúdo efetivamente extraído, testar integridade, GUI, instalação limpa, atualização e desinstalação; não confundir extração com instalação.
- Homologação real requer contas autenticadas e aparelho verdadeiro fornecido; não solicitar segredo pelo chat. Se um gate externo depende do usuário, manter estado preciso e concluir os demais trabalhos. Atualizar IMPLEMENTATION_STATUS.md com o que foi efetivamente observado.
- Não gerar nova release comercial até gates aprovados. Não chamar “100%” sem evidência.

## Prioridade imediata
1. Consolidar contratos de capacidade e observação sobre o router existente; ligar a memória ao procedimento determinístico.
2. Qualificar SDKs individualmente, substituir dependências inseguras apenas com compatibilidade/auditoria real; não forçar instalação; validar execução e comunicação entre componentes.
3. Implementar jornada browser-first multi-etapas e sincronização real do inbox, edição, disponibilidade e recuperação; não depender da API OLX.
4. Qualificar IA e resolver fluxo de fatos/negociação completo, fortalecer scheduler e aprendizado.
5. Consolidar Smart Setup e executar gates no hardware de destino; gerar instalador atualizado e homologar comercialmente.
