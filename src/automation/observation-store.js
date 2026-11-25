import { createObservation } from '../contracts.js';

const FORBIDDEN_PATTERNS = [
  /bearer\s+[a-z0-9._-]{10,}/i,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /(?:cookie|set-cookie|password|passwd|minpricecents|min_price)/i,
  /<script\b|javascript:/i,
];

function containsSensitiveOrExecutable(value) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return FORBIDDEN_PATTERNS.some((rx) => rx.test(serialized));
}

/**
 * Shared Observation Store (docs/DESAPEGA.md §7, docs/CONTRATOS_E_ARQUITETURA.md §3-4).
 *
 * Mantém observações efêmeras vinculadas a (operationId, snapshotId) com TTL curto,
 * bloqueio de vazamento de segredos/HTML executável, invalidação por mudança de
 * snapshot e verificação consensual entre múltiplos especialistas.
 */
export class SharedObservationStore {
  constructor({ clock = Date.now, ttlMs = 30_000, maxEntries = 256 } = {}) {
    this.clock = clock;
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.entries = new Map();
    this.activeSnapshots = new Map();
  }

  /**
   * Atualiza o snapshot ativo de uma operação, invalidando observações de gerações anteriores.
   */
  setActiveSnapshot(operationId, snapshotId) {
    if (!operationId || !snapshotId) return;
    const prev = this.activeSnapshots.get(operationId);
    this.activeSnapshots.set(operationId, snapshotId);
    if (prev && prev !== snapshotId) {
      for (const [key, item] of this.entries.entries()) {
        if (item.operationId === operationId && item.observation.snapshotId !== snapshotId) {
          this.entries.delete(key);
        }
      }
    }
  }

  prune() {
    const cutoff = this.clock() - this.ttlMs;
    for (const [key, item] of this.entries.entries()) {
      if (item.storedAt < cutoff) this.entries.delete(key);
    }
  }

  record(operationId, observationInput) {
    this.prune();
    if (!operationId || typeof operationId !== 'string') {
      throw new Error('SharedObservationStore.record exige operationId.');
    }
    const observation = createObservation(observationInput);
    if (
      containsSensitiveOrExecutable(observation.candidateRef) ||
      containsSensitiveOrExecutable(observation.confidenceEvidence)
    ) {
      throw Object.assign(new Error('Observação rejeitada por conter dado sensível ou executável.'), {
        code: 'OBSERVATION_REJECTED',
      });
    }
    const active = this.activeSnapshots.get(operationId);
    if (active && active !== observation.snapshotId) {
      return { accepted: false, reason: 'stale_version', observation };
    }
    if (!active) {
      this.activeSnapshots.set(operationId, observation.snapshotId);
    }
    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey) this.entries.delete(oldestKey);
    }
    this.entries.set(observation.id, {
      operationId,
      storedAt: this.clock(),
      observation,
    });
    return { accepted: true, observation };
  }

  listForSnapshot(operationId, snapshotId, { semanticRole = null } = {}) {
    this.prune();
    const active = this.activeSnapshots.get(operationId);
    if (active && active !== snapshotId) return [];
    const results = [];
    for (const item of this.entries.values()) {
      if (item.operationId !== operationId) continue;
      if (item.observation.snapshotId !== snapshotId) continue;
      if (semanticRole && item.observation.semanticRole !== semanticRole) continue;
      results.push(item.observation);
    }
    return results;
  }

  /**
   * Avalia consenso entre especialistas para (operationId, snapshotId, semanticRole).
   * Se dois produtores independentes divergem no candidateRef, reporta conflito explícito.
   */
  evaluateConsensus(operationId, snapshotId, semanticRole) {
    const obs = this.listForSnapshot(operationId, snapshotId, { semanticRole });
    if (!obs.length) {
      return { status: 'empty', candidateRef: null, producers: [], observationIds: [] };
    }
    const byCandidate = new Map();
    for (const o of obs) {
      if (!byCandidate.has(o.candidateRef)) byCandidate.set(o.candidateRef, []);
      byCandidate.get(o.candidateRef).push(o);
    }
    if (byCandidate.size > 1) {
      return {
        status: 'conflict',
        candidateRef: null,
        candidates: [...byCandidate.keys()],
        producers: [...new Set(obs.map((o) => o.producer))],
        observationIds: obs.map((o) => o.id),
      };
    }
    const [candidateRef, list] = [...byCandidate.entries()][0];
    const producers = [...new Set(list.map((o) => o.producer))];
    return {
      status: producers.length >= 2 ? 'corroborated' : 'single_observer',
      candidateRef,
      producers,
      observationIds: list.map((o) => o.id),
    };
  }

  clearOperation(operationId) {
    this.activeSnapshots.delete(operationId);
    for (const [key, item] of this.entries.entries()) {
      if (item.operationId === operationId) this.entries.delete(key);
    }
  }

  status() {
    this.prune();
    return {
      activeOperations: this.activeSnapshots.size,
      storedObservations: this.entries.size,
    };
  }
}
