import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { WorkerQueue } from '../src/worker.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-outbox-events-'));
}

test('A04/A10/A12: emitDomainEvent grava auditoria e outbox transacionalmente com deduplicação e redação', () => {
  const dir = makeTempDir();
  try {
    const store = new Store(dir);
    const first = store.emitDomainEvent({
      type: 'PublishRequested',
      resourceId: 'prod-1',
      resourceVersion: 1,
      correlationId: 'corr-1',
      payload: { platform: 'olx', token: 'Bearer secret_jwt_token_value_12345' },
    }, { outboxTarget: 'worker', idempotencyKey: 'evt:pub:prod-1:olx:v1' });

    assert.equal(first.event.type, 'PublishRequested');
    assert.ok(first.outbox);
    assert.equal(first.outbox.status, 'pending');
    assert.doesNotMatch(JSON.stringify(first.outbox.payload), /secret_jwt_token_value_12345/);

    // Reenvio com mesma idempotencyKey não duplica entrada na outbox
    const dup = store.emitDomainEvent({
      type: 'PublishRequested',
      resourceId: 'prod-1',
      resourceVersion: 1,
      correlationId: 'corr-1',
      payload: { platform: 'olx' },
    }, { outboxTarget: 'worker', idempotencyKey: 'evt:pub:prod-1:olx:v1' });
    assert.equal(dup.outbox.id, first.outbox.id);
    assert.equal(store.listOutbox().length, 1);

    const audit = store.listAudit(10);
    assert.ok(audit.some((a) => a.action === 'event.PublishRequested'));

    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('A10/A12: WorkerQueue emite ListingVerified e EffectUncertain com taxonomia normativa sem duplicar efeito', async () => {
  const dir = makeTempDir();
  const store = new Store(dir);
  try {
    const product = store.addProduct({
      title: 'iPhone 13 128GB',
      description: 'Bateria 87%, bem conservado',
      price: 1900,
      photos: ['foto-1.jpg'],
      condition: 'Usado - Excelente',
      location: 'São Paulo',
    });

    store.addJob({
      productId: product.id,
      platform: 'lab',
      kind: 'publish-listing',
      idempotencyKey: 'pub-lab-ok',
      payload: { approved: true },
    });

    const workerOk = new WorkerQueue({
      store,
      config: { livePublishingEnabled: true },
      handlers: {
        publishListing: async () => ({
          status: 'published',
          listingUrl: 'http://127.0.0.1/lab#listing-123',
          evidence: { verified: true },
        }),
      },
    });
    const resOk = await workerOk.processNext();
    assert.equal(resOk.job.status, 'published');
    assert.ok(store.listAudit(20).some((a) => a.action === 'event.ListingVerified'));

    // Falha pós-início em operação externa vira awaiting_verification e emite EffectUncertain
    const product2 = store.addProduct({
      title: 'Galaxy S23 256GB',
      description: 'Sem detalhes',
      price: 2200,
      photos: ['foto-2.jpg'],
      condition: 'Usado - Bom',
      location: 'São Paulo',
    });
    store.addJob({
      productId: product2.id,
      platform: 'lab',
      kind: 'publish-listing',
      idempotencyKey: 'pub-lab-uncertain',
      payload: { approved: true },
    });
    const workerFail = new WorkerQueue({
      store,
      config: { livePublishingEnabled: true },
      handlers: {
        publishListing: async () => {
          throw new Error('Target closed unexpectedly after click');
        },
      },
    });
    const resFail = await workerFail.processNext();
    assert.equal(resFail.job.status, 'awaiting_verification');
    const uncertainEvent = store.listAudit(20).find((a) => a.action === 'event.EffectUncertain');
    assert.ok(uncertainEvent);
    assert.equal(uncertainEvent.details.payload.errorClass, 'browser_crash');
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
