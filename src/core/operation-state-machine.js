import { createMachine, createActor } from 'xstate';

/**
 * Máquina de estados formal (XState v5) para o ciclo de vida normativo de operações externas
 * (docs/CONTRATOS_E_ARQUITETURA.md §4).
 *
 * Invariante crítico: uma vez em `commit_started` ou `awaiting_verification`,
 * o evento `RETRY` NÃO é aceito — apenas reconciliação explícita (`RECONCILE_VERIFIED`,
 * `RECONCILE_ABSENT_RETRYABLE` ou `NEEDS_ASSISTANCE`), impedindo duplicação cega.
 */
export const operationLifecycleMachine = createMachine({
  id: 'desapegaOperation',
  initial: 'received',
  context: ({ input }) => ({
    jobId: input?.jobId ?? null,
    platform: input?.platform ?? null,
    kind: input?.kind ?? null,
    lastReason: null,
  }),
  states: {
    received: {
      on: {
        VALIDATE: 'validated',
        FAIL: 'failed',
        CANCEL: 'cancelled',
      },
    },
    validated: {
      on: {
        ENQUEUE: 'queued',
        LEASE: 'leased',
        FAIL: 'failed',
      },
    },
    queued: {
      on: {
        LEASE: 'leased',
        CANCEL: 'cancelled',
      },
    },
    leased: {
      on: {
        OBSERVE: 'observing',
        EXECUTE: 'executing',
        ASSISTED: 'assisted_required',
        BLOCK_AUTH: 'blocked_auth',
        RETRY: 'retry_wait',
        FAIL: 'failed',
      },
    },
    observing: {
      on: {
        PLAN: 'planned',
        PRECONDITIONS_OK: 'preconditions_verified',
        EXECUTE: 'executing',
        ASSISTED: 'assisted_required',
        BLOCK_AUTH: 'blocked_auth',
        RETRY: 'retry_wait',
        FAIL: 'failed',
      },
    },
    planned: {
      on: {
        PRECONDITIONS_OK: 'preconditions_verified',
        ASSISTED: 'assisted_required',
        RETRY: 'retry_wait',
        FAIL: 'failed',
      },
    },
    preconditions_verified: {
      on: {
        EXECUTE: 'executing',
        ASSISTED: 'assisted_required',
        BLOCK_AUTH: 'blocked_auth',
        RETRY: 'retry_wait',
        FAIL: 'failed',
      },
    },
    executing: {
      on: {
        START_COMMIT: 'commit_started',
        VERIFY_OK: 'verified',
        ASSISTED: 'assisted_required',
        BLOCK_AUTH: 'blocked_auth',
        RETRY: 'retry_wait',
        FAIL: 'failed',
      },
    },
    // Pós-commit: RETRY direto é formalmente proibido; exige reconciliação!
    commit_started: {
      on: {
        AWAIT_VERIFICATION: 'awaiting_verification',
        RECONCILE_VERIFIED: 'verified',
        RECONCILE_ABSENT_RETRYABLE: 'retry_wait',
        NEEDS_ASSISTANCE: 'assisted_required',
      },
    },
    awaiting_verification: {
      on: {
        RECONCILE_VERIFIED: 'verified',
        RECONCILE_ABSENT_RETRYABLE: 'retry_wait',
        NEEDS_ASSISTANCE: 'assisted_required',
        BLOCK_AUTH: 'blocked_auth',
      },
    },
    retry_wait: {
      on: {
        LEASE: 'leased',
        CANCEL: 'cancelled',
        FAIL: 'failed',
      },
    },
    assisted_required: {
      on: {
        LEASE: 'leased',
        CANCEL: 'cancelled',
      },
    },
    blocked_auth: {
      on: {
        LEASE: 'leased',
        CANCEL: 'cancelled',
      },
    },
    verified: { type: 'final' },
    failed: { type: 'final' },
    cancelled: { type: 'final' },
  },
});

export function createOperationTracker(input = {}) {
  const actor = createActor(operationLifecycleMachine, { input });
  const history = [];
  actor.start();
  history.push({ state: String(actor.getSnapshot().value), event: 'INIT', at: new Date().toISOString() });

  return {
    state() {
      return String(actor.getSnapshot().value);
    },
    can(eventType) {
      return actor.getSnapshot().can({ type: eventType });
    },
    send(eventType) {
      const before = String(actor.getSnapshot().value);
      const allowed = actor.getSnapshot().can({ type: eventType });
      if (!allowed) return { transitioned: false, from: before, to: before, event: eventType };
      actor.send({ type: eventType });
      const after = String(actor.getSnapshot().value);
      history.push({ state: after, event: eventType, at: new Date().toISOString() });
      return { transitioned: after !== before, from: before, to: after, event: eventType };
    },
    history() {
      return [...history];
    },
    stop() {
      actor.stop();
    },
  };
}
