import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Store } from '../src/store.js';
import { createWorker } from '../src/worker.js';
import { createCapability, isCapabilityExecutable } from '../src/contracts.js';

function withStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-gate-a-'));
  const store = new Store(dir);
  try {
    return fn(store, dir);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Gate A.1: Store preserva tipo string em telefone e boolean false em flags', () =>
  withStore((store) => {
    assert.equal(store.getSchemaVersion(), 6);

    store.setSetting('whatsapp.authorizedSellerPhone', '5511999999999');
    store.setSetting('whatsapp.dedicatedMode', false);
    store.setSetting('worker.maxRetries', 4);
    store.setSetting('sales.rules', { tradeIns: false });

    const phone = store.getSetting('whatsapp.authorizedSellerPhone');
    const dedicated = store.getSetting('whatsapp.dedicatedMode');
    const retries = store.getSetting('worker.maxRetries');
    const rules = store.getSetting('sales.rules');

    assert.equal(typeof phone, 'string');
    assert.equal(phone, '5511999999999');
    assert.equal(phone.trim(), '5511999999999');

    assert.equal(typeof dedicated, 'boolean');
    assert.equal(dedicated, false);

    assert.equal(typeof retries, 'number');
    assert.equal(retries, 4);
    assert.deepEqual(rules, { tradeIns: false });

    // Simula linha legada sem value_type (migração conservadora)
    store.db
      .prepare('INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, NULL)')
      .run('legacy.phone', '5521988887777');
    store.db
      .prepare('INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, NULL)')
      .run('legacy.flag', 'false');

    assert.equal(typeof store.getSetting('legacy.phone'), 'string');
    assert.equal(store.getSetting('legacy.phone'), '5521988887777');
    assert.equal(store.getSetting('legacy.flag'), false);
  }));

test('Gate C.1/C.4: persistência de operations, capabilities, outbox, circuit breaker e reconciliação', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-gate-c-'));
  const store = new Store(dir);
  try {
    const cap = store.upsertCapability(
      createCapability({
        platform: 'olx',
        action: 'publish',
        available: true,
        technicallyVerified: false,
        permitted: false,
        blockedReason: 'Aguardando homologação',
      }),
    );
    assert.equal(isCapabilityExecutable(cap), false);

    const prod = store.addProduct({ title: 'Câmera Canon T7', price: 1800, description: 'Com lente 18-55mm' });
    const op = store.upsertOperation({
      businessKey: `publish:${prod.id}:olx`,
      intent: 'publish_listing',
      platform: 'olx',
      productId: prod.id,
      status: 'pending',
    });
    assert.equal(op.version, 1);
    const op2 = store.updateOperationStatus(op.id, 'awaiting_verification', { incrementAttempt: true });
    assert.equal(op2.status, 'awaiting_verification');
    assert.equal(op2.attempt, 1);
    assert.equal(op2.version, 2);

    // Outbox idempotente
    const ob1 = store.enqueueOutbox({
      topic: 'whatsapp.notify',
      target: '5511999999999',
      payload: { text: 'Olá', token: 'segredo-123' },
      idempotencyKey: 'notify:1',
    });
    assert.equal(ob1.payload.token, '[REDACTED]');
    const claimed = store.claimPendingOutbox(5);
    assert.equal(claimed.length, 1);
    assert.equal(store.markOutboxSent(ob1.id).status, 'sent');

    // WorkerQueue: falha de rede em publish-listing vai para awaiting_verification e reconcilia antes de republicar
    let publishCalls = 0;
    // Synthetic authorized adapter; no external platform action.
    store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish']}});
    const worker = createWorker({
      store,
      config: { livePublishingEnabled: true },
      operationAuthorizationPolicy: (platform,operation) => ({allowed:platform==='olx'&&['publish','uploadPhotos','readInbox','verifyOperation','listListings','prepareForm'].includes(operation),mode:'synthetic-fixture'}),
      circuitBreakerThreshold: 2,
      handlers: {
        publishListing: async () => {
          publishCalls += 1;
          throw new Error('fetch failed: network timeout');
        },
        verifyOperation: async () => ({
          verified: true,
          externalUrl: 'https://www.olx.com.br/item/canon-t7',
        }),
      },
    });

    const pubJob = store.addJob({
      productId: prod.id,
      platform: 'olx',
      kind: 'publish-listing',
      payload: { approved: true, validatedAdapter: true, complianceApproved: true },
    });

    const r1 = await worker.processNext();
    assert.equal(publishCalls, 1);
    assert.equal(r1.cause, 'network');
    assert.equal(r1.job.status, 'awaiting_verification');

    // Reconciliação confirma que o anúncio já foi publicado na plataforma -> NÃO republica!
    const reconciled = await worker.reconcileAwaitingVerification();
    assert.equal(reconciled.length, 1);
    assert.equal(reconciled[0].outcome, 'verified_done');
    assert.equal(store.getJob(pubJob.id).status, 'published');
    assert.equal(publishCalls, 1);

    // Circuit breaker abre após 2 falhas consecutivas de rede em sync-inbox
    let retryClock=Date.now();
    const workerFail = createWorker({
      store,
      clock:()=>retryClock,
      random:()=>0.5,
      circuitBreakerThreshold: 2,
      handlers: {
        syncInbox: async () => {
          throw new Error('ECONNRESET network');
        },
      },
    });
    store.addJob({ platform: 'olx', kind: 'sync-inbox' });
    await workerFail.processNext();
    assert.equal(workerFail.isCircuitOpen('olx', 'sync-inbox'), false);
    assert.equal(await workerFail.processNext(),null);
    retryClock+=1000;
    await workerFail.processNext();
    assert.equal(workerFail.isCircuitOpen('olx', 'sync-inbox'), true);

    const blockedByCircuit = await workerFail.processNext();
    assert.equal(blockedByCircuit.circuitOpen, true);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
