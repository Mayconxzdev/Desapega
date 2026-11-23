# Desapega Hybrid

Assistente pessoal local-first para revenda de celulares usados. **Esta entrega é a fundação executável (v0.1.0), não um robô de publicação homologado.** Não utiliza APIs oficiais de OLX/Facebook; os adaptadores de operação real ainda estão em pesquisa e desenvolvimento.

## O que já roda

- Painel local responsivo no navegador, com cadastro de aparelhos e fotos JPG/PNG/WEBP.
- Dois rascunhos internos (OLX e Facebook) preparados a partir de um mesmo aparelho.
- Banco SQLite persistente, fila idempotente, registro de atividades e regras comerciais.
- Laboratório de publicação simulada e serviço de gravação de demonstrações com Playwright.
- Biblioteca de habilidades e replay protegido **somente no laboratório**.
- Testes automatizados sem bibliotecas adicionais.

## Requisitos

- Windows 10/11 (ou Linux/macOS para desenvolvimento).
- Node.js **22.13 ou superior** (SQLite embutido; recomendado testar com uma versão LTS recente).
- Chrome/Chromium/Edge e Playwright **somente** para o módulo de ensino/replay.

## Executar agora

```bash
# dentro da pasta do projeto
node src/server.js
```

Abra **http://127.0.0.1:4177** no mesmo computador. No Windows, você também pode executar `INICIAR-WINDOWS.bat`. O servidor não abre portas na rede; responde só a `127.0.0.1`.

Cadastro: preencher dados e fotos, clicar em **Salvar produto + preparar anúncios**. Os dois rascunhos aparecerão no painel, mas nada será publicado na internet.

## Testes e diagnóstico

```bash
node --test tests/*.test.js
node src/cli.js doctor
node src/cli.js demo
```

`demo` cria um aparelho fictício no banco local e processa duas preparações. Não há acesso externo.

## Habilitar o laboratório de ensino visual

Instale Playwright na pasta do projeto (requer internet):

```bash
npm install playwright
npx playwright install chromium
```

Inicie `node src/server.js`, acesse o painel, vá em **Ensinar**, selecione **Laboratório local**, inicie uma gravação, complete o formulário na janela aberta e clique em **Concluir e salvar habilidade** no painel. Depois revise os passos e marque a habilidade como revisada. O replay no laboratório usa dados de teste, nunca publica fora dele.

> **Atenção:** a gravação feita nesta versão é de eventos e descritores semânticos (não um vídeo da tela); o modo de gravação visual com mascaramento será adicionado depois. Dados digitados, senhas, cookies e códigos de autenticação não são incorporados às habilidades.

Para gravar manualmente pelo terminal (enquanto o servidor estiver ligado):

```bash
node src/cli.js teach lab publish
```

Você também pode selecionar OLX/Facebook em **Ensinar**, para inspecionar demonstrações em uma janela separada. **Não existe replay automático em plataformas reais nesta versão**, e nenhuma postagem, resposta ou decisão comercial será realizada pelo aplicativo.

## Organização

```text
BLUEPRINT.md                 arquitetura e pesquisa ampliada
README.md                    instalação e uso
INICIAR-WINDOWS.bat          inicia o servidor no Windows
src/server.js                HTTP/API e proteção de sessão local
src/store.js                 SQLite, produtos, rascunhos, filas, skills, auditoria
src/policy.js                regras do vendedor
src/worker.js                preparação idempotente de rascunhos
src/platforms/registry.js   domínios e estado dos conectores
src/automation/router.js    capacidades e reserva de sessão
src/browser/                 captura, replay e serviços de ensino
src/uploads.js               upload validado e armazenamento de fotos
src/ui/                      painel e laboratório de ensino
src/cli.js                   diagnóstico, seed e gravação via terminal
tests/                       testes automatizados
```

## Persistência e privacidade

Os dados ficam em `data/` (SQLite, uploads e perfis de navegador). A pasta está ignorada pelo Git. Não compartilhe a pasta `data/profiles` ou o banco sem verificar dados sensíveis. Para backup, feche o servidor e copie `data/` para armazenamento privado.

## Status transparente

| Capacidade | Situação |
|---|---|
| Cadastro + upload e rascunhos | Implementado e testado localmente |
| SQLite + API + fila básica | Implementado e testado localmente |
| Captura de demonstração por navegador | Código implementado; precisa de Playwright e testes no Windows |
| Replay no laboratório | Implementado; precisa de Playwright e verificação E2E real |
| Publicação real na OLX | Não implementada/homologada |
| Publicação real no Facebook | Não implementada/homologada |
| Leitura e respostas nos chats | Não implementadas/homologadas |
| WhatsApp, Telegram e IA | Previstas; não integradas nesta base |
| Aplicativo Tauri instalável | Previsto; esta versão roda como servidor local |

## Referências, políticas e testes de aceite

Leia `BLUEPRINT.md`. Fontes oficiais de documentação: https://playwright.dev/docs/codegen-intro e https://playwright.dev/docs/auth. Termos: https://ajuda.olx.com.br/s/article/termos-e-condicoes-de-uso e https://www.facebook.com/terms.php. Uso de automações em sites reais pode estar sujeito a restrições ou suspensão; a publicação automatizada só pode ser habilitada depois de verificação de conformidade e testes autorizados.
