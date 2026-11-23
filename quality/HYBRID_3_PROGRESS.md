# Hybrid 3.0 — etapa 1 (candidata, não homologada)

Base: c043d14f95a12a5932deb02b7e016cb7162a8b5f. Esta branch não libera publicação externa.

- Worker: confirmação explícita, bloqueios e estados incertos preservados.
- Recuperação após reinício: mutações externas interrompidas aguardam reconciliação.
- Reconciliação: ausência de evidência não é evidência de ausência.
- Inbox: não atribuir conversas reais ao primeiro produto.
- CI: build do frontend e sidecar e instalação do Chromium antes dos testes; artefato NSIS após build.

Testes de regressão adicionados; ainda precisam rodar na CI. Não houve execução em contas reais ou Windows limpo nesta etapa. A arquitetura visual, comunicação alternativa, provisionamento de IA e adaptadores completos permanecem pendentes de integração e homologação.


## Etapa 2–3: integração e testes adicionais

- Um engine compartilhado agora é injetado nos adaptadores e Teach Studio.
- O worker chama uma sessão autenticada com objeto de operação estruturado; homologação por operação e habilitação global continuam obrigatórias.
- Publicação sem procedimento revisado permanece assistida. Replay interrompido não é sucesso. Leitura de prévias de inbox não equivale a mensagens identificadas; envio/edição externos ainda exigem implementação e homologação.
- IA: fallback sequencial por provedores elegíveis, consentimento de nuvem respeitado, modelo configurado deve existir no runtime. Recuperação visual local com screenshot e proposta de localizador restrita a campos; não executa cliques críticos e não usa nuvem.
- Benchmark passa a rejeitar extração sem preço; cenário de venda em laboratório verifica alteração visível do estado do anúncio.
- Testes adicionados com servidores HTTP locais para fallback e contrato de visão. Isso testa o transporte e roteamento, não a qualidade de um modelo real.

### Lacunas que continuam abertas

Instalador novo não gerado nesta sessão; CI e Windows limpo ainda precisam executar. Pareamento WhatsApp físico, provedor alternativo completo, catálogo/runtime autoprovisionado com hashes, integração Midscene/FlaUI ou equivalentes, extensão opcional, ensino assistido e rotas reais de inbox/edição/publicação não homologados. Não ativar gates sem evidência. Sem execução em contas reais ou alterações de DNS. Esta é uma candidata de correção, não uma release de produção.

## Etapa 4 — preparo verificável

O provisionador testa round-trip da proteção de segredos e inicialização real do navegador, em vez de depender somente da presença de arquivos. Instalação do Chromium usa a CLI empacotada (sem npx), tem timeout, nova validação após download e coalescência de chamadas simultâneas. Chamadas de IA rejeitam redirecionamentos no transporte local e consentimento de nuvem exige booleano verdadeiro.

Ainda não é um instalador Hybrid 3.0 homologado: aguarda compilação/testes CI e execução em Windows limpo.
