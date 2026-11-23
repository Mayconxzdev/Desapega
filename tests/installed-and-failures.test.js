import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createConfig } from '../src/config.js';
import { encrypt, decrypt, isDpapiAvailable } from '../src/security.js';
import { Store } from '../src/store.js';
import { runDiagnostics, checkNetworkAndDns } from '../src/diagnostics.js';
import { Provisioner, PROVISION_STATES } from '../src/provisioner.js';

async function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-inst-fail-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('security: aliases encrypt/decrypt funcionam e sidecar node.exe executa DPAPI', async () => {
  await withTempDir(async (dir) => {
    const plain = 'sessao-olx-super-secreta';
    const cipher = encrypt(plain, { dataDir: dir });
    assert.notEqual(cipher, plain);
    assert.equal(decrypt(cipher, { dataDir: dir }), plain);

    if (process.platform === 'win32') {
      assert.equal(isDpapiAvailable(), true);
      assert.ok(cipher.startsWith('dpapi:v1:'));
    }

    const sidecarNode = path.resolve('src-tauri', 'sidecar', 'node.exe');
    if (fs.existsSync(sidecarNode)) {
      const out = execFileSync(
        sidecarNode,
        [
          '-e',
          "import('./src/security.js').then(s => { const c = s.encrypt('ok-sidecar'); console.log(JSON.stringify({ dpapi: s.isDpapiAvailable(), dec: s.decrypt(c) })); })",
        ],
        { encoding: 'utf8', timeout: 5000 },
      );
      const parsed = JSON.parse(out.trim());
      assert.equal(parsed.dpapi, true);
      assert.equal(parsed.dec, 'ok-sidecar');
    }
  });
});

test('diagnostics: reporta CPU física/lógica, disco GB, WebView2, Chrome/Edge, DPAPI e DNS/Proxy', async () => {
  await withTempDir(async (dir) => {
    const cfg = createConfig({ dataDir: dir });
    const store = new Store(dir);
    try {
      const report = await runDiagnostics({ config: cfg, store, skipNetwork: true, skipBrowserLaunch: true });
      assert.ok(report.system.cpu.physicalCores >= 1);
      assert.ok(report.system.cpu.logicalCores >= report.system.cpu.physicalCores);
      assert.equal(typeof report.system.disk.freeGb, 'number');
      assert.ok(report.system.disk.freeGb >= 0);
      assert.equal(report.selfTest.dpapiRoundtripOk, true);
      assert.ok(report.browsers.details);
      assert.ok('webview2' in report);
      assert.ok(Array.isArray(report.checks));
      assert.ok(report.checks.some((c) => c.id === 'dpapi_security'));
      assert.ok(report.checks.some((c) => c.id === 'network_dns'));

      const netInfo = await checkNetworkAndDns({ timeoutMs: 800 });
      assert.ok(['online', 'local_dns_block', 'offline'].includes(netInfo.classification));
      assert.equal(typeof netInfo.proxy.enabled, 'boolean');
      assert.ok('www.olx.com.br' in netInfo.dns);
      assert.ok('www.facebook.com' in netInfo.dns);
      assert.ok('web.whatsapp.com' in netInfo.dns);
    } finally {
      store.close();
    }
  });
});

test('provisioner: persiste estados, diferencia ignorado de pronto e limita retentativas em falha', async () => {
  await withTempDir(async (dir) => {
    const store = new Store(dir);
    try {
      let attempts = 0;
      const failingProv = new Provisioner({
        store,
        installerRunner: async () => {
          attempts += 1;
          throw new Error('Falha simulada de download');
        },
      });

      const initial = failingProv.getStatus();
      assert.equal(initial.components.browser.state, PROVISION_STATES.NAO_INICIADO);

      const failed = await failingProv.provisionBrowser({
        maxRetries: 2,
        verifyIntegrity: () => ({ available: false, execPath: null, version: null }),
      });
      assert.equal(attempts, 2);
      assert.equal(failed.state, PROVISION_STATES.FALHA);
      assert.equal(failed.integrityOk, false);
      assert.ok(failed.humanAction);

      // Ignorar nunca vira pronto
      const skipped = failingProv.skipComponent('browser', 'Sem internet no momento');
      assert.equal(skipped.state, PROVISION_STATES.IGNORADO);
      assert.notEqual(failingProv.getStatus().overallState, PROVISION_STATES.PRONTO);

      // Provisionamento bem-sucedido com checagem de integridade
      let installed = false;
      const okProv = new Provisioner({
        store,
        installerRunner: async () => {
          installed = true;
        },
      });
      const ready = await okProv.provisionBrowser({
        verifyIntegrity: () => ({ available: installed, execPath: '/fake/chrome.exe', version: '1.65.1' }),
      });
      assert.equal(ready.state, PROVISION_STATES.PRONTO);
      assert.equal(ready.integrityOk, true);
      assert.equal(ready.version, '1.65.1');

      await okProv.checkComponents();
      const persisted = new Provisioner({ store }).getStatus();
      assert.equal(persisted.components.storage.state, PROVISION_STATES.PRONTO);
      assert.equal(persisted.components.browser.state, PROVISION_STATES.PRONTO);
    } finally {
      store.close();
    }
  });
});
