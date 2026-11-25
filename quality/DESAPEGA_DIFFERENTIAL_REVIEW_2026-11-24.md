# Revisão diferencial — Desapega Hybrid — 24/11/2026

## Escopo

Revisão de segurança e regressão das mudanças locais na branch `hybrid-3-resilience`, baseada no HEAD `547ee39f7a0f8f7379fe2ac801931764ee412edb`. A revisão traçou os fluxos de provisionamento Ollama, estado do runtime, inferência genérica e visual, respostas a compradores, observers/smokes opcionais, diálogo nativo, versão exibida pelo app e geração de sidecar/instalador.

Metodologia aplicada: diff contra HEAD, rastreamento de chamadas e variantes, reprodução por testes de regressão, validação de build e revisão independente somente leitura. Não foram usadas contas de marketplace nem banco de dados do proprietário.

## Achados e correções

### Alto — serviço Ollama de outra conta podia ser tratado como runtime pronto

**Causa:** uma resposta em `127.0.0.1:11434` podia fazer o provisionador classificar o serviço como externo disponível. Com a opção de baixar, o caminho podia enviar uma solicitação de pull a um runtime que não pertencia ao aplicativo.

**Correção:** `ManagedOllama` verifica o PID do listener loopback da porta 11434. Os pedidos Node de inventário, pull, chat e visão usam também `createVerifiedLoopbackFetch`: abre a conexão TCP, confirma o PID do lado servidor para o 4-tuple estabelecido e só então entrega esse mesmo socket ao agente HTTP. Nenhum header ou corpo é enviado antes da confirmação. Serviços externos não são parados ou modificados. Diagnósticos podem fazer GET somente leitura de estado (`/v1/models`, `/api/version`).

**Verificação:** testes cobrem porta ocupada por PID diferente, rechecagem de propriedade, ausência de inventário/pull/benchmark sem runtime próprio e perda de posse durante provisionamento. Um teste Windows real em porta efêmera validou o PID correto no lado servidor e outro PID no cliente. Teste negativo confirmou zero bytes HTTP quando o PID não foi aceito. A suíte integral final passou 277/277, sem falhas, cancelamentos ou ignorados.

**Limite restante:** o transporte atesta o PID que possui o socket servidor estabelecido antes do envio e reutiliza esse socket. Um runtime comprometido que transferisse deliberadamente um socket já aceito exigiria isolamento adicional; isso não foi observado nem homologado. Requests têm teto de 12 MiB, headers de 16 KiB e respostas limites por rota.

### Alto — resposta de comprador podia usar modelo sem amarração suficiente ao benchmark/digest

**Causa:** o fluxo de resposta recorria ao roteador comum, cuja seleção de modelos tolerava alternativas instaladas quando o modelo aprovado não estava disponível.

**Correção:** o fluxo de comprador solicita modelo verificado. A seleção exige modo local permitido, endpoint loopback, modelo ativo e aprovado, tag compatível com catálogo, digest SHA-256 válido, identidade estrita da resposta e correspondência com inventário antes e depois da inferência. Falhas retornam ao tratamento determinístico.

**Verificação:** testes cobrem modelo não verificado, digest diferente, modelo correto, identidade, estado ativo e flag encaminhada pelo fluxo de comprador.

### Médio — variantes de inferência ainda podiam tocar runtime não gerenciado

**Causa:** probes de status/chat, sugestão visual de seletor, observers Python/JavaScript e smoke scripts não compartilhavam todos o gate de propriedade.

**Correção:** a porta Ollama padrão é excluída de probes com efeitos de inferência, prompts e sugestões quando não há propriedade verificada. Inventário e pulls usam a conexão atestada. Observers Stagehand/Midscene/Browser Use/Skyvern agora exigem broker local verificável em porta diferente; sem broker, o aplicativo os bloqueia. Status/health que ainda precisam detectar conflito são consultas somente leitura.

**Verificação:** testes afirmam que nenhum prompt ou probe de inferência alcança o endpoint padrão não pertencente; suíte Python de observers passou 3/3; suíte Node integral passou 277/277.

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

## Riscos e lacunas restantes

- Os endpoints de diagnóstico ainda podem fazer GET de status somente leitura contra o loopback não comprovado; isso não envia prompt, imagem ou pull. Os SDKs opcionais não dispõem ainda de broker verificável e permanecem bloqueados.
- Nenhum modelo real foi homologado neste computador ou no hardware de destino nesta rodada. Os testes de identidade/digest usam fixtures; resultados deles não comprovam qualidade comercial.
- O instalador candidato final com avisos de broker, reconstruído após a atestação, `releases/Desapega-Setup-0.2.1-candidate-20261124-final-ui.exe`, tem SHA-256 `BA6939891F5C1B194DC5BF57910002F522F0D836E67472958168994A29ED11C2`, é unsigned, passou em 7-Zip e contém app/sidecar 0.2.1. Não foi iniciado. Uma candidata anterior abriu e respondeu HTTP 200 em modo draft-only; isso não prova instalação, atualização, recuperação ou desinstalação do candidato atual.
- O hardware pessoal de destino não estava acessível para instalação completa, desempenho ou recuperação.
- Publicação, conversa com comprador e venda real continuam sem evidência. Nenhuma conta ou produto real foi usado.
- Os SDKs opcionais que falharam auditorias anteriores permanecem bloqueados.

## Parecer

As correções locais de atestação do runtime por conexão, seleção do modelo de comprador, diálogo nativo e cópia do pacote por versão têm testes de regressão e builds locais verdes. **A branch e a versão candidata não estão aprovadas para release nem para operações comerciais.** Homologar IA em hardware de destino, implementar o broker seguro dos observers opcionais e completar o ciclo de instalação e os gates externos antes de promover.
