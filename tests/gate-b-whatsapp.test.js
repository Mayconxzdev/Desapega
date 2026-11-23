import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Store } from '../src/store.js';
import { appConfig } from '../src/config.js';
import { createApplication } from '../src/server.js';
import { WhatsAppChannel } from '../src/channels/whatsapp.js';
import { SingleActiveProviderLock, ExclusiveChannelFallback } from '../src/channels/whatsapp-provider.js';
import { SalesNlpProcessor } from '../src/sales/nlp.js';

function createMockSocketFactory({ lid = '5511999990000:1@lid' } = {}) {
  const sendOrder = [];
  let lastSocket = null;
  let socketsCreated = 0;

  function makeSocket() {
    socketsCreated += 1;
    const ev = new EventEmitter();
    const sock = {
      ev,
      user: { id: '5511999990000:1@s.whatsapp.net', lid },
      async requestPairingCode(digits) {
        return `8899-${digits.slice(-4)}`;
      },
      async sendMessage(jid, content) {
        const idx = sendOrder.length + 1;
        await new Promise((r) => setTimeout(r, 10));
        sendOrder.push({ idx, jid, text: content.text });
        return { key: { id: `q-${idx}` } };
      },
      end() {},
      async logout() {},
    };
    lastSocket = sock;
    return sock;
  }

  return { makeSocket, sendOrder, getLastSocket: () => lastSocket, getSocketsCreated: () => socketsCreated };
}

test('Gate B.1: SingleActiveProviderLock e ExclusiveChannelFallback impedem provedores simultâneos', async () => {
  const lock = new SingleActiveProviderLock();
  lock.acquire('sess-1', 'baileys-a');
  assert.throws(() => lock.acquire('sess-1', 'baileys-b'), /Já existe um provedor WhatsApp ativo/);
  lock.release('sess-1', 'baileys-a');
  assert.equal(lock.acquire('sess-1', 'baileys-b'), true);

  const dir = mkdtempSync(path.join(tmpdir(), 'desapega-fb-'));
  const store = new Store(dir);
  try {
    const fb = new ExclusiveChannelFallback({ store });
    let disconnected = false;
    const entry = await fb.switchTo('whatsapp_web_assisted', {
      baileys: { disconnect: async () => { disconnected = true; } },
      reason: 'Baileys indisponível',
    });
    assert.equal(disconnected, true);
    assert.equal(entry.to, 'whatsapp_web_assisted');
    assert.match(entry.limitation, /navegador aberto/i);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Gate B.2/B.3: @lid persistido sem remoteJidAlt, anti-loop fromMe, Self-Chat exige invocação e fila serializada', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'desapega-b2-'));
  const store = new Store(dir);
  const { makeSocket, sendOrder, getLastSocket } = createMockSocketFactory({ lid: '777123456:2@lid' });

  try {
    const wa = new WhatsAppChannel({
      store,
      dataDir: dir,
      makeSocket,
      fetchVersion: async () => ({ version: [2, 3000, 1] }),
      rateLimit: { minIntervalMs: 5, maxPerMinute: 100 },
      debounceMs: 0,
      pairingStabilizeMs: 25,
    });
    wa.setDedicatedMode(false);

    const p = wa.connect({ mode: 'qr', waitTimeoutMs: 500 });
    await new Promise((r) => setTimeout(r, 15));
    const sock = getLastSocket();
    sock.ev.emit('connection.update', { connection: 'open' });
    await p;

    // sock.user.lid persistido no store
    assert.equal(wa.getStatus().linkedAccountLid, '777123456@lid');

    const received = [];
    wa.onMessage((m) => received.push(m));

    // 1. Mensagem @lid no Self-Chat SEM remoteJidAlt é aceita graças ao linkedAccountLid persistido
    sock.ev.emit('messages.upsert', {
      type: 'notify',
      messages: [
        { key: { remoteJid: '777123456@lid', fromMe: true, id: 'lid-1' }, message: { conversation: 'Desapega, pausa os anúncios.' } },
      ],
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(received.length, 1);
    assert.equal(received[0].isFromMe, true);

    // 2. Anotação pessoal no chat "Você" (isFromMe=true sem invocação "Desapega,") é ignorada pelo NLP
    const nlp = new SalesNlpProcessor({ store });
    const personalNote = await nlp.handleSellerMessage({
      senderKey: 'wa:self',
      text: 'Comprar pão e leite hoje à tarde',
      isFromMe: true,
    });
    assert.equal(personalNote.action, 'ignored_personal_note');
    assert.equal(personalNote.reply, null);

    // Comando com prefixo "Desapega," funciona normalmente
    const cmdRes = await nlp.handleSellerMessage({
      senderKey: 'wa:self',
      text: received[0].text,
      isFromMe: true,
    });
    assert.equal(cmdRes.action, 'listings_paused');

    // 3. Fila serializada de envio (sendMessage)
    const r1 = wa.send('5511988887777', 'Primeira');
    const r2 = wa.send('5511988887777', 'Segunda');
    const [res1, res2] = await Promise.all([r1, r2]);
    assert.ok(res1.messageId && res2.messageId);
    assert.deepEqual(sendOrder.map((s) => s.text), ['Primeira', 'Segunda']);

    // Anti-loop: reemissão do próprio ID enviado é ignorada
    sock.ev.emit('messages.upsert', {
      type: 'notify',
      messages: [
        { key: { remoteJid: '777123456@lid', fromMe: true, id: res1.messageId }, message: { conversation: 'Primeira' } },
      ],
    });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(received.length, 1);

    await wa.disconnect();
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Gate B.2: 515 (restartRequired) limitado e 428 estabilizado antes de requestPairingCode', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'desapega-515-'));
  const store = new Store(dir);
  const { makeSocket, getLastSocket, getSocketsCreated } = createMockSocketFactory();

  try {
    // 515 bounded retry (maxRestartAttempts: 2)
    const wa515 = new WhatsAppChannel({
      store,
      dataDir: dir,
      makeSocket,
      fetchVersion: async () => ({ version: [2, 3000, 1] }),
      maxRestartAttempts: 2,
      pairingStabilizeMs: 25,
    });

    const p1 = wa515.connect({ mode: 'qr', waitTimeoutMs: 500 });
    await new Promise((r) => setTimeout(r, 15));
    getLastSocket().ev.emit('connection.update', {
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 515 } } },
    });
    await p1;
    assert.equal(wa515.getStatus().restartAttempts, 1);
    await new Promise((r) => setTimeout(r, 360));
    assert.ok(getSocketsCreated() >= 2);
    await wa515.disconnect();

    // Estabilização antes de requestPairingCode (428 prevention)
    const waPair = new WhatsAppChannel({
      store,
      dataDir: dir,
      makeSocket,
      fetchVersion: async () => ({ version: [2, 3000, 1] }),
      pairingStabilizeMs: 30,
    });
    const pPair = waPair.connect({ mode: 'pairing', phoneNumber: '11988887777', waitTimeoutMs: 500 });
    await new Promise((r) => setTimeout(r, 15));
    getLastSocket().ev.emit('connection.update', { connection: 'connecting' });
    const pairStatus = await pPair;
    assert.equal(pairStatus.status, 'pairing_ready');
    assert.equal(pairStatus.pairingCode, '8899-7777');
    await waPair.disconnect();
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Gate A.1/A.2 & Server Contracts: WhatsApp status string/boolean e rotas /api/capabilities, /api/operations, /api/ai/models, /api/accounts/finish-login', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'desapega-gate-a-'));
  const app = createApplication(appConfig({ port: 0, dataDir: dir, disableBackgroundWorker: true, disableAutoRestore: true }));
  try {
    app.whatsapp.setAuthorizedSellerPhone(5511988887777);
    app.whatsapp.setDedicatedMode(false);
    await app.listen();
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const init = await fetch(`${base}/`);
    const cookie = init.headers.get('set-cookie').split(';')[0];
    const req = (route, opts = {}) =>
      fetch(`${base}${route}`, {
        ...opts,
        headers: { 'content-type': 'application/json', ...opts.headers, cookie },
      });

    const waStat = await (await req('/api/whatsapp/status')).json();
    assert.equal(typeof waStat.authorizedSellerPhone, 'string');
    assert.equal(waStat.authorizedSellerPhone, '5511988887777');
    assert.strictEqual(waStat.dedicatedMode, false);

    const capsRes = await req('/api/capabilities');
    assert.equal(capsRes.status, 200);
    const caps = await capsRes.json();
    assert.ok(caps.platforms.olx && caps.platforms.facebook);

    const opsRes = await req('/api/operations');
    assert.equal(opsRes.status, 200);

    const modelsRes = await req('/api/ai/models');
    assert.equal(modelsRes.status, 200);

    const benchRes = await req('/api/ai/benchmark', { method: 'POST', body: '{}' });
    assert.equal(benchRes.status, 200);

    const finishRes = await req('/api/accounts/finish-login/lab', { method: 'POST', body: '{}' });
    assert.equal(finishRes.status, 200);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
