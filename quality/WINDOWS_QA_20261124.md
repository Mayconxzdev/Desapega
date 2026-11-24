# Homologação Windows — 2026-11-24

**Estado: candidata; Partes 1 e 2 não liberadas para produção.**

Base original: 4f35bf0955d28a7f340886e77653efef7f52b609.
Correções publicadas: 2312e9430cfb2e7b58e603bf6d96eab06ceb4275.
Ambiente: Windows x64, clone isolado, Node 22.23.5 portátil (SHA-256 conferido), Playwright Chromium 159.0.8154.6 / build 1255. Publicação real desativada.

## Evidências desta execução

- Regressão inicial Node 22 (sem os dois testes nativos): 231/246, 15 falhas; algumas por configuração do ambiente e fixtures antigas.
- Regressão integral após correções: 248/250 aprovados, 2 falhas, 0 ignorados/cancelados, 78 arquivos, 135124,75 ms. Gate corretamente recusado.
- Suites focadas anteriores: Parte 1, 119/119; Parte 2, 26/26; Python, 3/3. Não somar à regressão integral.
- Dependências raiz e frontend instaladas com lockfile e --ignore-scripts; configuração npm preexistente da máquina impediu npm ci normal. Importações DPAPI e Baileys verificadas.
- npm audit raiz e frontend: zero vulnerabilidades reportadas. Frontend e sidecar compilados.
- Extensão real carregada pelo Chromium exigido: aprovado.
- Helper FlaUI 5.0.0 compilado com .NET 8.
- Rust GNU: falha de build Tauri (STATUS_ACCESS_VIOLATION). Nova execução com toolchain MSVC instalado: cargo test --locked --lib, 3/3 aprovados; monitor isolado 2/2.
- Modelo local qwen3:4b: benchmark real com dados sintéticos recusado, 1/5, duas falhas críticas, quatro casos de runtimeMismatch, p95 15090,69 ms, zero violações reportadas. Não aprovado nem promovido.

## Alterações verificadas

Correção do benchmark automático quando um servidor responde mas nenhum modelo compatível está instalado; diagnóstico limitado de diálogo nativo; TAP explícito; testes de navegador real e fixtures atualizadas para validar identidade, homologação de upload, deduplicação, controle de sessão e rejeição de ações inseguras. Sem afrouxar gates de publicação.

## Bloqueios remanescentes

1. Testes físicos UI Automation e FlaUI falham. Diagnóstico isolado: Chromium atual cria diálogo Abrir #32770 em filho direto chrome.exe --type=utility --utility-sub-type=chrome.mojom.UtilWin, mesmo executável e sessão, com owner do navegador controlado. O provider UIA omite controles clássicos do seletor. A investigação local de propriedade, HWND e controles específicos não concluiu o fluxo; não incorporar alterações experimentais sem testes físicos positivos e negativos.
2. NSIS final, instalação/atualização/desinstalação em Windows limpo não homologados. Teste da biblioteca Rust não equivale a instalador validado.
3. Modelos locais e visão, SDKs opcionais originais, desempenho físico e homologação de ponta a ponta ainda não concluídos.
4. Não houve login real, anúncio publicado, mensagem enviada a comprador nem venda em plataforma externa. Validar contas e operações autorizadas, observando termos e restrições das plataformas.
5. CI remota não substituída pela prova local. Manter PR em draft e publicação real desligada. Não fazer merge ou distribuir como release estável até aceite completo.

Logs locais preservados na pasta qa-local do clone isolado; não versionar dados de usuário, caches ou binários de teste.
