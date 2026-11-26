import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createOperationTracker } from '../src/core/operation-state-machine.js';
import { WorkerQueue, JOB_PRIORITIES } from '../src/worker.js';
import { Store } from '../src/store.js';

test('XState operationLifecycleMachine proíbe RETRY cego após commit_started e exige reconciliação', () => {
  const tracker = createOperationTracker({ jobId: 'j1', platform: 'facebook', kind: 'publish-listing' });
  assert.equal(tracker.state(), 'received');
  assert.equal(tracker.send('VALIDATE').to, 'validated');
  assert.equal(tracker.send('ENQUEUE').to, 'queued');
  assert.equal(tracker.send('LEASE').to, 'leased');
  assert.equal(tracker.send('OBSERVE').to, 'observing');
  assert.equal(tracker.send('PLAN').to, 'planned');
  assert.equal(tracker.send('PRECONDITIONS_OK').to, 'preconditions_verified');
  assert.equal(tracker.send('EXECUTE').to, 'executing');
  assert.equal(tracker.send('START_COMMIT').to, 'commit_started');

  // Invariante crítico: pós-commit não pode dar RETRY direto
  assert.equal(tracker.can('RETRY'), false);
  const blocked = tracker.send('RETRY');
  assert.equal(blocked.transitioned, false);
  assert.equal(tracker.state(), 'commit_started');

  // Transita para awaiting_verification e só conclui por reconciliação
  assert.equal(tracker.send('AWAIT_VERIFICATION').to, 'awaiting_verification');
  assert.equal(tracker.can('RETRY'), false);
  assert.equal(tracker.send('RECONCILE_VERIFIED').to, 'verified');
  assert.ok(tracker.history().length >= 10);
  tracker.stop();
});

test('WorkerQueue integra p-queue com prioridade real e concurrency=1 por plataforma (paralelo entre plataformas)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-pqueue-'));
  const store = new Store(tmpDir);
  const worker = new WorkerQueue({ store });

  try {
    assert.ok(JOB_PRIORITIES['update-listing'] > JOB_PRIORITIES['reply-buyer']);
    assert.ok(JOB_PRIORITIES['reply-buyer'] > JOB_PRIORITIES['publish-listing']);
    assert.ok(JOB_PRIORITIES['publish-listing'] > JOB_PRIORITIES['sync-inbox']);

    const order = [];
    let releaseFirst;
    const gate = new Promise((r) => { releaseFirst = r; });

    const p1 = worker.enqueueOnPlatform('facebook', 'sync-inbox', async () => {
      order.push('first-running');
      await gate;
      order.push('first-done');
    });
    const pLow = worker.enqueueOnPlatform('facebook', 'sync-inbox', async () => {
      order.push('sync-inbox');
    });
    const pMid = worker.enqueueOnPlatform('facebook', 'publish-listing', async () => {
      order.push('publish-listing');
    });
    const pHigh = worker.enqueueOnPlatform('facebook', 'update-listing', async () => {
      order.push('update-listing');
    });

    // OLX roda em paralelo sem ficar presa pela fila do Facebook
    const pOlx = worker.enqueueOnPlatform('olx', 'reply-buyer', async () => {
      order.push('olx-parallel');
    });

    await pOlx;
    assert.ok(order.includes('olx-parallel'));
    releaseFirst();
    await Promise.all([p1, pLow, pMid, pHigh]);

    // Após o primeiro job, os enfileirados no Facebook executam por prioridade decrescente
    const afterFirst = order.slice(order.indexOf('first-done') + 1);
    assert.deepEqual(afterFirst, ['update-listing', 'publish-listing', 'sync-inbox']);

    const status = worker.getStatus();
    assert.equal(status.stateMachine, 'xstate-v5');
    assert.equal(status.queueEngine, 'p-queue');
    assert.ok('facebook' in status.queues);
    assert.ok('olx' in status.queues);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
