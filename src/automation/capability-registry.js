import { createCapabilityDescriptor, CAPABILITY_MODES } from '../contracts.js';
import { now } from '../utils.js';

const SCOPE_RANK = Object.freeze({
  disabled: 0,
  lab: 1,
  fixture: 2,
  commercial: 3,
});

export const TASK_CLASSES = Object.freeze([
  'known_form',
  'changed_form',
  'visual_ambiguity',
  'unknown_flow',
]);

const TASK_CLASS_AFFINITY = Object.freeze({
  known_form: new Set(['playwright-deterministic', 'playwright-accessibility']),
  changed_form: new Set([
    'testing-library-dom',
    'adaptive-dom-signature',
    'bounded-form-observer',
    'chromium-cdp',
    'playwright-accessibility',
  ]),
  visual_ambiguity: new Set([
    'local-vision',
    'midscene',
    'stagehand',
    'playwright-accessibility',
    'adaptive-dom-signature',
  ]),
  unknown_flow: new Set([
    'agent-browser',
    'browseruse',
    'skyvern',
    'stagehand',
    'bounded-form-observer',
    'playwright-accessibility',
  ]),
});

function resolveHardwareTier(hardwareProfile) {
  if (!hardwareProfile || typeof hardwareProfile !== 'object') return 'unknown';
  const tierRaw = String(hardwareProfile.tier || '').toLowerCase();
  const ramGb = Number(hardwareProfile.ramGb ?? hardwareProfile.totalRamGb);
  if (
    tierRaw === 'low' ||
    tierRaw === 'low-ram' ||
    hardwareProfile.lowMemoryProfile === true ||
    hardwareProfile.lowRamDevice === true ||
    (Number.isFinite(ramGb) && ramGb > 0 && ramGb <= 8)
  ) {
    return 'low';
  }
  if (tierRaw === 'high' || tierRaw === 'heavy' || (Number.isFinite(ramGb) && ramGb >= 16)) {
    return 'high';
  }
  if (tierRaw === 'medium' || tierRaw === 'compact' || (Number.isFinite(ramGb) && ramGb > 8)) {
    return 'medium';
  }
  return 'unknown';
}

/**
 * Capability Registry normativo (docs/DESAPEGA.md §6, docs/CONTRATOS_E_ARQUITETURA.md §3-4).
 *
 * Mantém descritores tipados por especialista/SDK, saúde por grupo de dependência
 * (bulkhead compartilhado como chromium-cdp ou local-llm), escopo de qualificação
 * e ordenação por evidência medida (confiabilidade, amostra, latência).
 */
export class CapabilityRegistry {
  constructor({ clock = Date.now, groupCooldownMs = 30_000, groupFailureThreshold = 3 } = {}) {
    this.clock = clock;
    this.groupCooldownMs = groupCooldownMs;
    this.groupFailureThreshold = groupFailureThreshold;
    this.descriptors = new Map();
    this.groupHealth = new Map();
    this.metrics = new Map();
  }

  register(input) {
    const descriptor = createCapabilityDescriptor(input);
    this.descriptors.set(descriptor.id, descriptor);
    if (!this.groupHealth.has(descriptor.dependencyGroup)) {
      this.groupHealth.set(descriptor.dependencyGroup, {
        failures: 0,
        openUntil: 0,
        lastErrorClass: null,
        updatedAt: now(),
      });
    }
    return descriptor;
  }

  get(id) {
    return this.descriptors.get(id) ?? null;
  }

  list() {
    return [...this.descriptors.values()];
  }

  updateHealth(id, { health, qualificationScope, testedAt } = {}) {
    const existing = this.descriptors.get(id);
    if (!existing) return null;
    const updated = createCapabilityDescriptor({
      ...existing,
      health: health ?? existing.health,
      qualificationScope: qualificationScope ?? existing.qualificationScope,
      testedAt: testedAt ?? now(),
    });
    this.descriptors.set(id, updated);
    return updated;
  }

  recordOutcome(id, { ok, latencyMs = 0, errorClass = null } = {}) {
    const desc = this.descriptors.get(id);
    if (!desc) return null;
    const prev = this.metrics.get(id) ?? {
      attempts: 0,
      successes: 0,
      failures: 0,
      meanLatencyMs: 0,
      lastAt: 0,
    };
    const attempts = prev.attempts + 1;
    const successes = prev.successes + (ok ? 1 : 0);
    const failures = prev.failures + (ok ? 0 : 1);
    const sampleLatency = Number.isFinite(Number(latencyMs)) && Number(latencyMs) >= 0 ? Number(latencyMs) : 0;
    const meanLatencyMs = prev.meanLatencyMs + (sampleLatency - prev.meanLatencyMs) / attempts;
    const next = { attempts, successes, failures, meanLatencyMs, lastAt: this.clock() };
    this.metrics.set(id, next);

    const group = this.groupHealth.get(desc.dependencyGroup) ?? {
      failures: 0,
      openUntil: 0,
      lastErrorClass: null,
      updatedAt: now(),
    };
    if (ok) {
      group.failures = 0;
      group.openUntil = 0;
      group.lastErrorClass = null;
    } else if (['browser_crash', 'dependency_unhealthy', 'model_unavailable'].includes(errorClass)) {
      group.failures += 1;
      group.lastErrorClass = errorClass;
      if (group.failures >= this.groupFailureThreshold) {
        group.openUntil = this.clock() + this.groupCooldownMs;
      }
    }
    group.updatedAt = now();
    this.groupHealth.set(desc.dependencyGroup, group);
    return next;
  }

  isGroupHealthy(dependencyGroup) {
    const group = this.groupHealth.get(dependencyGroup);
    if (!group) return true;
    return !(group.openUntil > this.clock());
  }

  _isEligible(desc, { operation, mode, requiredScope, excludeGroups, hardwareTier }) {
    if (!CAPABILITY_MODES.includes(mode)) return false;
    const minRank = SCOPE_RANK[requiredScope] ?? 1;
    const excluded = excludeGroups instanceof Set ? excludeGroups : new Set(excludeGroups);
    if (desc.health === 'unavailable' || desc.health === 'unhealthy') return false;
    if (!desc.modes.includes(mode)) return false;
    if (operation && desc.operations.length > 0 && !desc.operations.includes(operation)) return false;
    if ((SCOPE_RANK[desc.qualificationScope] ?? 0) < minRank) return false;
    if (excluded.has(desc.dependencyGroup)) return false;
    if (!this.isGroupHealthy(desc.dependencyGroup)) return false;
    if (hardwareTier === 'low' && ['local-llm', 'local-vlm'].includes(desc.dependencyGroup)) return false;
    return true;
  }

  _scoreDescriptor(desc, { taskClass = null, hardwareTier = 'unknown' } = {}) {
    const m = this.metrics.get(desc.id);
    const reliability = m ? (m.successes + 1) / (m.attempts + 2) : 0.5;
    const latencyPenalty = m ? Math.min(m.meanLatencyMs / 10_000, 0.25) : 0;
    const healthBonus = desc.health === 'healthy' ? 0.1 : 0;
    let taskBonus = 0;
    if (taskClass && TASK_CLASS_AFFINITY[taskClass]?.has(desc.id)) {
      if (taskClass === 'known_form') {
        taskBonus = desc.id === 'playwright-deterministic' ? 0.3 : 0.12;
      } else {
        taskBonus = 0.12;
      }
    }
    const hardwarePenalty =
      hardwareTier === 'medium' && ['local-llm', 'local-vlm'].includes(desc.dependencyGroup) ? 0.18 : 0;
    return Math.max(0.01, reliability + healthBonus + taskBonus - latencyPenalty - hardwarePenalty);
  }

  /**
   * Ranqueia todas as capacidades registradas com base apenas em disponibilidade real e evidência medida.
   * Capacidades indisponíveis, não saudáveis ou fora do escopo recebem score 0.
   */
  rank({
    operation = null,
    mode = 'observe',
    requiredScope = 'lab',
    excludeGroups = [],
    hardwareProfile = null,
    taskClass = null,
  } = {}) {
    const excluded = new Set(excludeGroups);
    const hardwareTier = resolveHardwareTier(hardwareProfile);
    const defaultMetrics = { attempts: 0, successes: 0, failures: 0, meanLatencyMs: 0, lastAt: 0 };

    return this.list()
      .map((desc) => {
        const eligible = this._isEligible(desc, {
          operation,
          mode,
          requiredScope,
          excludeGroups: excluded,
          hardwareTier,
        });
        const metrics = { ...(this.metrics.get(desc.id) ?? defaultMetrics) };
        const score = eligible ? Number(this._scoreDescriptor(desc, { taskClass, hardwareTier }).toFixed(4)) : 0;
        return {
          id: desc.id,
          score,
          health: desc.health,
          qualificationScope: desc.qualificationScope,
          dependencyGroup: desc.dependencyGroup,
          metrics,
        };
      })
      .sort((a, b) => b.score - a.score || b.metrics.successes - a.metrics.successes || a.id.localeCompare(b.id));
  }

  /**
   * Seleciona candidatos qualificados para (operation, mode, requiredScope),
   * filtrando saúde, grupo de dependência, perfil de hardware e classe de tarefa.
   */
  select({
    operation,
    mode = 'observe',
    requiredScope = 'lab',
    excludeGroups = [],
    hardwareProfile = null,
    taskClass = null,
  } = {}) {
    if (!CAPABILITY_MODES.includes(mode)) return [];
    const excluded = new Set(excludeGroups);
    const hardwareTier = resolveHardwareTier(hardwareProfile);

    const eligible = this.list().filter((desc) =>
      this._isEligible(desc, {
        operation,
        mode,
        requiredScope,
        excludeGroups: excluded,
        hardwareTier,
      })
    );

    return eligible.sort(
      (a, b) =>
        this._scoreDescriptor(b, { taskClass, hardwareTier }) -
        this._scoreDescriptor(a, { taskClass, hardwareTier })
    );
  }

  snapshot() {
    return {
      capabilities: this.list().map((desc) => ({
        ...desc,
        metrics: this.metrics.get(desc.id) ?? { attempts: 0, successes: 0, failures: 0, meanLatencyMs: 0, lastAt: 0 },
        groupHealthy: this.isGroupHealthy(desc.dependencyGroup),
      })),
      dependencyGroups: Object.fromEntries(
        [...this.groupHealth.entries()].map(([group, state]) => [
          group,
          { ...state, healthy: this.isGroupHealthy(group) },
        ]),
      ),
    };
  }
}

/**
 * Registra os especialistas reais presentes no núcleo sem inflar qualificação comercial.
 */
export function registerBuiltinCapabilities(registry, { playwrightVersion = '1.65.1', agentBrowserReady = false, optionalObservers = null, nativeDialogReady = false, localVisionReady = false } = {}) {
  const fieldOps = ['prepareForm', 'publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability'];
  registry.register({
    id: 'playwright-deterministic',
    sdkVersion: playwrightVersion,
    operations: fieldOps,
    modes: ['observe', 'execute', 'verify'],
    dependencyGroup: 'chromium-cdp',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'playwright-accessibility',
    sdkVersion: playwrightVersion,
    operations: fieldOps,
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-cdp',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'testing-library-dom',
    sdkVersion: '10.4.1',
    operations: ['prepareForm', 'publish', 'editListing'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-dom',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'chromium-cdp',
    sdkVersion: playwrightVersion,
    operations: ['prepareForm', 'publish', 'editListing'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-cdp',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'bounded-form-observer',
    sdkVersion: 'builtin',
    operations: ['prepareForm', 'publish', 'editListing'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-dom',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'adaptive-dom-signature',
    sdkVersion: 'builtin',
    operations: ['prepareForm', 'publish', 'editListing'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-dom',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  registry.register({
    id: 'agent-browser',
    sdkVersion: '0.44.0',
    operations: ['prepareForm', 'publish'],
    modes: ['observe'],
    dependencyGroup: 'chromium-cdp',
    health: agentBrowserReady ? 'healthy' : 'unavailable',
    qualificationScope: agentBrowserReady ? 'lab' : 'disabled',
  });
  registry.register({
    id: 'native-file-dialog',
    sdkVersion: 'win32-uia',
    operations: ['uploadPhotos'],
    modes: ['execute', 'verify'],
    dependencyGroup: 'windows-uia',
    health: nativeDialogReady ? 'healthy' : 'degraded',
    qualificationScope: nativeDialogReady ? 'fixture' : 'lab',
  });
  registry.register({
    id: 'local-vision',
    sdkVersion: 'ollama-local',
    operations: ['prepareForm', 'publish'],
    modes: ['observe', 'plan'],
    dependencyGroup: 'local-llm',
    health: localVisionReady ? 'healthy' : 'unavailable',
    qualificationScope: localVisionReady ? 'lab' : 'disabled',
  });
  registry.register({
    id: 'webextension-companion',
    sdkVersion: '0.2.1-mv3',
    operations: ['prepareForm', 'publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability'],
    modes: ['observe', 'execute', 'verify'],
    dependencyGroup: 'browser-extension-native',
    health: 'degraded',
    qualificationScope: 'lab',
  });
  registry.register({
    id: 'olx-official-api',
    sdkVersion: 'olx-oauth-v1',
    operations: ['publish', 'editListing', 'updateAvailability'],
    modes: ['execute', 'verify'],
    dependencyGroup: 'olx-official-http',
    health: 'unavailable',
    qualificationScope: 'disabled',
  });
  registry.register({
    id: 'mobile-companion-relay',
    sdkVersion: '0.2.1',
    operations: ['readInbox', 'sendMessage'],
    modes: ['observe'],
    dependencyGroup: 'mobile-companion',
    health: 'healthy',
    qualificationScope: 'lab',
  });
  registry.register({
    id: 'email-notification-intake',
    sdkVersion: '0.2.1',
    operations: ['readInbox', 'verify'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'email-intake',
    health: 'healthy',
    qualificationScope: 'lab',
  });
  const optionalStatus = typeof optionalObservers?.status === 'function' ? optionalObservers.status() : {};
  for (const id of ['stagehand', 'midscene', 'browseruse', 'skyvern']) {
    const info = optionalStatus?.[id];
    const ready = Boolean(info?.installed && info?.verified && info?.eligible);
    registry.register({
      id,
      sdkVersion: info?.version || 'optional',
      operations: ['prepareForm', 'publish'],
      modes: id === 'browseruse' || id === 'skyvern' ? ['observe', 'plan'] : ['observe'],
      dependencyGroup: id === 'midscene' ? 'local-vlm' : 'chromium-cdp',
      health: ready ? 'healthy' : 'unavailable',
      qualificationScope: ready ? 'lab' : 'disabled',
    });
  }
  return registry;
}
