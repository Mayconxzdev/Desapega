import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserCapabilityManager } from '../src/automation/browser-manager.js';
import { detectSecurityChallenge } from '../src/automation/router.js';
import { appConfig } from '../src/config.js';
import { createApplication } from '../src/server.js';

test('detectSecurityChallenge reconhece bloqueio Cloudflare imediatamente', async () => {
  const cfPage = {
    url: () => 'https://www.olx.com.br/',
    title: async () => 'Attention Required! | Cloudflare',
    locator: (sel) => ({
      count: async () => 0,
      innerText: async () =>
        sel === 'body'
          ? 'Sorry, you have been blocked\nYou are unable to access olx.com.br\nCloudflare Ray ID: 123456'
          : '',
    }),
  };

  const result = await detectSecurityChallenge(cfPage);
  assert.equal(result.detected, true);
  assert.match(result.reason, /Cloudflare|Verificação/i);
});

test('BrowserCapabilityManager respeita preferredBrowser explícito e mantém inventário oficial', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-browser-autoadapt-'));
  const triedChannels = [];
  const fakeContext = {
    on() {},
    async close() {},
  };

  const mgr = new BrowserCapabilityManager({
    dataDir: tmpDir,
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async (_dir, opts) => {
          triedChannels.push(opts.channel ?? 'chromium');
          return fakeContext;
        },
      },
    }),
  });

  const launched = await mgr.launchPersistentContext('olx', { preferredBrowser: 'chromium' });
  assert.equal(launched.channel, 'chromium');
  assert.deepEqual(triedChannels, ['chromium']);
  await launched.context.close();

  const inv = mgr.getBrowserInventory('olx');
  assert.equal(inv.platform, 'olx');
  assert.ok(Array.isArray(inv.browsers));
  const ids = inv.browsers.map((b) => b.id);
  assert.deepEqual(ids.slice(0, 3), ['chrome', 'msedge', 'chromium']);
  assert.equal(inv.browsers.find((b) => b.id === 'chromium')?.official, true);
  assert.equal(inv.browsers.find((b) => b.id === 'brave')?.official, false);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /api/sales/live-mode exige confirmação e sessão verificada, ativa e revoga de forma auditável', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-live-mode-'));
  const cfg = appConfig({ dataDir: tmpDir, port: 0, disableBackgroundWorker: true, disableAutoRestore: true });
  const app = createApplication(cfg);
  await app.listen();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const homeRes = await fetch(`${base}/`);
  const setCookie = homeRes.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  const headers = {
    'content-type': 'application/json',
    origin: base,
    cookie: cookiePair,
  };

  try {
    // 1. Sem confirmação explícita -> 400
    const r1 = await fetch(`${base}/api/sales/live-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(r1.status, 400);

    // 2. Confirma regras, mas sem conta conectada com sessão em disco -> 400
    await fetch(`${base}/api/setup/rules`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ publicMeetingOnly: true }),
    });
    const r2 = await fetch(`${base}/api/sales/live-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: true, confirmOwnerAuthorization: true }),
    });
    assert.equal(r2.status, 400);

    // 3. Conta conectada com sessão real em disco -> ativa modo real
    const sessDir = path.join(tmpDir, 'sessions');
    fs.mkdirSync(sessDir, { recursive: true });
    const stateFile = path.join(sessDir, 'facebook.state.enc');
    fs.writeFileSync(stateFile, 'encrypted-session-fixture');
    app.store.upsertAccount({
      platform: 'facebook',
      status: 'connected',
      accountLabel: 'Conta Teste',
      session: { storageStatePath: stateFile },
    });

    const r3 = await fetch(`${base}/api/sales/live-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: true, confirmOwnerAuthorization: true }),
    });
    assert.equal(r3.status, 200);
    const body3 = await r3.json();
    assert.equal(body3.livePublishingEnabled, true);
    assert.deepEqual(body3.authorizedPlatforms, ['facebook']);
    assert.equal(fs.existsSync(path.join(tmpDir, 'marketplace-authorizations.json')), true);

    // 4. Desativa -> volta para modo rascunho e remove arquivo local
    const r4 = await fetch(`${base}/api/sales/live-mode`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(r4.status, 200);
    const body4 = await r4.json();
    assert.equal(body4.livePublishingEnabled, false);
    assert.equal(fs.existsSync(path.join(tmpDir, 'marketplace-authorizations.json')), false);
  } finally {
    await app.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
