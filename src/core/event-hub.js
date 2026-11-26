import { now, uid } from '../utils.js';
import { redactSecrets } from '../security.js';

export const AUTHORIZED_EVENT_SOURCES = Object.freeze([
  'whatsapp',
  'telegram',
  'webextension',
  'browser-polling',
  'worker',
  'desktop-uia',
  'mobile-companion',
  'email-intake',
]);

const DEFAULT_SOURCE_GROUPS = Object.freeze({
  whatsapp: 'channel-whatsapp',
  telegram: 'channel-telegram',
  webextension: 'browser-extension-native',
  'browser-polling': 'chromium-cdp',
  worker: 'core-worker',
  'desktop-uia': 'windows-uia',
  'mobile-companion': 'mobile-companion',
  'email-intake': 'email-intake',
});

const DEDUP_SETTING_KEY = 'event_hub.seen_keys';

/**
 * Central de Eventos Unificada do Desapega Hybrid.
 *
 * Reúne múltiplas fontes autorizadas (WhatsApp, Telegram, WebExtension/Native Messaging,
 * polling de navegador, worker, UIA desktop e Android/mobile companion) em envelopes
 * tipados e redigidos, com deduplicação persistente, circuit breaker por fonte e
 * isolamento de falhas entre assinantes.
 */
export class EventHub {
  constructor({
    store = null,
    clock = Date.now,
    maxHistory = 100,
    maxDedupKeys = 500,
    sourceFailureThreshold = 3,
    sourceCooldownMs = 30_000,
  } = {}) {
    this.store = store;
    this.clock = clock;
    this.maxHistory = maxHistory;
    this.maxDedupKeys = maxDedupKeys;
    this.sourceFailureThreshold = sourceFailureThreshold;
    this.sourceCooldownMs = sourceCooldownMs;

    this.subscribers = new Map();
    this.history = [];
    this.seenKeys = new Set();
    this.sourceHealth = new Map();

    for (const source of AUTHORIZED_EVENT_SOURCES) {
      this.sourceHealth.set(source, {
        source,
        dependencyGroup: DEFAULT_SOURCE_GROUPS[source] || source,
        ingested: 0,
        deduplicated: 0,
        failures: 0,
        consecutiveFailures: 0,
        openUntil: 0,
        lastEventAt: null,
        lastError: null,
      });
    }

    this._hydrateSeenKeys();
  }

  _hydrateSeenKeys() {
    if (!this.store || typeof this.store.getSetting !== 'function') return;
    try {
      const saved = this.store.getSetting(DEDUP_SETTING_KEY, []);
      if (Array.isArray(saved)) {
        for (const key of saved.slice(-this.maxDedupKeys)) {
          if (typeof key === 'string' && key) this.seenKeys.add(key);
        }
      }
    } catch {
      // Ignore storage errors during bootstrap.
    }
  }

  _persistSeenKeys() {
    if (!this.store || typeof this.store.setSetting !== 'function') return;
    try {
      const list = [...this.seenKeys].slice(-this.maxDedupKeys);
      this.store.setSetting(DEDUP_SETTING_KEY, list);
    } catch {
      // Non-fatal persistence fallback; in-memory dedup remains active.
    }
  }

  isSourceHealthy(source) {
    const state = this.sourceHealth.get(source);
    if (!state) return false;
    return !(state.openUntil > this.clock());
  }

  recordSourceFailure(source, error) {
    const state = this.sourceHealth.get(source);
    if (!state) return null;
    state.failures += 1;
    state.consecutiveFailures += 1;
    state.lastError = String(error?.message || error || 'unknown_source_error');
    if (state.consecutiveFailures >= this.sourceFailureThreshold) {
      state.openUntil = this.clock() + this.sourceCooldownMs;
    }
    return { ...state, healthy: this.isSourceHealthy(source) };
  }

  resetSourceHealth(source) {
    const state = this.sourceHealth.get(source);
    if (!state) return null;
    state.consecutiveFailures = 0;
    state.openUntil = 0;
    state.lastError = null;
    return { ...state, healthy: true };
  }

  subscribe(eventTypeOrWildcard, handler, { id = null } = {}) {
    if (typeof handler !== 'function') {
      throw new Error('Handler de assinatura do EventHub deve ser uma função.');
    }
    const key = String(eventTypeOrWildcard || '*');
    const subId = id || `sub-${uid()}`;
    const list = this.subscribers.get(key) || [];
    list.push({ id: subId, handler });
    this.subscribers.set(key, list);
    return () => {
      const current = this.subscribers.get(key) || [];
      this.subscribers.set(key, current.filter((item) => item.id !== subId));
    };
  }

  ingest({
    source,
    eventType,
    platform = 'system',
    dependencyGroup = null,
    correlationId = null,
    idempotencyKey = null,
    payload = {},
  } = {}) {
    if (!AUTHORIZED_EVENT_SOURCES.includes(source)) {
      throw Object.assign(new Error(`Fonte de evento não autorizada: ${source}`), {
        code: 'UNAUTHORIZED_EVENT_SOURCE',
      });
    }
    if (!eventType || typeof eventType !== 'string') {
      throw Object.assign(new Error('eventType é obrigatório para ingestão na Central de Eventos.'), {
        code: 'INVALID_EVENT_TYPE',
      });
    }

    const sourceState = this.sourceHealth.get(source);
    if (!this.isSourceHealthy(source)) {
      return {
        accepted: false,
        reason: 'source_circuit_open',
        source,
        openUntil: sourceState.openUntil,
      };
    }

    const dedupKey = idempotencyKey ? `${source}:${idempotencyKey}` : null;
    if (dedupKey && this.seenKeys.has(dedupKey)) {
      sourceState.deduplicated += 1;
      return {
        accepted: false,
        deduplicated: true,
        reason: 'duplicate_event',
        source,
        idempotencyKey,
      };
    }

    const envelope = Object.freeze({
      eventId: `hub-${uid()}`,
      schemaVersion: 1,
      source,
      dependencyGroup: dependencyGroup || DEFAULT_SOURCE_GROUPS[source] || source,
      eventType: String(eventType),
      platform: String(platform || 'system'),
      correlationId: correlationId || `corr-${uid()}`,
      idempotencyKey: idempotencyKey || null,
      occurredAt: now(),
      payload: redactSecrets(payload && typeof payload === 'object' ? payload : { value: payload }),
    });

    if (dedupKey) {
      this.seenKeys.add(dedupKey);
      if (this.seenKeys.size > this.maxDedupKeys) {
        const first = this.seenKeys.values().next().value;
        this.seenKeys.delete(first);
      }
      this._persistSeenKeys();
    }

    sourceState.ingested += 1;
    sourceState.consecutiveFailures = 0;
    sourceState.openUntil = 0;
    sourceState.lastEventAt = envelope.occurredAt;

    this.history.push(envelope);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    const delivered = [];
    const subscriberErrors = [];
    const targets = [
      ...(this.subscribers.get(envelope.eventType) || []),
      ...(this.subscribers.get('*') || []),
    ];

    for (const sub of targets) {
      try {
        sub.handler(envelope);
        delivered.push(sub.id);
      } catch (err) {
        subscriberErrors.push({ subscriberId: sub.id, error: String(err?.message || err) });
      }
    }

    return {
      accepted: true,
      deduplicated: false,
      envelope,
      deliveredCount: delivered.length,
      subscriberErrors,
    };
  }

  recent(limit = 25, { source = null, platform = null, eventType = null } = {}) {
    return this.history
      .filter((e) => (!source || e.source === source) && (!platform || e.platform === platform) && (!eventType || e.eventType === eventType))
      .slice(-Math.max(1, Math.min(limit, this.maxHistory)));
  }

  status() {
    const sources = {};
    for (const [key, state] of this.sourceHealth.entries()) {
      sources[key] = {
        ...state,
        healthy: this.isSourceHealthy(key),
      };
    }
    return {
      authorizedSources: [...AUTHORIZED_EVENT_SOURCES],
      totalEvents: this.history.length,
      dedupCacheSize: this.seenKeys.size,
      sources,
      recentEvents: this.history.slice(-20),
    };
  }
}
