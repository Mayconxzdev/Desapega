import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  getConfig,
  createConfig,
  acquireInstanceLock,
  releaseInstanceLock,
} from '../src/config.js';
import {
  encryptSecret,
  decryptSecret,
  encryptJson,
  decryptJson,
  redactSecrets,
} from '../src/security.js';
import { Store } from '../src/store.js';
import { runDiagnostics } from '../src/diagnostics.js';
import { createBackup, restoreBackup } from '../src/backup.js';
import { AiRouter, selectAdaptiveMode } from '../src/ai/router.js';
import { createWorker } from '../src/worker.js';

async function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-core-new-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('config: resolve dataDir portável, packaged %LOCALAPPDATA% e lock de instância única', () =>
  withTempDir((dir) => {
    const prevDataDir = process.env.DESAPEGA_DATA_DIR;
    const prevPackaged = process.env.DESAPEGA_PACKAGED;
    const prevLocalAppData = process.env.LOCALAPPDATA;
    const prevLivePublishing = process.env.DESAPEGA_LIVE_PUBLISHING;
    try {
      delete process.env.DESAPEGA_DATA_DIR;
      delete process.env.DESAPEGA_PACKAGED;
      delete process.env.DESAPEGA_LIVE_PUBLISHING;
      const devCfg = getConfig();
      assert.equal(devCfg.livePublishingEnabled, false);
      assert.equal(devCfg.dataDir, path.resolve('./data'));

      process.env.DESAPEGA_PACKAGED = '1';
      process.env.LOCALAPPDATA = dir;
      const pkgCfg = createConfig();
      assert.equal(pkgCfg.dataDir, path.join(dir, 'Desapega'));
      assert.equal(pkgCfg.paths.dbPath, path.join(dir, 'Desapega', 'desapega.sqlite'));
    } finally {
      if (prevDataDir === undefined) delete process.env.DESAPEGA_DATA_DIR;
      else process.env.DESAPEGA_DATA_DIR = prevDataDir;
      if (prevPackaged === undefined) delete process.env.DESAPEGA_PACKAGED;
      else process.env.DESAPEGA_PACKAGED = prevPackaged;
      if (prevLocalAppData === undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA = prevLocalAppData;
      if (prevLivePublishing === undefined) delete process.env.DESAPEGA_LIVE_PUBLISHING;
      else process.env.DESAPEGA_LIVE_PUBLISHING = prevLivePublishing;
    }

    const lockDir = path.join(dir, 'lock-test');
    const lock1 = acquireInstanceLock(lockDir);
    assert.equal(lock1.acquired, true);

    const lock2 = acquireInstanceLock(lockDir);
    assert.equal(lock2.acquired, false);
    assert.equal(lock2.pid, process.pid);

    releaseInstanceLock(lock1);
    const lock3 = acquireInstanceLock(lockDir);
    assert.equal(lock3.acquired, true);
    releaseInstanceLock(lock3);

    // Simula lock órfão de PID inexistente
    fs.writeFileSync(path.join(lockDir, 'desapega.lock'), JSON.stringify({ pid: 999999 }), 'utf8');
    const lock4 = acquireInstanceLock(lockDir);
    assert.equal(lock4.acquired, true);
    releaseInstanceLock(lock4);
  }));

test('security: criptografia DPAPI/fallback e redação de segredos', () =>
  withTempDir((dir) => {
    const secret = 'cookie=abc123; token=super-secreto';
    const enc = encryptSecret(secret, { dataDir: dir });
    assert.notEqual(enc, secret);
    assert.equal(decryptSecret(enc, { dataDir: dir }), secret);

    const encFallback = encryptSecret(secret, { dataDir: dir, forceFallback: true });
    assert.ok(encFallback.startsWith('local:v1:'));
    assert.equal(decryptSecret(encFallback, { dataDir: dir }), secret);

    const obj = { sessionId: 'xyz', cookies: [{ name: 'c_user', value: '123' }] };
    const encObj = encryptJson(obj, { dataDir: dir });
    assert.deepEqual(decryptJson(encObj, null, { dataDir: dir }), obj);

    const dirtyText = 'Authorization: Bearer my-secret-token-12345 key=sk-proj-1234567890abcdef desapega_session=deadbeef';
    const cleanText = redactSecrets(dirtyText);
    assert.doesNotMatch(cleanText, /my-secret-token-12345|sk-proj-1234567890abcdef|deadbeef/);

    const dirtyObj = { title: 'iPhone', apiKey: 'AIzaSyD12345678901234567890', nested: { password: '123' } };
    const cleanObj = redactSecrets(dirtyObj);
    assert.equal(cleanObj.title, 'iPhone');
    assert.equal(cleanObj.apiKey, '[REDACTED]');
    assert.equal(cleanObj.nested.password, '[REDACTED]');
  }));

test('store: migração v2, transações, contas, inbox com deduplicação, aprovações, evidências e whatsapp_auth', () =>
  withTempDir((dir) => {
    const store = new Store(dir);
    try {
      assert.ok(store.getSchemaVersion() >= 2);

      // Transação com rollback
      assert.throws(() => {
        store.transaction(() => {
          store.setSetting('tx.test', 'before-fail');
          throw new Error('erro simulado');
        });
      });
      assert.equal(store.getSetting('tx.test', null), null);

      // Contas com sessão criptografada
      const acc = store.upsertAccount({
        platform: 'olx',
        status: 'connected',
        accountLabel: 'Conta Principal',
        session: { cookies: [{ name: 'olx_sid', value: 'secret-cookie' }] },
        capabilities: { publish: true },
      });
      assert.equal(acc.hasSession, true);
      assert.deepEqual(store.getAccountSession('olx'), { cookies: [{ name: 'olx_sid', value: 'secret-cookie' }] });

      // Conversas e mensagens com deduplicação
      const prod = store.addProduct({ title: 'Notebook Dell i5', price: 2200, description: 'Bom estado' });
      const conv = store.upsertConversation({
        platform: 'olx',
        externalId: 'chat-001',
        productId: prod.id,
        buyerName: 'João',
      });
      const m1 = store.addMessage({
        conversationId: conv.id,
        externalId: 'msg-1',
        direction: 'inbound',
        sender: 'João',
        body: 'Aceita R$ 2.000?',
        isOffer: true,
        offerAmount: 200000,
      });
      const m1Dup = store.addMessage({
        conversationId: conv.id,
        externalId: 'msg-1',
        direction: 'inbound',
        sender: 'João',
        body: 'Aceita R$ 2.000?',
      });
      assert.equal(m1.inserted, true);
      assert.equal(m1Dup.inserted, false);
      assert.equal(store.listMessages(conv.id).length, 1);

      // Aprovações
      const app = store.createApproval({
        type: 'discount',
        productId: prod.id,
        conversationId: conv.id,
        summary: 'Desconto para R$ 2.000',
        requestedVia: 'whatsapp',
      });
      assert.equal(app.status, 'pending');
      const resolved = store.resolveApproval(app.id, { status: 'approved', decisionNote: 'Pode fechar' });
      assert.equal(resolved.status, 'approved');

      // Evidências com redação automática
      const ev = store.recordEvidence({
        entityType: 'job',
        entityId: 'j1',
        action: 'publish',
        status: 'ok',
        details: { token: 'secreto-123', info: 'ok' },
      });
      assert.equal(ev.details.token, '[REDACTED]');

      // WhatsApp auth DPAPI
      store.setWhatsappAuth('creds', { noiseKey: 'abc', advSecretKey: 'xyz' });
      assert.deepEqual(store.getWhatsappAuth('creds'), { noiseKey: 'abc', advSecretKey: 'xyz' });
    } finally {
      store.close();
    }
  }));

test('diagnostics: retorna status estruturado e executa autoteste real', async () => {
  await withTempDir(async (dir) => {
    const cfg = createConfig({ dataDir: dir });
    const store = new Store(dir);
    try {
      const report = await runDiagnostics({ config: cfg, store, skipNetwork: true });
      assert.ok(['pronto', 'homologacao_real', 'indisponivel'].includes(report.status));
      assert.equal(report.selfTest.sqliteOk, true);
      assert.equal(report.selfTest.permissionsOk, true);
      assert.equal(report.selfTest.queueRecoveryOk, true);
      assert.ok(report.system.totalRamGb > 0);
      assert.ok(Array.isArray(report.checks));
    } finally {
      store.close();
    }
  });
});

test('backup: cria bundle SHA-256 sem vazar sessões e bloqueia restauração adulterada', () =>
  withTempDir((dir) => {
    const store = new Store(dir);
    try {
      const prod = store.addProduct({ title: 'Bicicleta Caloi Aro 29', price: 1100, description: 'Revisada' });
      store.upsertAccount({ platform: 'olx', status: 'connected', session: { cookie: 'SEGREDO_NAO_EXPORTAR' } });
      store.setWhatsappAuth('creds', { secret: 'WHATSAPP_SEGREDO' });

      const uploadsDir = path.join(dir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, '12345678-1234-1234-1234-123456789abc.png'), Buffer.from('89504e470d0a1a0a','hex'));

      const backupInfo = createBackup({ store, dataDir: dir });
      assert.equal(backupInfo.includesSessions, false);
      const rawContent = fs.readFileSync(backupInfo.filePath, 'utf8');
      assert.equal(rawContent.includes('SEGREDO_NAO_EXPORTAR'), false);
      assert.equal(rawContent.includes('WHATSAPP_SEGREDO'), false);

      // Limpa produto e restaura do backup
      store.db.prepare('DELETE FROM products').run();
      assert.equal(store.listProducts().length, 0);

      const restored = restoreBackup(backupInfo.filePath, { store, dataDir: dir });
      assert.equal(restored.restored, true);
      assert.equal(store.listProducts().length, 1);
      assert.equal(store.getProduct(prod.id).title, 'Bicicleta Caloi Aro 29');

      // Adultera o arquivo de backup e confirma bloqueio antes de sobrescrever
      const tampered = JSON.parse(rawContent);
      tampered.payload.products[0].title = 'Adulterado';
      const tamperedPath = path.join(dir, 'tampered.json');
      fs.writeFileSync(tamperedPath, JSON.stringify(tampered), 'utf8');

      assert.throws(() => restoreBackup(tamperedPath, { store, dataDir: dir }), /integridade|SHA-256/i);
      assert.equal(store.getProduct(prod.id).title, 'Bicicleta Caloi Aro 29');
    } finally {
      store.close();
    }
  }));

test('ai/router: protege PCs com pouca RAM e garante fallback determinístico', async () => {
  await withTempDir(async (dir) => {
    // PC com 4 GB de RAM nunca deve forçar Ollama/LM Studio
    const modeLowRam = selectAdaptiveMode({
      totalRamBytes: 4 * 1024 ** 3,
      preferredMode: 'ollama',
      ollamaAvailable: true,
    });
    assert.equal(modeLowRam, 'deterministic');

    const store = new Store(dir);
    try {
      const router = new AiRouter({ store, dataDir: dir });
      const status = await router.getStatus({ skipProbes: true });
      assert.equal(status.activeProvider, 'deterministic');

      const chatRes = await router.chat([{ role: 'user', content: 'Publica esse iPhone 13' }], { skipProbes: true });
      assert.equal(chatRes.provider, 'deterministic');
      assert.equal(chatRes.fallback, true);

      const jsonRes = await router.extractJson(
        'Publica esse iPhone 13 de 128 GB, R$ 1.900',
        { title: '', price: 0 },
        { skipProbes: true },
      );
      assert.equal(jsonRes.provider, 'deterministic');
      assert.equal(jsonRes.data.price, 1900);
    } finally {
      store.close();
    }
  });
});

test('worker: pausa/retomada persistente, recuperação pós-queda e anti-duplicidade em publish-listing', async () => {
  await withTempDir(async (dir) => {
    const store = new Store(dir);
    try {
      const prod = store.addProduct({ title: 'Monitor LG 27', price: 950, description: 'Full HD' });
      const j1 = store.addPrepareJob(prod.id, 'olx');

      // Simula job interrompido em 'running'
      store.claimNextJob();
      assert.equal(store.getJob(j1.id).status, 'running');

      // Synthetic authorized adapter; no external platform action.
      store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish']}});
      const worker = createWorker({
        store,
        config: { livePublishingEnabled: true },
      operationAuthorizationPolicy: (platform,operation) => ({allowed:platform==='olx'&&['publish','uploadPhotos','readInbox','verifyOperation','listListings','prepareForm'].includes(operation),mode:'synthetic-fixture'}),
        handlers: {
          checkExistingListing: async () => ({ verified:true, externalUrl: 'https://www.olx.com.br/item/999' }),
          publishListing: async () => {
            throw new Error('Não deveria publicar duplicado quando pré-checagem encontra anúncio!');
          },
          syncInbox: async () => ({ synced: 2, verified: true }),
        },
      });

      const recovered = worker.recoverOnStartup();
      assert.equal(recovered.length, 1);
      assert.equal(recovered[0].status, 'queued');

      worker.pause('Manutenção');
      assert.equal(await worker.processNext(), null);
      worker.resume();

      const prepRes = await worker.processNext();
      assert.equal(prepRes.job.status, 'prepared');

      // Testa pré-checagem anti-duplicidade em retry de publish-listing
      const pubJob = store.addJob({
        productId: prod.id,
        platform: 'olx',
        kind: 'publish-listing',
        payload: { approved: true, validatedAdapter: true, complianceApproved: true },
      });
      // Simula tentativa anterior interrompida (attempts = 1 -> na próxima claim será 2)
      store.db.prepare('UPDATE jobs SET attempts = 1 WHERE id = ?').run(pubJob.id);

      const pubRes = await worker.processNext();
      assert.equal(pubRes.deduplicated, true);
      assert.equal(pubRes.job.status, 'published');
      assert.equal(pubRes.listing.externalUrl, 'https://www.olx.com.br/item/999');

      // Testa sync-inbox
      store.addJob({ platform: 'olx', kind: 'sync-inbox' });
      const syncRes = await worker.processNext();
      assert.equal(syncRes.job.status, 'completed');
      assert.deepEqual(syncRes.result, { synced: 2, verified: true });
    } finally {
      store.close();
    }
  });
});
