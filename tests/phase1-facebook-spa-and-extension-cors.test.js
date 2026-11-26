import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

import { runFacebookMarketplacePublishFlow } from '../src/platforms/facebook-marketplace-flow.js';
import { MarketplaceAdapter } from '../src/platforms/adapters.js';
import { createApplication } from '../src/server.js';
import { appConfig } from '../src/config.js';
import * as security from '../src/security.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// PNG 1x1 válido mínimo
const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('runFacebookMarketplacePublishFlow: matches real Facebook PT-BR SPA structure (2 file inputs, nested labels, React comboboxes, Mais detalhes, Avancar -> Publicar)', { timeout: 45_000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
  const executable = process.env.DESAPEGA_CHROMIUM_PATH || playwright.chromium.executablePath();

  const root = makeTempDir('desapega-fb-spa-');
  const uploadsDir = path.join(root, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const photoUuid = '34ad7707-a095-4d66-8421-2497c1f927a8.png';
  const photoPath = path.join(uploadsDir, photoUuid);
  fs.writeFileSync(photoPath, Buffer.from(TINY_PNG_BASE64, 'base64'));

  const html = `<!doctype html>
  <html lang="pt-BR">
  <meta charset="utf-8">
  <title>Criar novo classificado | Facebook</title>
  <body>
    <input type="file" accept="image/*,image/heif,image/heic" id="img-up" />
    <input type="file" accept="video/*" id="vid-up" />
    <label>Título<input type="text" aria-required="true" id="fb-title" /></label>
    <label>Preço<input type="text" aria-required="true" id="fb-price" /></label>
    <label role="combobox" id="fb-cat">Categoria</label>
    <div id="cat-menu" role="listbox" style="display:none">
      <div role="option" data-val="Celulares">Celulares</div>
      <div role="option" data-val="Móveis">Móveis</div>
    </div>
    <label role="combobox" aria-required="true" aria-haspopup="listbox" id="fb-cond">Condição</label>
    <div id="cond-menu" role="listbox" style="display:none">
      <div role="option" data-val="Novo">Novo</div>
      <div role="option" data-val="Usado – Em estado de novo">Usado – Em estado de novo</div>
      <div role="option" data-val="Usado – Em boas condições">Usado – Em boas condições</div>
    </div>
    <div role="button" id="more-btn">Mais detalhes</div>
    <div id="details-panel" style="display:none">
      <label>Descrição<textarea id="fb-desc"></textarea></label>
    </div>
    <input type="checkbox" role="switch" aria-label="Turbinar classificado após a publicação" id="boost" />
    <div role="button" aria-label="Avançar" id="next-btn">Avançar</div>
    <div role="button" aria-label="Publicar" id="pub-btn" style="display:none">Publicar</div>
    <div id="published-msg" style="display:none">Publicado!</div>
    <script>
      document.getElementById('fb-cat').onclick = () => { document.getElementById('cat-menu').style.display = 'block'; };
      document.querySelectorAll('#cat-menu [role="option"]').forEach(o => o.onclick = () => {
        document.getElementById('fb-cat').dataset.selected = o.dataset.val;
        document.getElementById('cat-menu').style.display = 'none';
      });
      document.getElementById('fb-cond').onclick = () => { document.getElementById('cond-menu').style.display = 'block'; };
      document.querySelectorAll('#cond-menu [role="option"]').forEach(o => o.onclick = () => {
        document.getElementById('fb-cond').dataset.selected = o.dataset.val;
        document.getElementById('cond-menu').style.display = 'none';
      });
      document.getElementById('more-btn').onclick = () => { document.getElementById('details-panel').style.display = 'block'; };
      document.getElementById('next-btn').onclick = () => {
        document.getElementById('next-btn').style.display = 'none';
        document.getElementById('pub-btn').style.display = 'inline-block';
      };
      document.getElementById('pub-btn').onclick = () => {
        document.getElementById('published-msg').style.display = 'block';
        history.pushState({}, '', '/marketplace/item/998877665544');
      };
    </script>
  </body>
  </html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const browser = await playwright.chromium.launch({ executablePath: executable, headless: true });
  t.after(async () => {
    await browser.close().catch(() => {});
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });

  const context = await browser.newContext();
  await context.route('https://www.facebook.com/**', async (route) => {
    const res = await fetch(`${origin}/marketplace/create/item`);
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: await res.text() });
  });

  const page = await context.newPage();
  await page.goto('https://www.facebook.com/marketplace/create/item', { waitUntil: 'domcontentloaded' });

  let beforeCommitCalls = 0;
  const result = await runFacebookMarketplacePublishFlow(page, {
    params: {
      title: 'Samsung S25 - Preto',
      price: 3000,
      description: 'Samsung S25 cor preta, com bateria ótima.',
      condition: 'ótimo',
      photos: [photoPath],
    },
    authorizedPublish: true,
    beforeCommit: async () => {
      beforeCommitCalls += 1;
    },
    uploadsDir,
  });

  assert.equal(result.status, 'replayed');
  assert.equal(result.procedureSource, 'facebook-marketplace-spa-v1');
  assert.equal(beforeCommitCalls, 1);
  assert.match(page.url(), /\/marketplace\/item\/998877665544/);
  assert.equal(await page.locator('#fb-title').inputValue(), 'Samsung S25 - Preto');
  assert.equal(await page.locator('#fb-price').inputValue(), '3000');
  assert.equal(await page.locator('#fb-desc').inputValue(), 'Samsung S25 cor preta, com bateria ótima.');
  assert.equal(await page.locator('#boost').isChecked(), false);
  assert.equal(await page.locator('#img-up').evaluate((el) => el.files.length), 1);
  assert.equal(await page.locator('#vid-up').evaluate((el) => el.files.length), 0);
});

test('Server CORS & auth: allows WebExtension heartbeat/event with chrome-extension:// origin and blocks external web origins', async (t) => {
  const dir = makeTempDir('desapega-ext-cors-');
  const app = createApplication(appConfig({ port: 0, dataDir: dir }));
  await app.listen();
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  // Preflight OPTIONS permitido para chrome-extension://
  const optOk = await fetch(`${base}/api/extension/heartbeat`, {
    method: 'OPTIONS',
    headers: { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' },
  });
  assert.equal(optOk.status, 204);
  assert.equal(optOk.headers.get('access-control-allow-origin'), 'chrome-extension://abcdefghijklmnopabcdefghijklmnop');

  // Heartbeat sem cookie mas com origin de extensão + token válido
  const hbOk = await fetch(`${base}/api/extension/heartbeat`, {
    method: 'POST',
    headers: {
      origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
      'content-type': 'application/json',
      'x-desapega-extension-token': app.extensionBridge.bridgeToken,
    },
    body: JSON.stringify({ clientId: 'ext-brave-1', transport: 'loopback_http', payload: { marketplaceTabs: [] } }),
  });
  assert.equal(hbOk.status, 200);

  // Origem web externa maliciosa é rejeitada em /api/extension/heartbeat
  const badOrigin = await fetch(`${base}/api/extension/heartbeat`, {
    method: 'POST',
    headers: {
      origin: 'https://evil.example',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ clientId: 'attacker' }),
  });
  assert.equal(badOrigin.status, 403);
});

test('MarketplaceAdapter.collectListingEvidence: extracts Facebook React selling cards without inline anchor tags', { timeout: 30_000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
  const executable = process.env.DESAPEGA_CHROMIUM_PATH || playwright.chromium.executablePath();
  const dir = makeTempDir('desapega-fb-evidence-');

  const html = `<!doctype html><meta charset="utf-8"><title>Facebook</title>
    <div aria-label="Samsung S25 - Preto, R$3.000, Em estoque, Anunciado em 26/11, Anunciado no Marketplace">
      Samsung S25 - Preto R$3.000 Em estoque · Anunciado no Marketplace
      <div role="button" aria-label="Mais opções para Samsung S25 - Preto"></div>
    </div>`;

  const browser = await playwright.chromium.launch({ executablePath: executable, headless: true });
  t.after(async () => {
    await browser.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const context = await browser.newContext();
  await context.route('https://www.facebook.com/**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  });
  const page = await context.newPage();
  await page.goto('https://www.facebook.com/marketplace/you/selling', { waitUntil: 'domcontentloaded' });

  const adapter = new MarketplaceAdapter('facebook', {
    config: appConfig({ dataDir: dir }),
    security,
    dataDir: dir,
    operationAuthorizationPolicy: () => ({ allowed: true }),
  });
  const cards = await adapter.collectListingEvidence(page);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].title, 'Samsung S25 - Preto');
  assert.equal(cards[0].active, true);
  assert.equal(cards[0].status, 'Em estoque');
});
