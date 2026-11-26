import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { createApplication } from '../src/server.js';
import { appConfig } from '../src/config.js';
import { createBackup } from '../src/backup.js';
import { parameterizeSteps } from '../src/browser/replay.js';

async function withServer(t, extraConfig = {}, deps = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-qa-fixes-'));
  const app = createApplication(
    appConfig({ port: 0, dataDir: dir, disableBackgroundWorker: true, disableAutoRestore: true, ...extraConfig }),
    deps,
  );
  await app.listen();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const init = await fetch(`${base}/`);
  const cookie = init.headers.get('set-cookie').split(';')[0];
  const fetchAuth = (route, opts = {}) =>
    fetch(`${base}${route}`, {
      ...opts,
      headers: {
        'content-type': 'application/json',
        ...(opts.headers || {}),
        cookie,
      },
    });

  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  return { dir, app, fetchAuth };
}

test('SQLite Store sets PRAGMA busy_timeout = 5000 after enabling WAL', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-busy-timeout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  try {
    const journal = store.db.prepare('PRAGMA journal_mode').get();
    const busy = store.db.prepare('PRAGMA busy_timeout').get();
    assert.equal(String(journal.journal_mode).toLowerCase(), 'wal');
    assert.equal(Number(busy.timeout), 5000);
  } finally {
    store.close();
  }
});

test('POST /api/backups/restore rejects traversal, outside paths and symlinks/junctions', async (t) => {
  const { dir, app, fetchAuth } = await withServer(t);
  app.store.addProduct({ title: 'iPhone 13 128GB', price: 2200, description: 'Bom estado' });
  const backup = createBackup({ store: app.store, dataDir: dir });

  const outsidePath = path.join(dir, 'outside-backup.json');
  fs.copyFileSync(backup.filePath, outsidePath);

  const traversalRes = await fetchAuth('/api/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ filePath: '../outside-backup.json' }),
  });
  assert.equal(traversalRes.status, 400);

  const absoluteOutsideRes = await fetchAuth('/api/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ filePath: outsidePath }),
  });
  assert.equal(absoluteOutsideRes.status, 400);

  const outsideSubdir = path.join(dir, 'outside-dir');
  fs.mkdirSync(outsideSubdir, { recursive: true });
  fs.copyFileSync(backup.filePath, path.join(outsideSubdir, 'linked.json'));
  const junctionDir = path.join(dir, 'backups', 'escape-link');
  fs.symlinkSync(outsideSubdir, junctionDir, process.platform === 'win32' ? 'junction' : 'dir');

  const symlinkRes = await fetchAuth('/api/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ filePath: path.join(junctionDir, 'linked.json') }),
  });
  assert.equal(symlinkRes.status, 400);

  const validRes = await fetchAuth('/api/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ filePath: backup.filePath, sha256: backup.sha256 }),
  });
  assert.equal(validRes.status, 200);
  const validJson = await validRes.json();
  assert.equal(validJson.restored, true);
});

test('POST /api/teach/skills/:id/test supports real IR v2 parameterized steps and rejects invalid/sensitive ones', async (t) => {
  const { app, fetchAuth } = await withServer(t);
  const steps = parameterizeSteps([
    {
      kind: 'fill',
      selector: { label: 'Título do anúncio', css: '#title' },
      value: 'iPhone 13',
      url: 'https://www.olx.com.br/anunciar',
      at: 100,
    },
    {
      kind: 'click',
      selector: { role: 'button', name: 'Continuar', css: '#next' },
      url: 'https://www.olx.com.br/anunciar',
      at: 200,
    },
  ]);

  const run = app.store.createTeachRun('olx', 'publish');
  const skill = app.store.finishTeachRun(run.id, steps);

  const validRes = await fetchAuth(`/api/teach/skills/${skill.id}/test`, {
    method: 'POST',
    body: '{}',
  });
  assert.equal(validRes.status, 200);
  const validBody = await validRes.json();
  assert.equal(validBody.ok, true);
  assert.deepEqual(validBody.errors, []);
  assert.ok(Array.isArray(validBody.warnings));
  assert.equal(validBody.mode, 'offline_ir_validation');
  assert.equal(validBody.realBrowserTested, false);

  const badRun = app.store.createTeachRun('facebook', 'publish');
  const badSkill = app.store.finishTeachRun(badRun.id, [
    { kind: 'hack_eval', selector: { css: '#x' } },
    { kind: 'fill', selector: { label: 'Senha da conta' }, value: '123456' },
  ]);
  const badRes = await fetchAuth(`/api/teach/skills/${badSkill.id}/test`, {
    method: 'POST',
    body: '{}',
  });
  assert.equal(badRes.status, 200);
  const badBody = await badRes.json();
  assert.equal(badBody.ok, false);
  assert.ok(badBody.errors.length >= 2);
});

test('POST /api/products rejects empty, >160 char titles and non-positive prices with 400 PT-BR', async (t) => {
  const { fetchAuth } = await withServer(t);

  const emptyTitle = await fetchAuth('/api/products', {
    method: 'POST',
    body: JSON.stringify({ title: '   ', price: 1000 }),
  });
  assert.equal(emptyTitle.status, 400);
  assert.match((await emptyTitle.json()).error, /t[ií]tulo/i);

  const longTitle = await fetchAuth('/api/products', {
    method: 'POST',
    body: JSON.stringify({ title: 'A'.repeat(500), price: 1000 }),
  });
  assert.equal(longTitle.status, 400);
  assert.match((await longTitle.json()).error, /160/);

  const zeroPrice = await fetchAuth('/api/products', {
    method: 'POST',
    body: JSON.stringify({ title: 'Samsung Galaxy S23', price: 0 }),
  });
  assert.equal(zeroPrice.status, 400);
  assert.match((await zeroPrice.json()).error, /pre[cç]o/i);

  const negPriceCents = await fetchAuth('/api/products', {
    method: 'POST',
    body: JSON.stringify({ title: 'Samsung Galaxy S23', priceCents: -100 }),
  });
  assert.equal(negPriceCents.status, 400);

  const okRes = await fetchAuth('/api/products', {
    method: 'POST',
    body: JSON.stringify({ title: 'Samsung Galaxy S23 256GB', price: 2400 }),
  });
  assert.equal(okRes.status, 201);
});

test('GET /api/setup/rules recovers gracefully from malformed commercial_rules_json', async (t) => {
  const { app, fetchAuth } = await withServer(t);
  app.store.setSetting('commercial_rules_json', '{malformed-json');
  const res = await fetchAuth('/api/setup/rules');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.custom, {});
});

test('POST /api/jobs/run flushes pending seller notifications in outbox', async (t) => {
  const sent = [];
  const { app, fetchAuth } = await withServer(t);
  app.whatsapp.status = 'connected';
  app.whatsapp.dedicatedMode = false;
  app.whatsapp.connectedPhone = '5511999999999';
  app.whatsapp.sendMessage = async (to, text) => {
    sent.push({ to, text });
    return { messageId: 'wa-msg-1' };
  };
  app.store.enqueueOutbox({
    topic: 'seller-notification',
    target: 'authorized-seller',
    payload: { text: 'Notificação pendente de teste', route: { channel: 'whatsapp', recipient: '5511999999999' } },
    idempotencyKey: 'qa-flush-test-1',
  });

  const res = await fetchAuth('/api/jobs/run', { method: 'POST', body: '{}' });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(app.store.getOutboxByIdempotencyKey('qa-flush-test-1').status, 'sent');
});

test('Global error handler redacts secrets from error messages before returning JSON', async (t) => {
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-redact-'));
  const realStore = new Store(dir2);
  realStore.addProduct = () => {
    throw new Error('Falha com token Bearer secret-bearer-token-123456 e chave sk-proj-abcdef1234567890');
  };
  const app2 = createApplication(
    appConfig({ port: 0, dataDir: dir2, disableBackgroundWorker: true, disableAutoRestore: true }),
    { store: realStore },
  );
  await app2.listen();
  t.after(async () => {
    await app2.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  });
  const base2 = `http://127.0.0.1:${app2.server.address().port}`;
  const cookie2 = (await fetch(`${base2}/`)).headers.get('set-cookie').split(';')[0];

  const errRes = await fetch(`${base2}/api/products`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: cookie2 },
    body: JSON.stringify({ title: 'Produto válido', price: 1500 }),
  });
  assert.equal(errRes.status, 400);
  const body = await errRes.json();
  assert.doesNotMatch(body.error, /secret-bearer-token-123456|sk-proj-abcdef1234567890/);
  assert.match(body.error, /\[REDACTED/);
});
