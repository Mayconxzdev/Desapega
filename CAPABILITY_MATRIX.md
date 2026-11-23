# Matriz de Capacidades — Desapega Hybrid

Esta matriz reflete o estado real das capacidades expostas por `src/platforms/adapters.js` (`operationStatus`, `detailedCapabilities`) e `src/automation/router.js` (`CAPABILITIES`).

| Capacidade / Operação | Laboratório (`/lab`) | OLX Brasil (`olx`) | Facebook Marketplace (`facebook`) | WhatsApp (`whatsapp`) | Observação |
|---|---|---|---|---|---|
| **Cadastro local de produto + fotos** | Implementado & Operacional | Implementado & Operacional | Implementado & Operacional | Implementado (via NLP `"Desapega,"`) | Sem ação externa |
| **Geração de rascunho comercial** | Implementado & Operacional | Implementado & Operacional | Implementado & Operacional | N/A | Regras de `policy.js` aplicadas |
| **Login manual / Conexão de conta** | N/A | Implementado (navegador assistido + `"Terminei o login"`) | Implementado (navegador assistido + pré-checagem DNS) | Implementado (QR Code / Código 8 chars) | Exige ação humana presencial; não homologado em conta real |
| **Verificação de sessão salva (`checkSession`)** | Implementado & Operacional | Implementado (injeta `storageState` DPAPI) | Implementado (injeta `storageState` DPAPI) | Implementado (`autoRestoreIfSaved`) | Depende de sessão real válida |
| **Gravação & Replay Teach Studio (IR v2)** | Implementado & Testado E2E em Chrome | Implementado em modo assistido (para antes de publicar) | Implementado em modo assistido (para antes de publicar) | N/A | Habilidades iniciam como `draft` |
| **Publicação ao vivo (`publishLive`)** | Implementado & Testado E2E em Chrome | **Bloqueado** (`livePublishingEnabled: false`) | **Bloqueado** (`livePublishingEnabled: false`) | N/A | Exige homologação em conta real |
| **Leitura de inbox ao vivo (`monitorInbox`)** | Implementado & Testado E2E em Chrome | **Bloqueado** (cai para modo assistido se não homologado) | **Bloqueado** (cai para modo assistido se não homologado) | Implementado (recebe comandos do vendedor) | Exige homologação em conta real |
| **Envio de resposta ao comprador (`sendMessage`)** | Implementado & Testado E2E em Chrome | **Bloqueado** (cai para modo assistido se não homologado) | **Bloqueado** (cai para modo assistido se não homologado) | Implementado (confirmações e pedidos de aprovação) | Exige aprovação humana para descontos/fechamento |
| **Edição / Pausa / Baixa ao vivo (`updateAvailability`)** | Implementado & Testado E2E em Chrome | **Bloqueado** (retorna `assisted_required` sem procedimento homologado) | **Bloqueado** (retorna `assisted_required` sem procedimento homologado) | Implementado (`pausar`/`retomar` anúncios) | Reconciliação obrigatória para resultados incertos |
| **Contorno de CAPTCHA / 2FA / Anti-bot** | **Nunca implementado** | **Nunca implementado** | **Nunca implementado** | **Nunca implementado** | Sempre transiciona para intervenção humana |
