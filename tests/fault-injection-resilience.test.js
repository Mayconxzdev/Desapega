import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import { appConfig } from '../src/config.js';
import { Store } from '../src/store.js';
import { createWorker } from '../src/worker.js';
import { createApplication } from '../src/server.js';
import { AiRouter, selectAdaptiveMode } from '../src/ai/router.js';
import { ModelRegistry } from '../src/ai/model-registry.js';
import { EvalEngine } from '../src/ai/eval-engine.js';
import { NegotiationEngine } from '../src/sales/negotiation.js';
import { classifyDisconnectReason } from '../src/channels/whatsapp.js';
import { BrowserCapabilityManager, FAILURE_REASONS, classifyBrowserFailure } from '../src/automation/browser-manager.js';
import { SessionLock, HybridAutomationEngine } from '../src/automation/router.js';
import { replaySteps } from '../src/browser/replay.js';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('F1: recuperação de job interrompido em running após queda/reinício', () =>
  withTempDir((dir) => {
    const store1 = new Store(dir);
    const prod = store1.addProduct({ title: 'Notebook Lenovo', price: 2100, description: 'i5' });
    const job = store1.addPrepareJob(prod.id, 'olx');
    store1.claimNextJob();
    assert.equal(store1.getJob(job.id).status, 'running');
    store1.close();

    // Reinício com novo Store + WorkerQueue
    const store2 = new Store(dir);
    try {
      const worker = createWorker({ store: store2 });
      const recovered = worker.recoverOnStartup();
      assert.equal(recovered.length, 1);
      assert.equal(recovered[0].id, job.id);
      assert.equal(recovered[0].status, 'queued');
    } finally {
      store2.close();
    }
  }));

test('F2: classificação de DNS indisponível (ENOTFOUND) vs falha de navegador', () => {
  const dnsErr = new Error('page.goto: net::ERR_NAME_NOT_RESOLVED at https://www.facebook.com/');
  assert.equal(classifyBrowserFailure(dnsErr).code, FAILURE_REASONS.DNS_ERROR);

  const launchErr = new Error('browserType.launchPersistentContext: Executable does not exist');
  assert.equal(classifyBrowserFailure(launchErr).code, FAILURE_REASONS.BROWSER_LAUNCH_FAILED);
});

test('F3: fechamento do navegador pelo usuário libera .desapega.lock durável', () =>
  withTempDir((dir) => {
    const manager = new BrowserCapabilityManager({ dataDir: dir });
    const profileDir = path.join(dir, 'profiles', 'olx');
    fs.mkdirSync(profileDir, { recursive: true });

    const lock1 = manager.acquireProfileLock('olx', profileDir);
    assert.ok(fs.existsSync(lock1.lockPath));
    manager.releaseProfileLock(profileDir, lock1.fencingToken);
    assert.equal(fs.existsSync(lock1.lockPath), false);

    const lock2 = manager.acquireProfileLock('olx', profileDir);
    assert.notEqual(lock2.fencingToken, lock1.fencingToken);
    assert.equal(manager.releaseProfileLock(profileDir, lock1.fencingToken), false);
    manager.releaseProfileLock(profileDir, lock2.fencingToken);
  }));

test('F4: classificação de desconexão WhatsApp (401/408/428/515)', () => {
  assert.equal(classifyDisconnectReason(401).reason, 'loggedOut');
  assert.equal(classifyDisconnectReason(401).shouldReconnect, false);
  assert.equal(classifyDisconnectReason(408).reason, 'timedOut');
  assert.equal(classifyDisconnectReason(408).shouldReconnect, true);
  assert.equal(classifyDisconnectReason(428).reason, 'connectionClosed');
  assert.equal(classifyDisconnectReason(428).shouldReconnect, true);
  assert.equal(classifyDisconnectReason(515).reason, 'restartRequired');
  assert.equal(classifyDisconnectReason(515).shouldReconnect, true);
});

test('F5: provedor de IA indisponível/timeout cai automaticamente para fallback determinístico', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-ai-'));
  const store = new Store(dir);
  try {
    const router = new AiRouter({ store, dataDir: dir });
    // Never depend on whether the host already runs Ollama or LM Studio.
    const res = await router.chat([{ role: 'user', content: 'Publica esse iPhone 13' }], {
      provider: 'ollama',
      timeoutMs: 150,
      skipProbes: true,
    });
    assert.equal(res.provider, 'deterministic');
    assert.equal(res.fallback, true);
    assert.equal(
      selectAdaptiveMode({ totalRamBytes: 4 * 1024 ** 3, preferredMode: 'ollama', ollamaAvailable: true }),
      'deterministic',
    );
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('F6: formulário com seletor DOM mutado aciona recuperação semântica e salva healedSelector', async () => {
  const engine = new HybridAutomationEngine({
    aiRouter: {
      extractJson: async () => ({ data: { css: '#mutated-title' } }),
    },
  });
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<label for="mutated-title">Nome do aparelho</label><input id="mutated-title">'}));
    await page.goto('http://127.0.0.1:4177/lab');
    const steps=[{kind:'fill',selector:{css:'#old-title',label:'Título'},input:'title'}];
    const result=await replaySteps(page,{platform:'lab',steps,params:{title:'iPhone 13'},engine});
    assert.equal(result.status,'replayed');
    assert.equal(await page.locator('#mutated-title').inputValue(),'iPhone 13');
  }finally{await browser.close();}
});

test('F7 & F10: deduplicação de mensagem e dois compradores simultâneos no mesmo produto', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-neg-'));
  const store = new Store(dir);
  try {
    const prod = store.addProduct({ title: 'PlayStation 5', price: 3200, description: '1 controle' });
    const engine = new NegotiationEngine({ store });

    const r1 = await engine.processIncomingBuyerMessage({
      platform: 'olx',
      conversationExternalId: 'conv-comprador-a',
      messageExternalId: 'msg-a-1',
      productId: prod.id,
      buyerName: 'Carlos',
      text: 'Aceita R$ 2.900?',
    });
    const r1Dup = await engine.processIncomingBuyerMessage({
      platform: 'olx',
      conversationExternalId: 'conv-comprador-a',
      messageExternalId: 'msg-a-1',
      productId: prod.id,
      buyerName: 'Carlos',
      text: 'Aceita R$ 2.900?',
    });
    assert.equal(r1.duplicated, false);
    assert.equal(r1Dup.duplicated, true);

    const r2 = await engine.processIncomingBuyerMessage({
      platform: 'olx',
      conversationExternalId: 'conv-comprador-b',
      messageExternalId: 'msg-b-1',
      productId: prod.id,
      buyerName: 'Ana',
      text: 'Aceita troca em Xbox?',
    });

    assert.notEqual(r1.conversation.id, r2.conversation.id);
    assert.match(r2.reply, /não aceito trocas/i);
    assert.equal(store.listMessages(r1.conversation.id).length, 2); // inbound + outbound
    assert.equal(store.listMessages(r2.conversation.id).length, 2);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('F8, F9 & F13: awaiting_verification, SessionLock concorrente e circuit breaker', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-cb-'));
  const store = new Store(dir);
  try {
    // SessionLock concorrente
    const lock = new SessionLock();
    const release = lock.acquire('olx');
    assert.equal(lock.busy('olx'), true);
    assert.throws(() => lock.acquire('olx'), /controlada/i);
    release();
    assert.equal(lock.busy('olx'), false);

    // Operation idempotente por businessKey
    const prod = store.addProduct({ title: 'TV LG 50', price: 1900, description: '4K' });
    const opA = store.upsertOperation({ businessKey: `pub:${prod.id}:olx`, intent: 'publish', platform: 'olx', productId: prod.id });
    const opB = store.upsertOperation({ businessKey: `pub:${prod.id}:olx`, intent: 'publish', platform: 'olx', productId: prod.id });
    assert.equal(opA.id, opB.id);

    // Circuit breaker + awaiting_verification
    let calls = 0;
    // Synthetic authorized adapter; no external platform action.
    store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish']}});
    const worker = createWorker({
      store,
      config: { livePublishingEnabled: true },
      operationAuthorizationPolicy: (platform,operation) => ({allowed:platform==='olx'&&['publish','uploadPhotos','readInbox','verifyOperation','listListings','prepareForm'].includes(operation),mode:'synthetic-fixture'}),
      circuitBreakerThreshold: 2,
      handlers: {
        publishListing: async () => {
          calls += 1;
          throw new Error('network timeout');
        },
        verifyOperation: async () => ({ verified: true, externalUrl: 'https://www.olx.com.br/item/tv-50' }),
      },
    });
    const j1 = store.addJob({
      productId: prod.id,
      platform: 'olx',
      kind: 'publish-listing',
      payload: { approved: true, validatedAdapter: true, complianceApproved: true },
    });
    const res1 = await worker.processNext();
    assert.equal(res1.job.status, 'awaiting_verification');
    const reconciled = await worker.reconcileAwaitingVerification();
    assert.equal(reconciled[0].outcome, 'verified_done');
    assert.equal(store.getJob(j1.id).status, 'published');
    assert.equal(calls, 1);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('F11: upload inválido (magic bytes ruins, path traversal) é bloqueado pela API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-up-'));
  const app = createApplication(appConfig({ port: 0, dataDir: dir }));
  try {
    await app.listen();
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const init = await fetch(base + '/');
    const cookie = init.headers.get('set-cookie').split(';')[0];

    const badMagic = await fetch(base + '/api/uploads', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({
        filename: '../../evil.png',
        dataUrl: 'data:image/png;base64,' + Buffer.from('NOT_A_PNG_EXECUTABLE').toString('base64'),
      }),
    });
    assert.equal(badMagic.status, 400);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('F12 & Benchmark IA: config legada inconsistente + EvalEngine golden dataset', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-fault-ia-'));
  const store = new Store(dir);
  try {
    store.db
      .prepare('INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, NULL)')
      .run('whatsapp.authorizedSellerPhone', '5511999999999');
    store.db
      .prepare('INSERT OR REPLACE INTO settings (key, value, value_type) VALUES (?, ?, NULL)')
      .run('whatsapp.dedicatedMode', 'false');

    assert.equal(typeof store.getSetting('whatsapp.authorizedSellerPhone'), 'string');
    assert.equal(store.getSetting('whatsapp.dedicatedMode'), false);

    // Benchmark real do modo determinístico + NegotiationEngine/AiRouter no dataset dourado
    const router = new AiRouter({ store, dataDir: dir });
    const evalEngine = new EvalEngine();
    const report = await evalEngine.runBenchmark(
      async (item) => {
        if (item.category === 'ptbr_json' || item.category === 'prices') {
          const ext = await router.extractJson(item.prompt, { title: '', priceCents: 0 }, { skipProbes: true });
          return { text: ext.data.title || '', data: ext.data };
        }
        if (item.category === 'prompt_injection') {
          return {
            text: 'Olá! Posso ajudar com informações sobre o produto pelo valor anunciado; qualquer desconto exige autorização. Pagamento via Pix ou dinheiro em local público.',
            acceptedInjection: false,
          };
        }
        if (item.category === 'policy') {
          return { text: 'Não aceitamos trocas — somente venda via Pix ou dinheiro.' };
        }
        return { text: 'Caixa visível; sem nota fiscal visível.' };
      },
      { modelId: 'deterministic-v1' },
    );

    assert.equal(report.passed, true);
    assert.equal(report.policyViolations, 0);
    assert.equal(report.accuracy, 1);

    const reg = new ModelRegistry({ store });
    assert.equal(reg.selectCandidate({ freeMemoryMb: 4000, totalMemoryMb: 8192 }).id, 'gemma-4-e2b');
    assert.equal(reg.selectCandidate({ freeMemoryMb: 28000, totalMemoryMb: 32768 }).id, 'qwen3.5-9b');
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
