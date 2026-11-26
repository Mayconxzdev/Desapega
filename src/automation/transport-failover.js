import { now } from '../utils.js';

export const EXTERNAL_RESTRICTION_ERRORS = new Set([
  'auth_required',
  'permission_denied',
  'captcha_or_waf',
  'rate_limited',
  'external_restriction',
]);

export const POST_COMMIT_UNCERTAIN_ERRORS = new Set([
  'commit_uncertain',
  'awaiting_verification',
]);

/**
 * Mapa normativo de transportes independentes por operação e plataforma.
 * Cada entrada declara explicitamente seu `dependencyGroup` para impedir
 * falsa redundância (dois wrappers do mesmo `chromium-cdp` nunca contam
 * como failover independente entre si).
 */
export const DEFAULT_TRANSPORT_CHAIN = Object.freeze([
  {
    id: 'playwright-browser',
    dependencyGroup: 'chromium-cdp',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability', 'uploadPhotos'],
    description: 'Automação determinística e semântica via Playwright/CDP em perfil isolado',
  },
  {
    id: 'webextension-companion',
    dependencyGroup: 'browser-extension-native',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability'],
    description: 'Extensão WebExtension própria (Chrome/Edge/Firefox MV3) + Native Messaging',
  },
  {
    id: 'olx-official-api',
    dependencyGroup: 'olx-official-http',
    platforms: ['olx'],
    operations: ['publish', 'editListing', 'updateAvailability'],
    description: 'Cliente HTTP oficial OLX OAuth (quando credenciais oficiais configuradas)',
  },
  {
    id: 'windows-uia-desktop',
    dependencyGroup: 'windows-uia',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['uploadPhotos'],
    description: 'Automação nativa Windows UI Automation (FlaUI 5.0 / Win32 UIA)',
  },
  {
    id: 'mobile-companion-relay',
    dependencyGroup: 'mobile-companion',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['readInbox', 'sendMessage'],
    description: 'Relay de eventos e notificações móveis (WhatsApp/Telegram/Android Companion)',
  },
  {
    id: 'email-notification-intake',
    dependencyGroup: 'email-intake',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['readInbox', 'verify'],
    description: 'Ingestor passivo de e-mails de notificação OLX/Facebook para evidência e gatilho de inbox',
  },
]);

/**
 * Orquestrador de Failover Multi-Transporte com Independência Real.
 *
 * - Seleciona automaticamente transportes saudáveis de grupos de dependência distintos.
 * - Em falha técnica, avança para o próximo transporte independente sem expor
 *   detalhes técnicos ao vendedor.
 * - Em restrição externa (CAPTCHA/2FA/WAF/auth_required), interrompe a plataforma
 *   afetada preservando o estado, sem tentar burlar a restrição e sem afetar outras plataformas.
 * - Em estado incerto pós-commit (`commit_uncertain`), bloqueia retry cego e exige reconciliação.
 */
export class TransportFailoverOrchestrator {
  constructor({
    capabilityRegistry = null,
    eventHub = null,
    transports = DEFAULT_TRANSPORT_CHAIN,
    clock = Date.now,
  } = {}) {
    this.capabilityRegistry = capabilityRegistry;
    this.eventHub = eventHub;
    this.transports = [...transports];
    this.clock = clock;
    this.executors = new Map();
    this.history = [];
  }

  registerExecutor(transportId, fn) {
    if (typeof fn !== 'function') {
      throw new Error(`Executor para transporte '${transportId}' deve ser uma função.`);
    }
    this.executors.set(transportId, fn);
  }

  /**
   * Retorna os transportes elegíveis para (platform, operation), garantindo no máximo
   * um representante por `dependencyGroup` na cadeia de failover independente.
   */
  planIndependentChain({ platform, operation, excludeGroups = [] } = {}) {
    const excluded = new Set(excludeGroups);
    const seenGroups = new Set();
    const chain = [];

    for (const t of this.transports) {
      if (!t.platforms.includes(platform)) continue;
      if (!t.operations.includes(operation)) continue;
      if (excluded.has(t.dependencyGroup)) continue;
      if (seenGroups.has(t.dependencyGroup)) continue;

      if (this.capabilityRegistry && !this.capabilityRegistry.isGroupHealthy(t.dependencyGroup)) {
        continue;
      }

      const cap = this.capabilityRegistry?.get(t.id);
      if (cap && (cap.health === 'unavailable' || cap.health === 'unhealthy')) {
        continue;
      }

      seenGroups.add(t.dependencyGroup);
      chain.push(t);
    }

    return chain;
  }

  /**
   * Executa uma operação comercial percorrendo automaticamente transportes
   * de grupos de dependência independentes em caso de falha técnica.
   */
  async executeWithFailover({
    platform,
    operation,
    context = {},
    executors = null,
  } = {}) {
    const chain = this.planIndependentChain({ platform, operation });
    const attempted = [];
    const failedGroups = new Set();

    for (const transport of chain) {
      if (failedGroups.has(transport.dependencyGroup)) continue;
      const fn = executors?.[transport.id] || this.executors.get(transport.id);
      if (typeof fn !== 'function') continue;

      const startedAt = this.clock();
      try {
        const result = await fn({ platform, operation, transport, context });
        const latencyMs = Math.max(0, this.clock() - startedAt);
        attempted.push({
          transportId: transport.id,
          dependencyGroup: transport.dependencyGroup,
          ok: true,
          latencyMs,
        });
        this.capabilityRegistry?.recordOutcome(transport.id, { ok: true, latencyMs });

        const record = {
          ok: true,
          platform,
          operation,
          selectedTransport: transport.id,
          selectedGroup: transport.dependencyGroup,
          failoverUsed: attempted.length > 1,
          attempted,
          result,
          at: now(),
        };
        this._pushHistory(record);
        return record;
      } catch (err) {
        const latencyMs = Math.max(0, this.clock() - startedAt);
        const errorClass = String(err?.errorClass || err?.code || 'dependency_unhealthy');
        const message = String(err?.message || err);

        attempted.push({
          transportId: transport.id,
          dependencyGroup: transport.dependencyGroup,
          ok: false,
          errorClass,
          message,
          latencyMs,
        });

        this.capabilityRegistry?.recordOutcome(transport.id, { ok: false, latencyMs, errorClass });

        // Pós-commit incerto: jamais fazer failover cego; rotear para reconciliação.
        if (POST_COMMIT_UNCERTAIN_ERRORS.has(errorClass)) {
          this.eventHub?.ingest({
            source: 'worker',
            eventType: 'EffectUncertain',
            platform,
            payload: { operation, transportId: transport.id, errorClass, message },
          });
          const record = {
            ok: false,
            status: 'awaiting_verification',
            requiresReconciliation: true,
            platform,
            operation,
            errorClass,
            message,
            attempted,
            at: now(),
          };
          this._pushHistory(record);
          return record;
        }

        // Restrição externa (CAPTCHA/2FA/WAF/auth): preservar estado e parar failover nesta plataforma.
        if (EXTERNAL_RESTRICTION_ERRORS.has(errorClass)) {
          this.eventHub?.ingest({
            source: 'worker',
            eventType: 'ExternalRestrictionDetected',
            platform,
            payload: { operation, transportId: transport.id, errorClass, message },
          });
          const record = {
            ok: false,
            status: 'blocked_external',
            externalRestriction: true,
            preserveState: true,
            platform,
            operation,
            errorClass,
            message,
            attempted,
            at: now(),
          };
          this._pushHistory(record);
          return record;
        }

        // Falha técnica: marca o dependencyGroup como falho nesta tentativa e avança para o próximo grupo independente.
        failedGroups.add(transport.dependencyGroup);
      }
    }

    const record = {
      ok: false,
      status: 'all_transports_exhausted',
      platform,
      operation,
      attempted,
      at: now(),
    };
    this._pushHistory(record);
    return record;
  }

  _pushHistory(entry) {
    this.history.push(entry);
    if (this.history.length > 50) this.history.shift();
  }

  independenceMatrix() {
    const byGroup = new Map();
    for (const t of this.transports) {
      const cap = this.capabilityRegistry?.get(t.id);
      const groupHealthy = this.capabilityRegistry ? this.capabilityRegistry.isGroupHealthy(t.dependencyGroup) : true;
      byGroup.set(t.dependencyGroup, {
        dependencyGroup: t.dependencyGroup,
        transportId: t.id,
        platforms: t.platforms,
        operations: t.operations,
        description: t.description,
        health: cap?.health ?? 'registered',
        qualificationScope: cap?.qualificationScope ?? 'lab',
        groupHealthy,
      });
    }
    return {
      independentGroupCount: byGroup.size,
      groups: [...byGroup.values()],
      recentFailovers: this.history.slice(-15),
    };
  }
}
