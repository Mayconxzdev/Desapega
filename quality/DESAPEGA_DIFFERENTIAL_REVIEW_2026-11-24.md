# Revisão diferencial — Desapega Hybrid — 24/11/2026

## Escopo

Revisão de segurança e regressão das mudanças locais na branch `hybrid-3-resilience`, baseada no HEAD `547ee39f7a0f8f7379fe2ac801931764ee412edb`. A revisão traçou os fluxos de provisionamento Ollama, estado do runtime, inferência genérica e visual, respostas a compradores, observers/smokes opcionais, diálogo nativo, versão exibida pelo app, outbox, confirmação de venda, reconciliação de disponibilidade e geração de sidecar/instalador.

Metodologia aplicada: diff contra HEAD, rastreamento de chamadas e variantes, reprodução por testes de regressão, validação de build e revisão independente somente leitura. Não foram usadas contas de marketplace nem banco de dados do proprietário.

## Achados e correções

### Alto — serviço Ollama de outra conta podia ser tratado como runtime pronto

**Causa:** uma resposta em `127.0.0.1:11434` podia fazer o provisionador classificar o serviço como externo disponível. Com a opção de baixar, o caminho podia enviar uma solicitação de pull a um runtime que não pertencia ao aplicativo.

**Correção:** `ManagedOllama` verifica o PID do listener loopback da porta 11434. Os pedidos Node de inventário, pull, chat e visão usam também `createVerifiedLoopbackFetch`: abre a conexão TCP, confirma o PID do lado servidor para o 4-tuple estabelecido e só então entrega esse mesmo socket ao agente HTTP. Nenhum header ou corpo é enviado antes da confirmação. Serviços externos não são parados ou modificados. Diagnósticos podem fazer GET somente leitura de estado (`/v1/models`, `/api/version`).

**Verificação:** testes cobrem porta ocupada por PID diferente, rechecagem de propriedade, ausência de inventário/pull/benchmark sem runtime próprio e perda de posse durante provisionamento. Um teste Windows real em porta efêmera validou o PID correto no lado servidor e outro PID no cliente. Teste negativo confirmou zero bytes HTTP quando o PID não foi aceito. A suíte integral final passou 285/285, sem falhas, cancelamentos ou ignorados.

**Limite restante:** o transporte atesta o PID que possui o socket servidor estabelecido antes do envio e reutiliza esse socket. Um runtime comprometido que transferisse deliberadamente um socket já aceito exigiria isolamento adicional; isso não foi observado nem homologado. Requests têm teto de 12 MiB, headers de 16 KiB e respostas limites por rota.

### Alto — resposta de comprador podia usar modelo sem amarração suficiente ao benchmark/digest

**Causa:** o fluxo de resposta recorria ao roteador comum, cuja seleção de modelos tolerava alternativas instaladas quando o modelo aprovado não estava disponível.

**Correção:** o fluxo de comprador solicita modelo verificado. A seleção exige modo local permitido, endpoint loopback, modelo ativo e aprovado, tag compatível com catálogo, digest SHA-256 válido, identidade estrita da resposta e correspondência com inventário antes e depois da inferência. Falhas retornam ao tratamento determinístico.

**Verificação:** testes cobrem modelo não verificado, digest diferente, modelo correto, identidade, estado ativo e flag encaminhada pelo fluxo de comprador.

### Médio — variantes de inferência ainda podiam tocar runtime não gerenciado

**Causa:** probes de status/chat, sugestão visual de seletor, observers Python/JavaScript e smoke scripts não compartilhavam todos o gate de propriedade.

**Correção:** a porta Ollama padrão é excluída de probes com efeitos de inferência, prompts e sugestões quando não há propriedade verificada. Inventário e pulls usam a conexão atestada. Observers Stagehand/Midscene/Browser Use/Skyvern agora exigem broker local verificável em porta diferente; sem broker, o aplicativo os bloqueia. Status/health que ainda precisam detectar conflito são consultas somente leitura.

**Verificação:** testes afirmam que nenhum prompt ou probe de inferência alcança o endpoint padrão não pertencente; suíte Python de observers passou 3/3; suíte Node integral passou 285/285.

### Médio — falso sucesso no fluxo FlaUI e espera insuficiente do diálogo

**Causa:** a chamada UIA Invoke podia informar sucesso sem preencher o controle que o Chromium realmente usaria; a espera de uma tentativa só podia retornar antes do aparecimento do diálogo ou classificar a janela como ambígua.

**Correção:** identificação exata de HWND, processo e controles; preenchimento/click Win32 com leitura de confirmação; polling limitado enquanto atualiza o PID descendente direto do Chromium e a lista de diálogos próprios.

**Verificação:** rodada integral observou os executores `win32-exact-controls` e `flaui-win32-exact-controls`; teste sequencial da dupla nativa passou 2/2; helper FlaUI foi compilado e validado por hash.

### Baixo — teste de configuração podia falhar sob diretório QA isolado

**Causa:** o teste de caminho padrão herdava `DESAPEGA_DATA_DIR` do processo e, assim, sua asserção não estava isolada do ambiente da suíte.

**Correção:** o teste agora limpa e restaura as variáveis de ambiente usadas pelo caso.

**Verificação:** falha reproduzida antes da correção; suíte integral depois da correção passou sem ignorados.

### Médio — o build copiava um NSIS antigo quando havia mais de uma versão em cache

**Causa:** o Tauri gerava o pacote da versão configurada, mas o script escolhia o primeiro arquivo `*-setup.exe` da pasta. Com NSIS 0.2.0 e 0.2.1 coexistindo, uma construção 0.2.1 foi seguida pela cópia do instalador 0.2.0. Uma cópia intermediária foi nomeada 0.2.1 embora seu executável declarasse 0.2.0.

**Correção:** o script agora deriva o nome esperado da versão em `tauri.conf.json`, procura somente esse nome e compara `ProductVersion` antes de copiar. A cópia intermediária foi preservada com o nome corrigido de 0.2.0.

**Verificação:** o build final gerou e copiou o NSIS `Desapega_0.2.1_x64-setup.exe`. 7-Zip verificou/extraíu o candidato final; o executável extraído declarou FileVersion/ProductVersion 0.2.1, e o sidecar foi conferido por hash.

### Baixo — geração do candidato podia sobrescrever instalador nomeado e o script PowerShell tinha BOM duplicado

**Causa:** o script copiava o NSIS compilado para um nome fixo com `-Force`; prefixo BOM duplicado impedia a análise do parâmetro PowerShell.

**Correção:** nome candidato único por padrão, recusa de sobrescrita, hash SHA-256 e status de assinatura no log; BOM corrigido. Build sidecar aceita diretório staging absoluto ainda inexistente e não remove artefatos anteriores nessa modalidade.

**Verificação:** candidatos foram criados com nomes separados; instaladores anteriores permaneceram intactos. O candidato final 0.2.1 passou no teste/extração 7-Zip.

### Baixo — teste de navegador não usava o Chromium selecionado pelo gate

**Causa:** `semantic-library.test.js` iniciava o Playwright sem `DESAPEGA_CHROMIUM_PATH` e procurava o headless-shell no cache padrão, ausente neste host.

**Correção:** o teste agora usa o Chromium QA indicado pelo gate, como os demais testes de browser real.

**Verificação:** falha reproduzida na suíte integral (268/269); teste isolado passou 1/1 após o ajuste e a execução integral subsequente passou 269/269, sem ignorados.

### Alto — resposta e confirmação de venda podiam atravessar operações simultâneas

**Causa:** confirmProductSale verificava venda anterior, mas não recusava confirmação enquanto reply-buyer estivesse running ou awaiting_verification. Uma resposta aprovada podia passar pela última checagem e enviar depois da confirmação de venda.

**Correção:** a confirmação de venda retorna blocked sem mutações quando há resposta a comprador running ou awaiting_verification. A API responde 409; o comando móvel informa que deve aguardar reconciliação. A venda ainda pode ocorrer depois que o job estiver concluído/verificado.

**Verificação:** teste em Store real segura um reply-buyer em execução, tenta a venda, confirma que o estado vendido permanece falso, libera o envio e então confirma a venda. Há também teste de resposta incerta e teste da API 409.

### Médio — resposta verificada de update-listing podia aplicar uma revisão substituída

**Causa:** o worker validava a revisão desejada antes da mutação externa, mas não depois do retorno assíncrono. Se uma venda/pausa ocorresse no intervalo, o retorno antigo ainda atualizava o estado local.

**Correção:** handlers e adaptadores revalidam availabilityJobCurrent depois da operação externa e antes de atualizar o estado local. A reconciliação de um job antigo também revalida a revisão antes de concluir ou reenfileirar.

**Verificação:** testes seguram a operação externa, confirmam venda com nova revisão e liberam o resultado antigo; o estado local não regride e a nova solicitação permanece na fila.

### Baixo — aviso de proposta pendente podia continuar no outbox após a decisão

**Causa:** a resolução da aprovação não cancelava o aviso ainda pendente no outbox, e decisão/venda podiam ocorrer enquanto o aviso já estava sendo enviado.

**Correção:** Store.resolveApproval cancela avisos pending na mesma transação; decisões e vendas retornam conflito enquanto um aviso estiver sending; NotificationRuntime confirma que a aprovação ainda está pending antes de entregar.

**Verificação:** testes cobrem cancelamento após rejeição/venda e bloqueio enquanto o envio está em curso. Testes cross-platform verificam que a decisão fica associada à conversa/proposta correta.

### Aberto — reserva e expiração temporal de proposta

Propostas simultâneas OLX/Facebook agora são registradas em aprovações distintas, com plataforma, conversa e mensagem de origem corretas. O sistema ainda permite decidir aprovações pendentes independentes do mesmo produto. A reserva de uma única proposta aceita e seu prazo dependem da decisão comercial do proprietário, solicitada nesta sessão. A expiração atual ocorre ao confirmar a venda; não existe TTL baseado em tempo.

## Riscos e lacunas restantes

- Os endpoints de diagnóstico ainda podem fazer GET de status somente leitura contra o loopback não comprovado; isso não envia prompt, imagem ou pull. Os SDKs opcionais não dispõem ainda de broker verificável e permanecem bloqueados.
- Nenhum modelo real foi homologado neste computador ou no hardware de destino nesta rodada. Os testes de identidade/digest usam fixtures; resultados deles não comprovam qualidade comercial.
- O instalador candidato de vendas, `releases/Desapega-Setup-0.2.1-candidate-20261124-sales-final.exe`, tem SHA-256 `8385FF42E1079360CAA5344098725FA0AF6E9BA3940472D9712E9726D17368C9`, é unsigned, passou em 7-Zip e contém app/sidecar 0.2.1. Não foi iniciado nem instalado.
- O hardware pessoal de destino não estava acessível para instalação completa, desempenho ou recuperação.
- Publicação, conversa com comprador e venda real continuam sem evidência. Nenhuma conta ou produto real foi usado.
- Os SDKs opcionais que falharam auditorias anteriores permanecem bloqueados.

## Parecer

As correções locais de atestação do runtime por conexão, resposta/venda, revisão de disponibilidade, outbox, diálogo nativo e cópia do pacote por versão têm testes de regressão e builds locais verdes. **A branch e a versão candidata não estão aprovadas para release nem para operações comerciais.** Aguardar a decisão do proprietário sobre reserva/TTL, homologar IA e instalação em hardware de destino, implementar o broker seguro dos observers opcionais e completar os gates externos antes de promover.

## Atualização após reprodução de reconciliação tardia (24/11/2026)

- Nova condição reproduzida: uma mutação antiga de disponibilidade ficou visível depois que o job mais recente de venda havia terminado. A reconciliação antiga confirmava o estado remoto antigo e deixava a intenção local atual sem novo job corretivo.
- Correção em `src/sales/inventory-runtime.js` e `src/worker.js`: conclusão do job obsoleto, rechecagem transacional da intenção atual e nova revisão corretiva se nenhum job atual `queued`, `running` ou `awaiting_verification` já cobrir a correção. Estados `needs_attention`/`needs_teaching` continuam aguardando intervenção. Teste de regressão no SQLite QA reproduz a falha anterior e termina com a disponibilidade externa sintética convergindo novamente para `sold`.
- Evidência atual: `tests/phase2-store-flow.test.js` 8/8 e gate Node integral 286/286, 0 falhas/cancelamentos/ignorados, 79 arquivos. Python 3/3; Rust/MSVC 3/3; diálogo Chromium/FlaUI 2/2.
- Nova candidata NSIS 0.2.1: SHA-256 `4C79D28FFC7C539E62B5EFB0708D1564303FEF9BCB15C0009B42EAE15477F3CF`, unsigned; 7-Zip 26.02 testou e extraiu 2.491 arquivos, metadados 0.2.1. O sidecar extraído foi iniciado em QA isolado e respondeu health HTTP 200, `draft-only`, live=false. A interface Tauri não foi iniciada nem instalada; a candidata não é release.
- Persistem os gates externos deste arquivo: política de reserva/TTL sem resposta, PC pessoal offline, IA local sem benchmark em hardware destino, sem contas reais ou operações comerciais, e observers opcionais bloqueados sem broker verificável.
