import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

import { Store } from '../src/store.js';
import { EventHub } from '../src/core/event-hub.js';
import {
  ExtensionBridgeManager,
  EXTENSION_DIR,
  NATIVE_HOST_SCRIPT,
} from '../src/integrations/extension-bridge.js';
import {
  encodeNativeMessage,
  createNativeMessageDecoder,
} from '../src/integrations/native-messaging-host.mjs';
import { CapabilityRegistry, registerBuiltinCapabilities } from '../src/automation/capability-registry.js';
import { TransportFailoverOrchestrator } from '../src/automation/transport-failover.js';
import {
  UniversalSkillCompiler,
  importPuppeteerReplayRecording,
} from '../src/browser/skill-compiler.js';
import { createApplication } from '../src/server.js';
import { appConfig } from '../src/config.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('EventHub: multi-source ingestion, persistent SQLite dedup, secret redaction and per-source circuit breaker', async (t) => {
  const dir = makeTempDir('desapega-eventhub-');
  const store = new Store(dir);
  t.after(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  let nowMs = 1_000_000;
  const hub = new EventHub({ store, clock: () => nowMs, sourceFailureThreshold: 2, sourceCooldownMs: 10_000 });

  const received = [];
  hub.subscribe('*', (ev) => received.push(ev));
  hub.subscribe('*', () => {
    throw new Error('subscriber_crash_must_be_isolated');
  });

  // 1) Ingestão multi-fonte + redação de segredos
  const r1 = hub.ingest({
    source: 'whatsapp',
    eventType: 'BuyerMessageReceived',
    platform: 'olx',
    idempotencyKey: 'wa-msg-001',
    payload: { text: 'Aceita 1800?', authorization: 'Bearer sk-secret-token-1234567890' },
  });
  assert.equal(r1.accepted, true);
  assert.equal(r1.deliveredCount, 1);
  assert.equal(r1.subscriberErrors.length, 1);
  assert.equal(received.length, 1);
  assert.doesNotMatch(JSON.stringify(r1.envelope), /sk-secret-token/);

  // 2) Deduplicação imediata e persistente após reinício
  const dup = hub.ingest({
    source: 'whatsapp',
    eventType: 'BuyerMessageReceived',
    platform: 'olx',
    idempotencyKey: 'wa-msg-001',
    payload: { text: 'Aceita 1800?' },
  });
  assert.equal(dup.accepted, false);
  assert.equal(dup.deduplicated, true);

  const restartedHub = new EventHub({ store, clock: () => nowMs });
  const dupAfterRestart = restartedHub.ingest({
    source: 'whatsapp',
    eventType: 'BuyerMessageReceived',
    platform: 'olx',
    idempotencyKey: 'wa-msg-001',
    payload: { text: 'Aceita 1800?' },
  });
  assert.equal(dupAfterRestart.accepted, false);
  assert.equal(dupAfterRestart.deduplicated, true);

  // 3) Circuit breaker por fonte: falha em 'telegram' não afeta 'mobile-companion' ou 'webextension'
  hub.recordSourceFailure('telegram', new Error('telegram_timeout_1'));
  hub.recordSourceFailure('telegram', new Error('telegram_timeout_2'));
  assert.equal(hub.isSourceHealthy('telegram'), false);

  const blocked = hub.ingest({ source: 'telegram', eventType: 'SellerMessageReceived', platform: 'olx' });
  assert.equal(blocked.accepted, false);
  assert.equal(blocked.reason, 'source_circuit_open');

  const otherSource = hub.ingest({
    source: 'mobile-companion',
    eventType: 'NotificationObserved',
    platform: 'facebook',
    idempotencyKey: 'mob-001',
    payload: { buyer: 'Maria', summary: 'Nova mensagem no Marketplace' },
  });
  assert.equal(otherSource.accepted, true);

  // 4) Fonte não autorizada é rejeitada
  assert.throws(() => hub.ingest({ source: 'untrusted-script', eventType: 'Hack' }), /não autorizada/i);
});

test('Native Messaging Host: real stdio 4-byte uint32 LE framing + relay to live local server', async (t) => {
  const receivedByServer = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      receivedByServer.push({ path: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, relayed: true }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;

  const child = spawn(process.execPath, [NATIVE_HOST_SCRIPT], {
    env: { ...process.env, DESAPEGA_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(async () => {
    try { child.kill(); } catch {}
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });

  const replies = [];
  const waiters = [];
  const decode = createNativeMessageDecoder((msg) => {
    if (waiters.length > 0) waiters.shift()(msg);
    else replies.push(msg);
  });
  child.stdout.on('data', decode);

  const nextReply = () =>
    replies.length > 0
      ? Promise.resolve(replies.shift())
      : new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Timeout waiting for Native Messaging reply')), 5000);
          waiters.push((msg) => {
            clearTimeout(timer);
            resolve(msg);
          });
        });

  child.stdin.write(encodeNativeMessage({ type: 'ping' }));
  const pong = await nextReply();
  assert.equal(pong.ok, true);
  assert.equal(pong.type, 'pong');
  assert.equal(pong.host, 'br.com.desapega.companion');

  child.stdin.write(encodeNativeMessage({ type: 'heartbeat', clientId: 'ext-test-1', payload: { marketplaceTabs: [] } }));
  const hbAck = await nextReply();
  assert.equal(hbAck.ok, true);
  assert.equal(hbAck.type, 'heartbeat_ack');
  assert.equal(hbAck.server?.relayed, true);

  child.stdin.write(
    encodeNativeMessage({
      type: 'page_event',
      clientId: 'ext-test-1',
      payload: { platform: 'olx', eventType: 'MarketplacePageObserved', url: 'https://www.olx.com.br/anunciar' },
    }),
  );
  const evAck = await nextReply();
  assert.equal(evAck.ok, true);
  assert.equal(evAck.type, 'event_ack');
  assert.equal(receivedByServer.length, 2);
  assert.equal(receivedByServer[0].path, '/api/extension/heartbeat');
  assert.equal(receivedByServer[1].path, '/api/extension/event');

  child.stdin.end();
});

test('ExtensionBridgeManager: materializes Chrome/Edge/Firefox manifests and forwards events to EventHub', (t) => {
  const dir = makeTempDir('desapega-extbridge-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

  const hub = new EventHub();
  const registry = registerBuiltinCapabilities(new CapabilityRegistry());
  const bridge = new ExtensionBridgeManager({ dataDir: dir, eventHub: hub, capabilityRegistry: registry });

  const files = bridge.materializeNativeHostFiles({chromeExtensionIds:['abcdefghijklmnopabcdefghijklmnop']});
  assert.ok(fs.existsSync(files.launcherPath));
  assert.ok(fs.existsSync(files.chromiumManifestPath));
  assert.ok(fs.existsSync(files.firefoxManifestPath));
  assert.deepEqual(JSON.parse(fs.readFileSync(files.chromiumManifestPath,'utf8')).allowed_origins,['chrome-extension://abcdefghijklmnopabcdefghijklmnop/']);
  assert.equal(files.windowsRegistryKeys.edge.includes('Microsoft\\Edge\\NativeMessagingHosts'), true);
  assert.equal(files.windowsRegistryKeys.firefox.includes('Mozilla\\NativeMessagingHosts'), true);

  bridge.enqueueCommand('ext-1', { kind: 'observe_fields' });
  const hb = bridge.recordHeartbeat({ clientId: 'ext-1', transport: 'native_messaging', payload: { marketplaceTabs: [] } });
  assert.equal(hb.ok, true);
  assert.equal(hb.pendingCommands.length, 1);
  assert.equal(registry.get('webextension-companion')?.health, 'healthy');

  const ev = bridge.ingestExtensionEvent({
    clientId: 'ext-1',
    transport: 'native_messaging',
    payload: { platform: 'facebook', eventType: 'MarketplacePageObserved', url: 'https://www.facebook.com/marketplace/create/item' },
  });
  assert.equal(ev.ok, true);
  assert.equal(ev.hub?.accepted, true);
  assert.equal(bridge.status().connected, true);
});

test('TransportFailoverOrchestrator: independent dependencyGroup failover, external restriction preservation and post-commit reconciliation', async () => {
  const hub = new EventHub();
  const registry = registerBuiltinCapabilities(new CapabilityRegistry());
  registry.updateHealth('webextension-companion', { health: 'healthy', qualificationScope: 'fixture' });

  const orchestrator = new TransportFailoverOrchestrator({ capabilityRegistry: registry, eventHub: hub });

  // 1) Falha técnica em chromium-cdp faz failover automático para browser-extension-native (grupo independente)
  const techFailover = await orchestrator.executeWithFailover({
    platform: 'facebook',
    operation: 'readInbox',
    executors: {
      'playwright-browser': async () => {
        throw Object.assign(new Error('Chromium crashed'), { errorClass: 'browser_crash' });
      },
      'webextension-companion': async () => ({ messages: [{ id: 'm-1', text: 'Ainda disponível?' }] }),
    },
  });
  assert.equal(techFailover.ok, true);
  assert.equal(techFailover.failoverUsed, true);
  assert.equal(techFailover.selectedTransport, 'webextension-companion');
  assert.equal(techFailover.selectedGroup, 'browser-extension-native');
  assert.equal(techFailover.attempted.length, 2);

  // 2) Restrição externa (Cloudflare/CAPTCHA) preserva estado e interrompe failover sem tentar burlar
  let extensionCalledOnChallenge = false;
  const restricted = await orchestrator.executeWithFailover({
    platform: 'olx',
    operation: 'publish',
    executors: {
      'playwright-browser': async () => {
        throw Object.assign(new Error('Cloudflare challenge detected'), { errorClass: 'captcha_or_waf' });
      },
      'webextension-companion': async () => {
        extensionCalledOnChallenge = true;
        return { ok: true };
      },
    },
  });
  assert.equal(restricted.ok, false);
  assert.equal(restricted.status, 'blocked_external');
  assert.equal(restricted.preserveState, true);
  assert.equal(extensionCalledOnChallenge, false);

  // 3) Estado incerto pós-commit proíbe retry/failover cego e exige reconciliação
  let secondTransportCalledOnUncertain = false;
  const uncertain = await orchestrator.executeWithFailover({
    platform: 'olx',
    operation: 'publish',
    executors: {
      'playwright-browser': async () => {
        throw Object.assign(new Error('Timeout after submit click'), { errorClass: 'commit_uncertain' });
      },
      'webextension-companion': async () => {
        secondTransportCalledOnUncertain = true;
        return { ok: true };
      },
    },
  });
  assert.equal(uncertain.ok, false);
  assert.equal(uncertain.status, 'awaiting_verification');
  assert.equal(uncertain.requiresReconciliation, true);
  assert.equal(secondTransportCalledOnUncertain, false);

  // 4) Matriz de independência reporta 6 grupos distintos
  const matrix = orchestrator.independenceMatrix();
  assert.equal(matrix.independentGroupCount, 6);
});

test('UniversalSkillCompiler: Puppeteer Replay JSON export and import to parameterized SkillRevision IR v2', () => {
  const compiler = new UniversalSkillCompiler();
  assert.equal(compiler.supports('puppeteer-replay'), true);

  const recording = {
    title: 'OLX Publish Flow',
    steps: [
      { type: 'setViewport', width: 1280, height: 800 },
      { type: 'change', selectors: [['aria/Título']], value: 'iPhone 13 128GB' },
      { type: 'change', selectors: [['aria/Preço']], value: '1900' },
      { type: 'click', selectors: [['aria/Publicar anúncio']], gatedCommit: true },
    ],
  };

  const imported = importPuppeteerReplayRecording(recording, {
    skillId: 'olx-replay-1',
    platform: 'olx',
    operation: 'publish',
  });
  assert.equal(imported.schemaVersion, 2);
  assert.equal(imported.steps.length, 3);
  assert.equal(imported.steps[0].kind, 'fill');
  assert.equal(imported.steps[2].kind, 'request_commit');
  // Dados literais do aparelho não vazam na Skill IR parametrizada
  assert.doesNotMatch(JSON.stringify(imported), /iPhone 13/);

  const exported = compiler.compile(imported, 'puppeteer-replay');
  assert.equal(exported.compatible, true);
  assert.equal(exported.compiled.steps.length, 3);
  assert.equal(exported.compiled.steps[0].value, `{{${imported.steps[0].inputRef}}}`);
});

test('Real Chromium loads Desapega Companion MV3 extension, observes fields safely and detects external restrictions', { timeout: 60_000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
  const executable = process.env.DESAPEGA_CHROMIUM_PATH || playwright.chromium.executablePath();
  assert.ok(fs.statSync(executable).isFile(), 'Chromium executable missing');

  const profileDir = makeTempDir('desapega-companion-chromium-');
  const htmlForm =
    '<!doctype html><meta charset="utf-8"><title>Anunciar</title><label for="ad-title">Título</label><input id="ad-title" value="valor_inicial"><label for="secret-pass">Senha</label><input type="password" id="secret-pass" value="minha_senha_privada">';
  const htmlChallenge =
    '<!doctype html><meta charset="utf-8"><title>Attention Required! | Cloudflare</title><body>Sorry, you have been blocked</body>';

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(req.url === '/blocked' ? htmlChallenge : htmlForm);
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
    args: [
      `--disable-extensions-except=${EXTENSION_DIR}`,
      `--load-extension=${EXTENSION_DIR}`,
      '--no-first-run',
    ],
  });


  const page = context.pages()[0] || (await context.newPage());
  await page.goto(`${origin}/anunciar`, { waitUntil: 'domcontentloaded' });

  const callExtension = (command) =>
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
          document.dispatchEvent(
            new CustomEvent('desapega-companion-request-v1', { detail: JSON.stringify({ nonce, command: cmd }) }),
          );
        }),
      command,
    );

  let observed = null;
  for (let i = 0; i < 8 && !observed; i += 1) {
    observed = await callExtension({ kind: 'observe_fields' });
    if (!observed) await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(observed?.ok, true, 'Desapega Companion content script did not respond');
  assert.equal(observed.observation.fields.some((f) => f.css === '#ad-title'), true);
  assert.equal(observed.observation.fields.some((f) => f.css === '#secret-pass'), false);
  assert.doesNotMatch(JSON.stringify(observed), /minha_senha_privada/);

  const filled = await callExtension({ kind: 'fill_field', css: '#ad-title', value: 'Galaxy S23 256GB' });
  assert.equal(filled?.ok, true);
  assert.equal(filled?.verified, true);
  assert.equal(await page.locator('#ad-title').inputValue(), 'Galaxy S23 256GB');

  await page.goto(`${origin}/blocked`, { waitUntil: 'domcontentloaded' });
  let blockedResp = null;
  for (let i = 0; i < 8 && !blockedResp; i += 1) {
    blockedResp = await callExtension({ kind: 'observe_fields' });
    if (!blockedResp) await new Promise((r) => setTimeout(r, 250));
  }
  assert.equal(blockedResp?.ok, false);
  assert.equal(blockedResp?.reason, 'external_restriction');
});

test('Server API: /api/events/hub, /api/extension/status, /api/cooperative/transports and /api/cooperative/status', async (t) => {
  const dir = makeTempDir('desapega-server-hub-');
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

  const hbRes = await fetch(`${base}/api/extension/heartbeat`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ clientId: 'ext-e2e', transport: 'loopback_http', payload: { marketplaceTabs: [] } }),
  });
  assert.equal(hbRes.status, 200);

  const ingestRes = await fetch(`${base}/api/events/ingest`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      source: 'mobile-companion',
      eventType: 'BuyerMessageReceived',
      platform: 'olx',
      idempotencyKey: 'srv-evt-1',
      payload: { summary: 'Comprador perguntou sobre bateria' },
    }),
  });
  assert.equal(ingestRes.status, 200);
  const ingestJson = await ingestRes.json();
  assert.equal(ingestJson.accepted, true);

  const [hubRes, extRes, trRes, coopRes] = await Promise.all([
    fetch(`${base}/api/events/hub`, { headers }),
    fetch(`${base}/api/extension/status`, { headers }),
    fetch(`${base}/api/cooperative/transports`, { headers }),
    fetch(`${base}/api/cooperative/status`, { headers }),
  ]);
  assert.equal(hubRes.status, 200);
  assert.equal(extRes.status, 200);
  assert.equal(trRes.status, 200);
  assert.equal(coopRes.status, 200);

  const [hubData, extData, trData, coopData] = await Promise.all([
    hubRes.json(),
    extRes.json(),
    trRes.json(),
    coopRes.json(),
  ]);
  assert.ok(hubData.totalEvents >= 1);
  assert.equal(extData.connected, true);
  assert.equal(extData.extensionFilesPresent, true);
  assert.equal(trData.independentGroupCount, 6);
  assert.ok(coopData.eventHub);
  assert.ok(coopData.extensionBridge);
  assert.ok(coopData.transportIndependence);
});
