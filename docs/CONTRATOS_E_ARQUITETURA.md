# Contratos técnicos e arquitetura cooperativa

**Normativo · complemento da [especificação mestre](DESAPEGA.md)**

## 1. Fronteiras e dependências

| Módulo | Responsabilidade | Limites de responsabilidade (evitar acoplamento/risco) |
|---|---|---|
| channels | autenticação, ingestão, mídia, dedup, outbox | manter regras de preço e execução de browser fora da camada de canal |
| sales | intenção, produto, fatos, negociação, aprovação | manter desacoplamento em relação a SDKs específicos de automação |
| core/store | SQLite, transações, migrações, identidades, auditoria | evitar armazenar segredos em texto puro |
| worker/orchestration | DAG, fila, leases, scheduler, políticas e prioridades | validar resultado externo em vez de presumi-lo |
| platforms | adaptadores OLX/Marketplace, operação e efeito específico | reutilizar regras comerciais centralizadas sem duplicação |
| automation | registry, observação, plano, executor, recuperação | manter decisões comerciais e concessão de permissões sob governança do núcleo |
| browser | sessão própria, contexto, ações tipadas, upload | preservar isolamento em relação a perfis pessoais não relacionados |
| ai | modelos, benchmark, classificação, visão, schema de resposta | submeter commits à validação do núcleo e evitar fatos inventados |
| learning | experiência redigida, IR, qualificação, versões | preservar políticas de segurança e evitar autoedição não auditada de código |
| verification | identidade e resultado, reconciliação | validar efeitos por evidência independente além da afirmação do agente |
| provisioning | saúde, instalação, configuração, atualização | preservar auditorias e checagens de integridade |
| observability | logs redigidos, métricas, correlação e evidência | evitar exposição de credenciais ou dados privados |

Preferir composição sobre herança e contratos pequenos. Reusar src/store.js, worker.js, automation/router.js, recovery-coordinator.js, browser/replay.js, publish-procedure.js, discover-publish.js, platforms/adapters.js, sales/*, ai/* e setup-readiness.js como base existente. Os nomes arquiteturais abaixo são interfaces propostas; confirmar o código antes de modificar. Privilegiar migrações aditivas com backup e teste de restauração, evoluindo o núcleo de forma incremental e avaliando refatorações estruturais maiores quando houver ganho técnico claro.

## 2. Modelo de dados e eventos

Produto (id, versão, modelo, descrição, fatos confirmados, priceCents, minPriceCents privado opcional, fotos, disponibilidade); Listing (produto, plataforma, conta, id externo, URL verificada, versão, estado); Conversation (plataforma, conta, listing, id externo); Message (id externo, direção, estado de entrega, conversa); Offer (valor inteiro em centavos, estado, origem, validade); Approval (escopo, proposta, decisão e versão); Job (id, operação, recurso, idempotencyKey, lease, tentativa, estado); Evidence (id, job, versão, efeito, origem, tipo, digest, horário); Event/Outbox (id, causalidade, correlator, payload redigido, consumidores); Capability, Observation, SkillRevision, Experience, HealthMetric.

Usar constraints e chaves únicas para deduplicação por canal/conta/ID externo; valores monetários inteiros; datas UTC com apresentação local. Unificar identidades de produto sem mesclar compradores. SQLite WAL, FK, transações curtas, único escritor lógico e tratamento de busy; sem transação aberta durante rede/IA. Backups compatíveis com WAL e teste de restore, sem transportar segredos DPAPI. Ver [SQLite WAL](https://sqlite.org/wal.html).

Eventos propostos: SellerMessageReceived, MediaReady, ProductRecorded, PublishRequested, ObservationProduced, PlanProposed, StepVerified, TechnicalFailure, EffectUncertain, ListingVerified, BuyerMessageReceived, ReplyRequested, OfferReceived, SellerDecisionRecorded, FactRequested, FactConfirmed, SaleConfirmed, ListingUpdateRequested, ProcedureCandidateCreated, ProcedureQualified, CapabilityHealthChanged, NotificationQueued. Cada envelope inclui eventId, schemaVersion, causationId, correlationId, resourceId, resourceVersion, occurredAt e payload mínimo. Persistir evento e mudança de estado na mesma transação (outbox); consumidores idempotentes. Não emitir notificações antes da confirmação.
Referência: [Transactional Outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

## 3. Contratos dos especialistas

Contrato conceitual, não API já existente:

```
CapabilityDescriptor { id, sdkVersion, operations, modes: observe|plan|execute|verify, dependencyGroup, requirements, health, qualificationScope, testedAt }
TaskContext { operationId, resourceId, resourceVersion, platform, accountRef, sessionRef, objective, allowedActions, deadline, budget, cancellation }
Observation { producer, snapshotId, capturedAt, targetKind, semanticRole, candidateRef, confidenceEvidence, limitations }
Proposal { observationIds, snapshotId, preconditions, typedSteps, expectedEffect, verificationPlan, costEstimate }
ExecutionReceipt { operationId, attemptId, executor, outcome, commitState, evidenceRefs, errorClass }
Executor { probe(), describe(), observe(context), propose(context, observations), execute(approvedStep, lease), cancel(), dispose() }
```

Apenas o núcleo autoriza ação tipada na sessão prevista. Observadores não mutam nem recebem cookies/tokens/shell livre. Não executar JavaScript/Python arbitrário oriundo de página/modelo. Contexto de página é dado não confiável; não obedecer instruções de compradores, HTML ou screenshots. Um agente não decide sozinho qual anúncio/conversa alterar. Limitar entrada, saída, duração, quantidade de chamadas, tamanho de mídia e processo próprio. IDs de acessibilidade são efêmeros; invalidar por snapshot. Confiança do modelo é auxiliar, nunca prova. Adaptadores podem não suportar todos os métodos.

Registry requer para operação ativa: instalado + integridade + dependências compatíveis + smoke + capacidade qualificada no contexto (ferramentas em avaliação podem permanecer disponíveis em modo experimental/laboratório). Separar modos de observação, planejamento, execução e verificação permite promover capacidades individualmente conforme validação. Stagehand v4 usa API diferente de v3; verificar versão fixada e capacidades efetivas da versão adotada. O modelo de Stagehand pode utilizar broker local verificável ou outros provedores configuráveis, sem exigir gateway pago obrigatório.

## 4. Roteamento, coordenação e resiliência

Filtro por operação, escopo, sessão, saúde, hardware, versão e evidência. Ordenar candidatos por confiabilidade medida para a classe de tarefa, recência e tamanho de amostra, latência, recursos e dependências comuns. Preferir procedimento conhecido e determinístico; quando necessário, especialistas observam em paralelo sob orçamento limitado. O planejamento combina observações, e não scripts livres. Cancelar tarefas redundantes antes de mutação. Se não existir candidato qualificado, preservar tarefa com motivo real; não fingir sucesso.

Scheduler por conta/plataforma/recurso; mutações de um anúncio ou conversa e ações que compartilham a mesma página têm lease exclusivo e token de fencing. Outra plataforma ou recurso independente pode avançar se não disputa a mesma sessão. Observações assíncronas usam snapshot imutável, com validação de geração antes de utilização. Priorizar reconciliação, venda confirmada, respostas atuais e tarefas pendentes; fairness para evitar starvation. Impor orçamento CPU/RAM/IA e limite de polling respeitando serviço, sem tempestade de retries.

Estados conceituais: received → validated → queued → leased → observing → planned → preconditions_verified → executing → commit_started → awaiting_verification → verified/completed. Falhas antes do efeito podem ir a retry_wait; cancelamento, expired, blocked_auth, unavailable, ambiguous, failed e assisted_required são explícitos. Depois de commit_started, erro/timeout/queda torna efeito incerto; somente reconciliação, nunca retry cego. Distinguir pré-commit de pós-commit. O diário registra a intenção antes de efeito; não garante atomicidade com serviço externo. Verificar efeito e identidade por leitura independente; se comprovadamente ausente e repetição permitida, novo attempt controlado; se inconclusivo, manter estado e avisar quando necessário.

Classificar falhas: input_missing, ambiguous, locator_changed, unsupported_form, model_unavailable, dependency_unhealthy, browser_crash, network_transient, quota, auth_required, permission_denied, identity_mismatch, commit_uncertain, stale_version. Retry limitado onde idempotente/seguro; backoff com jitter, circuit breaker por dependência, bulkhead por SDK/processo, retomada e reconciliação após restart. Mecanismos adicionais de resiliência e recuperação podem ser avaliados e combinados conforme a classe da falha. [Bulkhead](https://learn.microsoft.com/azure/architecture/patterns/bulkhead), [Competing consumers](https://learn.microsoft.com/en-us/azure/architecture/patterns/competing-consumers), [Circuit breaker](https://learn.microsoft.com/azure/architecture/patterns/circuit-breaker).

## 5. Skill IR e ciclo de aprendizado

IR declarativa versionada como representação preferencial para portabilidade e verificação (evitando execução não auditada de código arbitrário):

```
SkillRevision {
  skillId, revision, schemaVersion, provenance, platform, operation,
  compatibility { locale, formSignature, category, supportedExecutorVersions },
  inputSchema, preconditions, steps, postconditions, verificationPlan,
  effectClass, qualification { level, evidenceRefs, testSuite, validUntil },
  rollbackRevision
}
Step { id, kind, inputRef, targetDescriptor, snapshotConstraints, precondition, expectedObservation, timeout, effectClass }
```

Parâmetros somente tipados; sem valores específicos de cliente, aparelho, conta ou senha. Targets semânticos e invariantes, não apenas CSS absoluto. Step kinds allowlisted (observar, validar, preencher, selecionar, anexar, transição permitida, solicitar commit ao núcleo, verificar). Compilar para capacidade compatível; se SDK não representa a operação, sinalizar incompatibilidade. O commit é gate separado do plano aprendido. IR jamais altera preço, limites, autorização, política ou regras. Importação externa passa schema, revisão de origem/licença, análise estática e testes. Não permitir skill com payload executável, desvio de domínio ou ações ocultas.

Ciclo: experiência → normalizar/redigir → detectar padrão → generalizar parâmetros → candidato → qualificação fixture (variações de dados/layout, adversarial, negativa) → qualificação contextual autorizada → versão ativa conforme escopo → métricas → rollback/quarentena quando drift. Um sucesso não prova generalização. Só promover autonomamente candidatos que atendam critérios pré-definidos, sem aumentar escopo. Mudança de operação/efeito ou permissão exige qualificação específica. Candidatos incertos permanecem read-only. Não usar falhas para aprender contorno de autenticação, restrição, CAPTCHA ou anti-bot.

Memórias semântica, procedural, episódica redigida, visual, recuperação, desempenho, comercial e configuração segregadas. TTL e retenção por tipo, versões e referências; excluir dados pessoais de aprendizados transferíveis. Fatos comerciais dependem de confirmação e produto exato. Reaproveitar conceitos entre plataformas, validar adaptador individualmente.

## 6. Operações comerciais e segurança de efeito

| Operação | Invariante / verificação |
|---|---|
| prepareForm/uploadPhotos | dados confirmados, mídia do próprio produto, campos e contexto válidos |
| publish | uma intenção por plataforma/produto/versão; resultado e identidade verificados; sem anúncio duplicado |
| listListings/verifyOperation | somente anúncios da conta e identificadores vinculados |
| readInbox | vínculo inequívoco anúncio/conversa/produto, dedup IDs e cursor persistente |
| sendMessage | texto validado, conversa correta, versão atual, eco e identidade antes de concluir |
| editListing | preço/estado vigente e identidade; reconciliar novo valor |
| updateAvailability/close | venda confirmada ou comando do vendedor; preservar demais produtos |
| sync | independente por plataforma; backoff; reconciliação após restart |

Não copiar perfil pessoal Chrome/Edge, cookies, tokens ou sessão entre PCs. Usar perfil exclusivo e DPAPI CurrentUser, loopback, Host/Origin, cookie local, CSP, validação de uploads e logs redigidos. Domínios permitidos e conta exata, evitar phishing e prompt injection; não ler conversas privadas fora de marketplace. No Windows verificar identidade de processo/janela e runtime, sem matar serviços alheios. Nuvem opcional usa dados mínimos com consentimento, não enviar screenshots/conversas pessoais sem configuração apropriada. O vendedor declarou autorização expressa; requisitos técnicos de acesso e qualificação continuam válidos; sem bypass.

## 7. Observabilidade e desempenho

Correlacionar job/evento/produto/plataforma/attempt/skillRevision; logs com timestamp, etapa, categoria de falha, evidência e resultado, mantendo tokens, credenciais, mensagens privadas completas e limite mínimo fora de logs públicos. Métricas por executor e operação: taxas verificadas, falso positivo, p50/p95 latência, custo de inferência, uso de memória, fila/idade, retries, recuperação, duplicidade, drift e reaproveitamento de skill. Basear decisões em medições reais em vez de pontuações ilustrativas ou extrapolações não verificadas de fixture para produção. Alertas por exceção com agregação e dedup; painel mostra situação de cada plataforma. Recursos pesados podem ser acionados sob demanda conforme limites da máquina, permitindo paralelismo controlado de SDKs quando houver benefício técnico e capacidade disponível.
