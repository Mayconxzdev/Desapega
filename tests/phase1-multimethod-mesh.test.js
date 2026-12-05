import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

import { createApplication } from '../src/server.js';
import { appConfig } from '../src/config.js';
import { EXTENSION_DIR } from '../src/integrations/extension-bridge.js';
import { renderNaturalBuyerReply, safeBuyerReply, validateOutboundText } from '../src/sales/buyer-reply.js';
import { buildAssistedHandoff } from '../src/automation/desktop-assist.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Mobile Companion + Email Intake: seller command, buyer notification, email evidence and deduplication via HTTP API', async (t) => {
  const dir = makeTempDir('desapega-multimethod-');
  const app = createApplication(appConfig({ port: 0, dataDir: dir }));
  await app.listen();
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const init = await fetch(`${base}/`);
  const cookie = init.headers.get('set-cookie').split(';')[0];
  const headers = { 'content-type': 'application/json', cookie };

  // 1) Mobile Companion: vendedor envia comando natural pelo celular
  const cmdRes = await fetch(`${base}/api/mobile/command`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      senderKey: 'android-shortcut',
      messageId: 'mob-cmd-001',
      text: 'Vende esse iPhone 14 Pro 256GB, bateria 91%, sem riscos. Quero 3800 nele, mínimo 3500.',
      media: [{ id: 'foto-1', url: '/uploads/iphone14.jpg' }],
    }),
  });
  assert.equal(cmdRes.status, 200);
  const cmdData = await cmdRes.json();
  assert.equal(cmdData.ok, true);
  assert.equal(cmdData.action, 'product_queued');
  assert.equal(cmdData.product.priceCents, 380000);
  assert.equal(cmdData.product.minPriceCents, 350000);

  const products = app.store.listProducts();
  assert.equal(products.length, 1);
  const draftOlx = app.store.saveListingDraft(products[0].id, 'olx', { title: products[0].title, priceCents: products[0].priceCents });
  app.store.updateListingStatus(draftOlx.id, 'published', 'https://www.olx.com.br/d/iphone-14-pro-123');

  // 2) Mobile Companion: notificação de comprador no Android ativa negociação + EventHub
  const notifRes = await fetch(`${base}/api/mobile/notification`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      appPackage: 'com.schibsted.bomnegocio.androidApp',
      title: 'Lucas Silva',
      text: 'Oi, ainda está disponível? Faz 3600 no Pix?',
      notificationId: 'notif-olx-1',
      conversationExternalId: 'conv-olx-lucas',
      enqueueReply: true,
    }),
  });
  assert.equal(notifRes.status, 200);
  const notifData = await notifRes.json();
  assert.equal(notifData.ok, true);
  assert.equal(notifData.platform, 'olx');
  assert.equal(notifData.negotiationOutcome, null);
  assert.equal(notifData.hintOnly, true);
  assert.equal(notifData.scheduledSyncJob, null); // no authorized browser session
  assert.equal(app.store.listJobs({kind:'reply-buyer'}).length,0);

  // Deduplicação de notificação repetida
  const notifDup = await fetch(`${base}/api/mobile/notification`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      appPackage: 'com.schibsted.bomnegocio.androidApp',
      title: 'Lucas Silva',
      text: 'Oi, ainda está disponível? Faz 3600 no Pix?',
      notificationId: 'notif-olx-1',
    }),
  });
  assert.equal((await notifDup.json()).deduplicated, true);

  // 3) Email Intake: confirmação de publicação + mensagem de comprador com dedup
  const emailPubRes = await fetch(`${base}/api/email/ingest`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      from: 'no-reply@olx.com.br',
      subject: 'Seu anúncio "iPhone 14 Pro 256GB" está ativo',
      text: 'Parabéns! Veja seu anúncio em https://www.olx.com.br/d/iphone-14-pro-123 agora.',
      messageId: 'msg-email-pub-1',
    }),
  });
  assert.equal(emailPubRes.status, 200);
  const emailPub = await emailPubRes.json();
  assert.equal(emailPub.parsed.kind, 'listing_published');
  assert.equal(emailPub.parsed.listingUrl, 'https://www.olx.com.br/d/iphone-14-pro-123');

  const emailBuyerRes = await fetch(`${base}/api/email/ingest`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      from: 'notification@facebookmail.com',
      subject: 'Nova mensagem no Marketplace sobre "iPhone 14 Pro 256GB"',
      text: 'Maria enviou uma mensagem: Ainda disponível?',
      messageId: 'msg-email-buyer-1',
    }),
  });
  assert.equal(emailBuyerRes.status, 200);
  const emailBuyer = await emailBuyerRes.json();
  assert.equal(emailBuyer.parsed.platform, 'facebook');
  assert.equal(emailBuyer.parsed.kind, 'buyer_message');

  // 4) Endpoints consolidados e geração de manifestos Native Messaging
  const [methodsRes, regRes] = await Promise.all([
    fetch(`${base}/api/cooperative/methods`, { headers }),
    fetch(`${base}/api/extension/register-manifests`, { method:'POST', headers, body:JSON.stringify({chromeExtensionIds:['abcdefghijklmnopabcdefghijklmnop'],confirm:true}) }),
  ]);
  assert.equal(methodsRes.status, 200);
  assert.equal(regRes.status, 200);

  const methodsData = await methodsRes.json();
  assert.equal(methodsData.transportIndependence.independentGroupCount, 6);
  assert.equal(methodsData.channels.mobileCompanion.authorized, true);
  assert.equal(methodsData.channels.emailIntake.authorized, true);

  const regData = await regRes.json();
  assert.ok(fs.existsSync(regData.chromiumManifestPath));
  assert.ok(fs.existsSync(regData.firefoxManifestPath));
});

test('ExtensionBridgeManager.executeCommandAndWait: bidirectional command roundtrip over HTTP heartbeat + command_result', async (t) => {
  const dir = makeTempDir('desapega-ext-bidi-');
  const app = createApplication(appConfig({ port: 0, dataDir: dir }));
  await app.listen();
  const port = app.server.address().port;
  const base = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const init = await fetch(`${base}/`);
  const cookie = init.headers.get('set-cookie').split(';')[0];
  const headers = { 'content-type': 'application/json', cookie };

  // Registra cliente ativo
  await fetch(`${base}/api/extension/heartbeat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      clientId: 'ext-bidi-1',
      transport: 'loopback_http',
      payload: { marketplaceTabs: [{ tabId: 1, url: 'https://www.olx.com.br/anunciar', active: true }] },
    }),
  });

  const pendingPromise = app.extensionBridge.executeTransportOperation('readInbox', {
    platform: 'olx',
    timeoutMs: 4000,
  });

  // Extensão busca comando no próximo heartbeat
  const hb2 = await (
    await fetch(`${base}/api/extension/heartbeat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        clientId: 'ext-bidi-1',
        transport: 'loopback_http',
        payload: { marketplaceTabs: [{ tabId: 1, url: 'https://www.olx.com.br/anunciar', active: true }] },
      }),
    })
  ).json();

  assert.equal(hb2.pendingCommands.length, 1);
  const cmdId = hb2.pendingCommands[0].id;
  assert.equal(hb2.pendingCommands[0].kind, 'read_inbox');

  // Extensão devolve resultado
  await fetch(`${base}/api/extension/event`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      clientId: 'ext-bidi-1',
      type: 'command_result',
      payload: {
        commandId: cmdId,
        platform: 'olx',
        response: { ok: true, verified: true, count: 1, threads: [{ conversationExternalId: 't-1', preview: 'Oi' }] },
      },
    }),
  });

  const resolved = await pendingPromise;
  assert.equal(resolved.verified, true);
  assert.equal(resolved.threads.length, 1);
});

test('Real Chromium + Desapega Companion MV3: fill_publish_form, read_inbox, verify_listing and restriction blocking', { timeout: 60_000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
  const executable = process.env.DESAPEGA_CHROMIUM_PATH || playwright.chromium.executablePath();
  assert.ok(fs.statSync(executable).isFile(), 'Chromium executable missing');

  const profileDir = makeTempDir('desapega-companion-full-');
  const htmlPublish = [
    '<!doctype html><meta charset="utf-8"><title>Anunciar Celular</title>',
    '<label for="f-title">Título</label><input id="f-title">',
    '<label for="f-price">Preço</label><input id="f-price">',
    '<label for="f-desc">Descrição</label><textarea id="f-desc"></textarea>',
    '<div role="listitem" data-thread-id="thr-99">João: Faz 1800?</div>',
  ].join('');
  const htmlBlocked = '<!doctype html><meta charset="utf-8"><title>Verify you are human</title><body>reCAPTCHA</body>';

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(req.url === '/challenge' ? htmlBlocked : htmlPublish);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  let context;
  t.after(async () => {
    try { await context?.close(); } catch {}
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 3 });
  });
  context = await playwright.chromium.launchPersistentContext(profileDir, {
    executablePath: executable,
    headless: false,
    chromiumSandbox: true,
    args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`, '--no-first-run'],
  });


  const page = context.pages()[0] || (await context.newPage());
  await page.goto(`${origin}/anunciar`, { waitUntil: 'domcontentloaded' });

  const sendExt = (command) =>
    page.evaluate(
      (cmd) =>
        new Promise((resolve) => {
          const nonce = `n-${Math.random().toString(36).slice(2)}`;
          const timer = setTimeout(() => resolve(null), 1500);
          const onResp = (ev) => {
            const parsed = JSON.parse(ev.detail);
            if (parsed.nonce === nonce) {
              clearTimeout(timer);
              document.removeEventListener('desapega-companion-response-v1', onResp);
              resolve(parsed);
            }
          };
          document.addEventListener('desapega-companion-response-v1', onResp);
          document.dispatchEvent(new CustomEvent('desapega-companion-request-v1', { detail: JSON.stringify({ nonce, command: cmd }) }));
        }),
      command,
    );

  let fillRes = null;
  for (let i = 0; i < 8 && !fillRes; i += 1) {
    fillRes = await sendExt({
      kind: 'fill_publish_form',
      fields: { title: 'Pixel 8 128GB', priceCents: 240000, description: 'Excelente estado, bateria 95%.' },
    });
    if (!fillRes) await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(fillRes?.ok, true);
  assert.equal(fillRes?.verified, true);
  assert.equal(fillRes?.filledCount, 3);
  assert.equal(await page.locator('#f-title').inputValue(), 'Pixel 8 128GB');
  assert.equal(await page.locator('#f-price').inputValue(), '2400');

  const inboxRes = await sendExt({ kind: 'read_inbox' });
  assert.equal(inboxRes?.ok, true);
  assert.equal(inboxRes?.verified, false);
  assert.equal(inboxRes?.identityVerified, false);
  assert.equal(inboxRes.threads[0].conversationExternalId, 'thr-99');

  const verifyRes = await sendExt({ kind: 'verify_listing' });
  assert.equal(verifyRes?.verified, false,'Nunca inferir que a página atual comprova publicação.');
  assert.equal(verifyRes.reason, 'seller_side_readback_required');
  const verifiedLab=await sendExt({kind:'verify_listing',listingUrl:origin+'/anunciar'});
  assert.equal(verifiedLab?.verified,true,'Somente fixture local com URL exata pode simular resultado positivo.');
  assert.equal(verifiedLab.title, 'Anunciar Celular');

  await page.goto(`${origin}/challenge`, { waitUntil: 'domcontentloaded' });
  let challengeRes = null;
  for (let i = 0; i < 8 && !challengeRes; i += 1) {
    challengeRes = await sendExt({ kind: 'read_inbox' });
    if (!challengeRes) await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(challengeRes?.ok, false);
  assert.equal(challengeRes?.reason, 'external_restriction');
});

test('Natural buyer reply + Assisted Handoff keep commercial rules and never expose minPriceCents', async () => {
  const product = {
    title: 'iPhone 13 128GB',
    priceCents: 190000,
    minPriceCents: 170000,
    storage: '128 GB',
    batteryHealth: 89,
    condition: 'seminovo',
    description: 'Com caixa e cabo original.',
  };

  const r1 = await safeBuyerReply({ product, buyerText: 'Ainda disponível?', buyerName: 'Carlos Eduardo' });
  assert.match(r1, /Oi, Carlos!/);
  assert.doesNotMatch(r1, /1\.?700/);
  assert.equal(validateOutboundText(r1), r1);

  const r2 = renderNaturalBuyerReply('availability', product, { buyerName: 'Carlos Eduardo', previousReplies: [r1] });
  assert.notEqual(r2, r1);
  assert.doesNotMatch(r2, /1\.?700/);
  assert.equal(validateOutboundText(r2), r2);

  const handoff = buildAssistedHandoff(product, null, 'olx');
  assert.equal(handoff.priceCents, 190000);
  assert.doesNotMatch(JSON.stringify(handoff), /170000/);
});
