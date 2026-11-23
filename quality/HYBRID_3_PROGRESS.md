# Hybrid 3.0 — etapa 1 (candidata, não homologada)

Base: c043d14f95a12a5932deb02b7e016cb7162a8b5f. Esta branch não libera publicação externa.

- Worker: confirmação explícita, bloqueios e estados incertos preservados.
- Recuperação após reinício: mutações externas interrompidas aguardam reconciliação.
- Reconciliação: ausência de evidência não é evidência de ausência.
- Inbox: não atribuir conversas reais ao primeiro produto.
- CI: build do frontend e sidecar e instalação do Chromium antes dos testes; artefato NSIS após build.

Testes de regressão adicionados; ainda precisam rodar na CI. Não houve execução em contas reais ou Windows limpo nesta etapa. A arquitetura visual, comunicação alternativa, provisionamento de IA e adaptadores completos permanecem pendentes de integração e homologação.
