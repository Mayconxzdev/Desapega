import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPlatform } from '../src/platforms/registry.js';
import { createAdapter } from '../src/platforms/adapters.js';
import { BrowserCapabilityManager } from '../src/automation/browser-manager.js';
import { HybridAutomationEngine } from '../src/automation/router.js';
import * as security from '../src/security.js';

function makeTempDir(prefix = 'desapega-gate-a-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('login recusado na OLX é bloqueio externo e não persiste sessão', async t => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const olx = createAdapter('olx', { config: { dataDir: dir }, security });
  const page = {
    url: () => 'https://conta.olx.com.br/acesso',
    title: async () => 'Minha conta | OLX',
    locator: () => ({ count: async () => 0, innerText: async () => '' }),
    getByText: pattern => ({
      count: async () => Number(pattern.test('Houve um problema ao acessar sua conta.')),
    }),
  };
  const statePath = path.join(dir, 'olx.state.enc');
  const result = await olx.connectAccount({
    page,
    context: { storageState: async () => assert.fail('Login recusado não pode salvar sessão') },
    storageStatePath: statePath,
  });
  assert.equal(result.connected, false);
  assert.equal(result.blocked, true);
  assert.equal(result.reasonCode, 'platform_access_denied');
  assert.equal(fs.existsSync(statePath), false);
});

test('Gate A.2: OLX URLs corrigidas e authIndicator rejeita /conta público e prompts de login', async () => {
  const olxMeta = getPlatform('olx');
  assert.equal(olxMeta.sellingUrl, 'https://www.olx.com.br/perfil/meus-anuncios');
  assert.equal(olxMeta.inboxUrl, 'https://chat.olx.com.br/');

  const olx = createAdapter('olx');
  assert.equal(olx.selectors.authIndicator.includes('/conta'), false);

  // Página pública com /login ou input[type="password"] NÃO é considerada autenticada
  const loginPromptPage = {
    url: () => 'https://www.olx.com.br/perfil/meus-anuncios',
    goto: async () => {},
    title: async () => 'Entrar na OLX',
    locator: (sel) => ({
      count: async () => (sel.includes('captcha') ? 0 : 1),
      innerText: async () => 'Entre na sua conta',
    }),
  };
  const check = await olx.checkSession({ page: loginPromptPage });
  assert.equal(check.authenticated, false);
  assert.equal(check.status, 'session_expired');
});

test('Gate A.3–A.4: Lockfile durável com fencing token, bloqueio de User Data pessoal e context.on("close")', async () => {
  const dir = makeTempDir();
  const closeHandlers = [];
  const fakeContext = {
    pages: () => [{ url: () => 'about:blank', bringToFront: async () => {} }],
    on: (ev, cb) => {
      if (ev === 'close') closeHandlers.push(cb);
    },
    close: async () => {},
  };

  const manager = new BrowserCapabilityManager({
    dataDir: dir,
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async () => fakeContext,
      },
    }),
  });

  // Nunca anexar ao perfil pessoal padrão do Chrome 136+
  assert.throws(
    () => manager.assertIsolatedProfileDir('C:\\Users\\Test\\AppData\\Local\\Google\\Chrome\\User Data'),
    /Proibido anexar ao perfil pessoal/
  );

  const launched = await manager.launchPersistentContext('olx');
  assert.ok(launched.fencingToken >= 1);
  const lockPath = path.join(launched.profileDir, '.desapega.lock');
  assert.equal(fs.existsSync(lockPath), true);

  // Fechamento manual da janela via evento 'close' libera lockfile e activeBrowsers
  for (const cb of closeHandlers) cb();
  assert.equal(fs.existsSync(lockPath), false);
  assert.equal(manager.activeBrowsers.has('olx'), false);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Gate A.4–A.5: fechamento manual não retorna connected:true, finishLoginSignal e storageState injetado em checkSession', async () => {
  const dir = makeTempDir();
  const closeHandlers = [];
  let addedCookies = [];

  const engine = new HybridAutomationEngine({
    config: { dataDir: dir },
    dnsLookup: async () => ({ address: '1.2.3.4' }),
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async () => ({
          pages: () => [
            {
              url: () => 'https://www.olx.com.br/',
              goto: async () => {},
              title: async () => 'OLX',
              bringToFront: async () => {},
              locator: (sel) => ({
                count: async () => (sel.includes('password') ? 1 : 0),
                innerText: async () => '',
              }),
            },
          ],
          addCookies: async (cookies) => {
            addedCookies = cookies;
          },
          on: (ev, cb) => {
            if (ev === 'close') closeHandlers.push(cb);
          },
          close: async () => {},
        }),
      },
    }),
  });

  const olx = createAdapter('olx', { config: { dataDir: dir }, engine, security });

  // 1. Fechamento manual da janela durante connectAccount
  setTimeout(() => {
    for (const cb of closeHandlers) cb();
  }, 50);
  const closedRes = await olx.connectAccount({ timeoutMs: 5000 });
  assert.equal(closedRes.connected, false);
  assert.equal(closedRes.status, 'window_closed_by_user');

  // 2. finishLoginSignal ("Terminei o login") dispara verificação na área restrita
  const authPage = {
    url: () => 'https://www.olx.com.br/perfil/meus-anuncios',
    goto: async () => {},
    title: async () => 'Meus Anúncios',
    locator: (sel) => ({
      count: async () => (sel.includes('captcha') || sel.includes('password') ? 0 : 1),
      innerText: async () => 'Meus anúncios',
    }),
  };
  const statePath = path.join(dir, 'olx.state.enc');
  const finishPromise = new Promise((resolve) => setTimeout(resolve, 30));
  const connRes = await olx.connectAccount({
    page: authPage,
    context: {
      storageState: async () => ({ cookies: [{ name: 'olx_tk', value: 'abc' }], origins: [] }),
    },
    storageStatePath: statePath,
    finishLoginSignal: finishPromise,
  });
  assert.equal(connRes.connected, true);

  // 3. checkSession() sem page injeta cookies descriptografados em withSession()
  await olx.checkSession({ storageStatePath: statePath });
  assert.equal(addedCookies.length, 1);
  assert.equal(addedCookies[0].name, 'olx_tk');

  fs.rmSync(dir, { recursive: true, force: true });
});
