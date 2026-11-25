import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { HybridAutomationEngine } from '../src/automation/router.js';
import {
  BrowserCapabilityManager,
  FAILURE_REASONS,
  classifyBrowserFailure,
} from '../src/automation/browser-manager.js';
import { parameterizeSteps, replaySteps } from '../src/browser/replay.js';
import { TeachService } from '../src/browser/teach-service.js';
import { CONNECT_STATES, createAdapter, labAdapter } from '../src/platforms/adapters.js';
import * as security from '../src/security.js';

function makeTempDir(prefix = 'desapega-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('HybridAutomationEngine prefere chrome/msedge e faz fallback para chromium embutido', async () => {
  const dir = makeTempDir();
  const attemptedChannels = [];
  const fakeContext = {
    pages: () => [],
    newPage: async () => ({}),
    close: async () => {},
  };

  const engine = new HybridAutomationEngine({
    config: { dataDir: dir },
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async (_profileDir, opts) => {
          attemptedChannels.push(opts.channel ?? 'chromium');
          if (opts.channel === 'chrome' || opts.channel === 'msedge') {
            throw new Error(`Canal ${opts.channel} indisponível`);
          }
          return fakeContext;
        },
      },
    }),
  });

  const { channel, context } = await engine.launchPersistentContext('olx');
  try {
    assert.deepEqual(attemptedChannels, ['chrome', 'msedge', 'chromium']);
    assert.equal(channel, 'chromium');
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HybridAutomationEngine integra context.tracing e captura evidências em falha', async () => {
  const dir = makeTempDir();
  const traceCalls = [];
  const fakePage = {
    url: () => 'http://127.0.0.1:4177/lab',
    bringToFront: async () => {},
    screenshot: async ({ path: p }) => {
      fs.writeFileSync(p, 'fake-png');
    },
  };
  const fakeContext = {
    pages: () => [fakePage],
    tracing: {
      start: async (opts) => traceCalls.push(['start', opts]),
      stop: async (opts) => {
        traceCalls.push(['stop', opts]);
        if (opts?.path) fs.writeFileSync(opts.path, 'fake-zip');
      },
    },
    close: async () => {},
  };

  const engine = new HybridAutomationEngine({
    config: { dataDir: dir },
    evidenceDir: path.join(dir, 'evidence'),
  });

  await assert.rejects(
    () =>
      engine.withSession(
        'lab',
        async ({ page }) => {
          assert.ok(engine.getActiveLease('lab'));
          assert.equal(engine.lock.busy('lab'), true);
          assert.equal(page, fakePage);
          throw new Error('Falha simulada no fluxo');
        },
        { context: fakeContext, closeOnFinish: false }
      ),
    (err) => {
      assert.match(err.message, /Falha simulada/);
      assert.ok(err.evidence?.tracePath);
      assert.ok(err.evidence?.screenshotPath);
      assert.equal(fs.existsSync(err.evidence.tracePath), true);
      assert.equal(fs.existsSync(err.evidence.screenshotPath), true);
      return true;
    }
  );

  assert.equal(engine.lock.busy('lab'), false);
  assert.equal(engine.getActiveLease('lab'), null);
  assert.equal(traceCalls[0][0], 'start');
  assert.equal(traceCalls[1][0], 'stop');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('HybridAutomationEngine aciona aiRouter apenas quando seletores determinísticos falham e faz cache', async () => {
  let aiCalls = 0;
  const engine = new HybridAutomationEngine({
    aiRouter: {
      suggestSelector: async ({ snapshot, screenshotBase64 }) => {
        aiCalls += 1;
        assert.ok(snapshot);
        assert.ok(screenshotBase64);
        return { selector: { css: '#healed-btn' }, confidence: 0.95 };
      },
    },
  });

  const stepOk = { kind: 'click', selector: { css: '#deterministic-btn' } };
  const stepBroken = { kind: 'fill', selector: { css: '#old-btn' } };

  const page = {
    url: () => 'http://127.0.0.1:4177/lab',
    accessibility: { snapshot: async () => ({ role: 'WebArea', children: [] }) },
    screenshot: async () => Buffer.from('png'),
    locator: (css) => ({
      count: async () => (css === '#deterministic-btn' || css === '#healed-btn' ? 1 : 0),
    }),
  };

  // Clique determinístico não aciona IA
  const r1 = await engine.resolveWithRecovery(page, stepOk, { platform: 'lab' });
  assert.equal(r1.usedAi, false);
  assert.equal(aiCalls, 0);

  // Clique quebrado aciona IA uma vez e faz cache em stepBroken.healedSelector
  const r2 = await engine.resolveWithRecovery(page, stepBroken, { platform: 'lab' });
  assert.equal(r2.usedAi, true);
  assert.equal(r2.healed, true);
  assert.equal(aiCalls, 1);
  assert.deepEqual(stepBroken.healedSelector, { css: '#healed-btn' });

  // Próxima execução usa o seletor em cache sem chamar IA
  const r3 = await engine.resolveWithRecovery(page, stepBroken, { platform: 'lab' });
  assert.equal(r3.usedAi, false);
  assert.equal(r3.source, 'cached_healed');
  assert.equal(aiCalls, 1);
  await assert.rejects(engine.resolveWithRecovery(page, {kind:'click', critical:true, selector:{css:'#old-btn'}}, {platform:'lab'}), /segurança/);
  assert.equal(aiCalls, 1);
});

test('Teach Studio parametriza templates, executa dry-run, edita passo e faz rollback de versão', async () => {
  const rawSteps = [
    { kind: 'fill', selector: { css: '#t', label: 'Título do anúncio', x: 100, y: 200 } },
    { kind: 'fill', selector: { css: '#p', label: 'Preço' } },
    { kind: 'fill', selector: { css: '#pwd', label: 'Senha da conta' } },
    { kind: 'click', selector: { css: '#pub', name: 'Publicar' }, critical: true },
  ];

  const parameterized = parameterizeSteps(rawSteps);
  assert.equal(parameterized.length, 3); // senha removida
  assert.equal(parameterized[0].template, '{{title}}');
  assert.equal(parameterized[0].selector.x, undefined);
  assert.equal(parameterized[1].template, '{{price}}');

  const skill = {
    id: 'skill-1',
    platform: 'lab',
    operation: 'publish',
    version: 1,
    status: 'draft',
    steps: parameterized,
  };

  const teach = new TeachService(
    { getSkill: (id) => (id === 'skill-1' ? skill : null) },
    { dataDir: makeTempDir() }
  );

  teach.reviewSkill(skill.id);
  assert.equal(skill.status, 'reviewed');

  const browser = await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<label for="t">Título do anúncio</label><input id="t"><label for="p">Preço</label><input id="p"><button id="pub">Publicar</button>'}));
    await page.goto('http://127.0.0.1:4177/lab');
    const dry=await teach.testSkill(skill,{title:'Moto G84 256GB',price:1100},{page,dryRun:true});
    assert.equal(dry.status,'dry_run_ok');
    assert.equal(await page.locator('#t').inputValue(),'');
    assert.equal(await page.locator('#p').inputValue(),'');
  } finally { await browser.close(); }

  // Edita um único passo -> cria v2
  const v2 = teach.editStep(skill, 0, { selector: { css: '#title-v2' } }, 'Ajuste de seletor');
  assert.equal(v2.version, 2);
  assert.equal(v2.steps[0].selector.css, '#title-v2');

  // Rollback para v1 -> cria v3 com os passos originais da v1
  const v3 = teach.rollbackSkill(v2, 1);
  assert.equal(v3.version, 3);
  assert.equal(v3.restoredFromVersion, 1);
  assert.equal(v3.steps[0].selector.css, '#t');
  assert.equal(teach.listVersions(v3).length, 3);
});

test('Adaptadores salvam sessão DPAPI, evitam duplicidade, respeitam CAPTCHA e verificam envio', async () => {
  const dir = makeTempDir();
  const statePath = path.join(dir, 'olx.state.enc');
  const fakeSecurity = {
    encrypt: async (plain) => `DPAPI:${Buffer.from(plain).toString('base64')}`,
    decrypt: async (cipher) => Buffer.from(cipher.replace('DPAPI:', ''), 'base64').toString('utf8'),
  };

  const olx = createAdapter('olx', { config: { dataDir: dir }, security: fakeSecurity });

  const authPage = {
    url: () => 'https://www.olx.com.br/perfil/meus-anuncios',
    goto: async () => {},
    title: async () => 'Meus Anúncios - OLX',
    locator: (sel) => ({
      count: async () => (sel.includes('captcha') || sel.includes('password') ? 0 : 1),
      innerText: async () => 'Meus anúncios ativos',
    }),
  };
  const authContext = {
    storageState: async () => ({ cookies: [{ name: 'olx_session', value: 'ok' }], origins: [] }),
  };

  const conn = await olx.connectAccount({
    page: authPage,
    context: authContext,
    storageStatePath: statePath,
    waitForAuth: async () => true,
  });
  assert.equal(conn.connected, true);
  assert.equal(conn.sellingAreaVerified, true);
  assert.equal(fs.readFileSync(statePath, 'utf8').startsWith('DPAPI:'), true);

  const session = await olx.checkSession({ storageStatePath: statePath, page: authPage });
  assert.equal(session.authenticated, true);
  assert.equal(session.hasSavedState, true);

  // Deduplicação antes de retry em publicação no lab
  const labPage = {
    url: () => 'http://127.0.0.1:4177/lab',
    title: async () => 'Lab',
    locator: (sel) => {
      if (sel.includes('listing')) {
        return {
          count: async () => 1,
          nth: () => ({
            getAttribute: async (attr) => (attr === 'data-listing-id' ? 'lab-42' : null),
            innerText: async () => 'iPhone 13 128GB',
          }),
        };
      }
      return { count: async () => 0, innerText: async () => '' };
    },
  };

  const dedup = await labAdapter.publish({
    page: labPage,
    product: { title: 'iPhone 13 128GB', priceCents: 250000, description: 'Perfeito', photos: [] },
    retryAfterFailure: true,
  });
  assert.equal(dedup.status, 'already_published');
  assert.equal(dedup.deduplicated, true);
  assert.equal(dedup.listingId, 'lab-42');

  // CAPTCHA muda para modo assistido e registra bloqueio
  const captchaPage = {
    url: () => 'https://www.facebook.com/checkpoint/',
    title: async () => 'Verificação de Segurança',
    locator: () => ({ count: async () => 1, innerText: async () => 'Verify you are human' }),
  };
  const fb = createAdapter('facebook', {
    // Synthetic challenge page: exercise challenge detection after permission check.
    operationAuthorizationPolicy: () => ({allowed:true,mode:'synthetic-fixture'}),
    policyConfig: {
      livePublishingEnabled: true,
      approved: true,
      validatedAdapter: true,
      complianceApproved: true,
    },
  });
  const blocked = await fb.publish({ page: captchaPage });
  assert.equal(blocked.status, 'assisted_required');
  assert.equal(blocked.blocked, true);
  assert.equal(fb.recordedBlocks.length, 1);

  // Envio de mensagem no lab exige confirmação pós-envio no DOM
  let sentText = '';
  const inboxPage = {
    url: () => 'http://127.0.0.1:4177/lab#inbox',
    title: async () => 'Inbox Lab',
    locator: (sel) => {
      if (sel.includes('captcha')) return { count: async () => 0 };
      if (sel === '#lab-message-input') {
        return { count: async () => 1, fill: async (txt) => (sentText = txt) };
      }
      if (sel === '#lab-message-send') {
        return { count: async () => 1, click: async () => {} };
      }
      if (sel === '.lab-message') {
        return {
          count: async () => 1,
          nth: () => ({ innerText: async () => sentText }),
        };
      }
      return { count: async () => 0, innerText: async () => '' };
    },
  };
  const msgResult = await labAdapter.sendMessage({
    page: inboxPage,
    threadId: 't1',
    text: 'Olá, disponível para retirada em local público!',
  });
  assert.equal(msgResult.status, 'sent');
  assert.equal(msgResult.verified, true);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Portões granulares por operação e roteamento por tipo de problema (modal/navegação/semântica)', async () => {
  // 1. Portão granular por plataforma e operação
  const olxPartial = createAdapter('olx', {
    homologatedOperations: { readInbox: true, publish: false },
  });
  assert.equal(olxPartial.capabilities().monitorInbox, false);
  assert.equal(olxPartial.capabilities().publishLive, false);

  const inboxPage = {
    url: () => 'https://www.olx.com.br/chat',
    locator: () => ({ count: async () => 0 }),
  };
  const inboxRes = await olxPartial.readInbox({ page: inboxPage, fallbackToAssisted:true });
  assert.equal(inboxRes.status, 'assisted_required');
  assert.match(inboxRes.reason,/scope chat|webhook público/i);
  assert.deepEqual(inboxRes.threads, []);

  const assistedPub = await olxPartial.publish({ page: inboxPage, fallbackToAssisted: true });
  assert.equal(assistedPub.status, 'assisted_required');
  assert.equal(assistedPub.operation, 'publish');

  // 2. Roteamento de problemas: modal_obstruction + semantic observation sem IA
  let aiCalled = 0;
  const engine = new HybridAutomationEngine({
    aiRouter: {
      suggestSelector: async () => {
        aiCalled += 1;
        return { selector: { css: '#fallback' } };
      },
    },
  });

  let modalClosed = false;
  const modalPage = {
    url: () => 'http://127.0.0.1:4177/lab',
    title: async () => 'Lab',
    getByLabel: () => ({ count: async () => 0 }),
    getByPlaceholder: () => ({ count: async () => 0 }),
    locator: (sel) => {
      if (sel.includes('role="dialog"') && sel.includes('button')) {
        return {
          count: async () => (modalClosed ? 0 : 1),
          click: async () => {
            modalClosed = true;
          },
        };
      }
      if (sel.includes('role="dialog"')) {
        return { count: async () => (modalClosed ? 0 : 1) };
      }
      if (sel === '#target-btn') {
        return { count: async () => (modalClosed ? 1 : 0) };
      }
      return { count: async () => 0, innerText: async () => '' };
    },
  };

  const resolvedAfterModal = await engine.resolveWithRecovery(
    modalPage,
    { kind: 'click', selector: { css: '#target-btn' } },
    { platform: 'lab' }
  );
  assert.equal(modalClosed, true);
  assert.equal(resolvedAfterModal.tier, 'modal_recovered');
  assert.equal(aiCalled, 0);

  // 3. Observação semântica resolve por label aproximado sem chamar IA
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try{
    const page=await browser.newPage();
    await page.setContent('<label for="new-title">Nome do aparelho</label><input id="new-title">');
    const stepSem={kind:'fill',selector:{css:'#broken',label:'Título'},input:'title'};
    const semRes=await engine.resolveWithRecovery(page,stepSem,{platform:'unknown'});
    assert.equal(semRes.tier,'semantic');
    assert.equal(semRes.usedAi,false);
    assert.equal(semRes.healed,true);
    assert.equal(await semRes.locator.getAttribute('id'),'new-title');
    assert.equal(aiCalled,0);
  }finally{await browser.close();}
});

test('checkSession(null), integração DPAPI real (security.js), BrowserCapabilityManager e diagnóstico DNS', async () => {
  const dir = makeTempDir();

  // 1. checkSession(null) não quebra com TypeError
  const olxNoSession = createAdapter('olx', { config: { dataDir: dir }, security });
  const emptyCheck = await olxNoSession.checkSession(null);
  assert.equal(emptyCheck.authenticated, false);
  assert.equal(emptyCheck.status, 'not_connected');

  // 2. Integração real com src/security.js (encryptSecret / decryptSecret via DPAPI)
  const statePath = path.join(dir, 'olx-real-dpapi.state.enc');
  const authPage = {
    url: () => 'https://www.olx.com.br/perfil/meus-anuncios',
    goto: async () => {},
    title: async () => 'Meus Anúncios',
    locator: (sel) => ({
      count: async () => (sel.includes('captcha') || sel.includes('password') ? 0 : 1),
      innerText: async () => 'Meus anúncios',
    }),
  };
  const authContext = {
    storageState: async () => ({ cookies: [{ name: 'sid', value: 'secret-123' }], origins: [] }),
  };

  const conn = await olxNoSession.connectAccount({
    page: authPage,
    context: authContext,
    storageStatePath: statePath,
    waitForAuth: async () => true,
  });
  assert.equal(conn.connected, true);
  assert.equal(conn.state, CONNECT_STATES.CONNECTED);
  const cipherOnDisk = fs.readFileSync(statePath, 'utf8');
  assert.equal(cipherOnDisk.includes('secret-123'), false);

  const verified = await olxNoSession.checkSession({ storageStatePath: statePath, page: authPage });
  assert.equal(verified.authenticated, true);
  assert.equal(verified.hasSavedState, true);

  // 3. BrowserCapabilityManager: classificação de falhas, cadeia de fallback e bloqueio simultâneo
  assert.equal(classifyBrowserFailure(new Error('net::ERR_NAME_NOT_RESOLVED')).code, FAILURE_REASONS.DNS_ERROR);
  assert.equal(classifyBrowserFailure(new Error('CAPTCHA checkpoint')).code, FAILURE_REASONS.PLATFORM_BLOCK);
  assert.equal(classifyBrowserFailure(new Error('EACCES: permission denied')).code, FAILURE_REASONS.PERMISSION_DENIED);

  const manager = new BrowserCapabilityManager({
    dataDir: dir,
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async () => ({ pages: () => [], close: async () => {} }),
      },
    }),
  });
  manager.validatedChannel = 'msedge';
  assert.deepEqual(manager.getFallbackChain(), ['msedge', 'chrome', null]);

  const { context: activeCtx } = await manager.launchPersistentContext('olx');
  await assert.rejects(() => manager.launchPersistentContext('olx'), /Já existe um navegador ativo/);
  await activeCtx.close();

  // 4. Diagnóstico de DNS (ERR_NAME_NOT_RESOLVED) em connectAccount + keepOpenOnRecoverable
  let closedCount = 0;
  const dnsEngine = new HybridAutomationEngine({
    config: { dataDir: dir },
    dnsLookup: async () => {
      const e = new Error('getaddrinfo ENOTFOUND www.facebook.com');
      e.code = 'ENOTFOUND';
      throw e;
    },
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async () => ({
          pages: () => [{ url: () => 'about:blank', bringToFront: async () => {} }],
          close: async () => {
            closedCount += 1;
          },
        }),
      },
    }),
  });

  const fbDns = createAdapter('facebook', { config: { dataDir: dir }, engine: dnsEngine, security });
  const dnsResult = await fbDns.connectAccount();
  assert.equal(dnsResult.connected, false);
  assert.equal(dnsResult.status, 'falha_recuperavel');
  assert.equal(dnsResult.reasonCode, FAILURE_REASONS.DNS_ERROR);
  assert.equal(dnsResult.externalImpediment, true);
  assert.equal(dnsResult.recoverable, true);
  assert.match(dnsResult.diagnosis, /DNS local\/rede não resolveu www\.facebook\.com/);

  // 5. keepOpenOnRecoverable mantém navegador aberto quando timeout de login ocorre
  const openEngine = new HybridAutomationEngine({
    config: { dataDir: dir },
    browserLoader: async () => ({
      chromium: {
        launchPersistentContext: async () => ({
          pages: () => [{ url: () => 'about:blank', bringToFront: async () => {} }],
          close: async () => {
            closedCount += 1;
          },
        }),
      },
    }),
  });
  await openEngine.withSession(
    'olx',
    async () => ({ connected: false, recoverable: true, status: 'auth_timeout' }),
    { keepOpenOnRecoverable: true }
  );
  assert.equal(closedCount, 0);
  await openEngine.closeSession('olx');
  assert.equal(closedCount, 1);

  fs.rmSync(dir, { recursive: true, force: true });
});
