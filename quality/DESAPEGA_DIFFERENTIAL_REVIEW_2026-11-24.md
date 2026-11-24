# Revisão diferencial — Desapega Hybrid — 24/11/2026

## Escopo

Revisão de segurança e regressão das mudanças locais na branch `hybrid-3-resilience`, baseada no HEAD `547ee39f7a0f8f7379fe2ac801931764ee412edb`. A revisão traçou os fluxos de provisionamento Ollama, estado do runtime, inferência genérica e visual, respostas a compradores, observers/smokes opcionais, diálogo nativo, versão exibida pelo app e geração de sidecar/instalador.

Metodologia aplicada: diff contra HEAD, rastreamento de chamadas e variantes, reprodução por testes de regressão, validação de build e revisão independente somente leitura. Não foram usadas contas de marketplace nem banco de dados do proprietário.

## Achados e correções

### Alto — serviço Ollama de outra conta podia ser tratado como runtime pronto

**Causa:** uma resposta em `127.0.0.1:11434` podia fazer o provisionador classificar o serviço como externo disponível. Com a opção de baixar, o caminho podia enviar uma solicitação de pull a um runtime que não pertencia ao aplicativo.

**Correção:** `ManagedOllama` agora verifica se o PID filho do Desapega mantém o listener loopback da porta 11434. A posse é necessária antes de provisionar, consultar inventário para seleção protegida, executar benchmark, ativar modelos, usar respostas de comprador e rodar observers/smokes opcionais. Serviços não comprovados são bloqueados e não são parados ou modificados. Diagnósticos podem fazer GET somente leitura de estado (`/v1/models`, `/api/version`); essas consultas não enviam prompt/imagem nem executam pull.

**Verificação:** testes cobrem porta ocupada por PID diferente, rechecagem de propriedade, ausência de inventário/pull/benchmark sem runtime próprio e perda de posse durante provisionamento. A suíte integral mais recente passou 269/269, sem falhas, cancelamentos ou ignorados.

**Risco residual:** a verificação de PID e a conexão HTTP não são atômicas. Se o listener for substituído na pequena janela entre a checagem e a requisição, um prompt ou POST de pull já pode chegar ao serviço substituto. A checagem posterior à inferência impede aceitar a resposta, mas não desfaz tráfego ou pull já enviado. É necessária uma barreira de transporte/isolamento para eliminar esse risco.

### Alto — resposta de comprador podia usar modelo sem amarração suficiente ao benchmark/digest

**Causa:** o fluxo de resposta recorria ao roteador comum, cuja seleção de modelos tolerava alternativas instaladas quando o modelo aprovado não estava disponível.

**Correção:** o fluxo de comprador solicita modelo verificado. A seleção exige modo local permitido, endpoint loopback, modelo ativo e aprovado, tag compatível com catálogo, digest SHA-256 válido, identidade estrita da resposta e correspondência com inventário antes e depois da inferência. Falhas retornam ao tratamento determinístico.

**Verificação:** testes cobrem modelo não verificado, digest diferente, modelo correto, identidade, estado ativo e flag encaminhada pelo fluxo de comprador.

### Médio — variantes de inferência ainda podiam tocar runtime não gerenciado

**Causa:** probes de status/chat, sugestão visual de seletor, observers Python/JavaScript e smoke scripts não compartilhavam todos o gate de propriedade.

**Correção:** a porta Ollama padrão é excluída de probes com efeitos de inferência, prompts e sugestões quando não há propriedade verificada. Provisionador, observers e smoke runners revalidam propriedade nos pontos de transição. Status/health que ainda precisam detectar conflito são consultas somente leitura.

**Verificação:** testes afirmam que nenhum prompt ou probe de inferência alcança o endpoint padrão não pertencente; suíte Python de observers passou 3/3; suíte Node integral passou 269/269.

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

- Existe uma janela TOCTOU entre a confirmação do PID via tabela de sockets do Windows e a conexão HTTP posterior, tanto para inferência quanto para POST de pull. A checagem pós-inferência não reverte prompt enviado. Diagnósticos também podem fazer GET de status somente leitura contra o endpoint loopback.
- Nenhum modelo real foi homologado neste computador ou no hardware de destino nesta rodada. Os testes de identidade/digest usam fixtures; resultados deles não comprovam qualidade comercial.
- O instalador final 0.2.1 `releases/Desapega-Setup-0.2.1-candidate-20261124-verified.exe` tem SHA-256 `572D0A66647EB441138A57043128A4CD690E897CFAB1CFD6B2EE0D44BE59560D`, é unsigned, passou em 7-Zip e contém app/sidecar 0.2.1. Não foi iniciado. Uma candidata anterior abriu e respondeu HTTP 200 em modo draft-only; isso não prova instalação, atualização, recuperação ou desinstalação do candidato atual.
- O hardware pessoal de destino não estava acessível para instalação completa, desempenho ou recuperação.
- Publicação, conversa com comprador e venda real continuam sem evidência. Nenhuma conta ou produto real foi usado.
- Os SDKs opcionais que falharam auditorias anteriores permanecem bloqueados.

## Parecer

As correções locais de propriedade do runtime, seleção do modelo de comprador, variantes, diálogo nativo e cópia do pacote por versão têm testes de regressão e builds locais verdes. **A branch e a versão candidata não estão aprovadas para release nem para operações comerciais.** Fechar a janela TOCTOU, homologar IA em hardware de destino e completar o ciclo de instalação e os gates externos antes de promover.
