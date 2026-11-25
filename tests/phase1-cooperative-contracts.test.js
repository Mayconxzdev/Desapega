import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import {
  NORMATIVE_FAILURE_CLASSES,
  classifyNormativeFailure,
  createCapabilityDescriptor,
  createTaskContext,
  createObservation,
  createProposal,
  createExecutionReceipt,
  validateExecutorContract,
} from '../src/contracts.js';
import { CapabilityRegistry, registerBuiltinCapabilities } from '../src/automation/capability-registry.js';
import { SharedObservationStore } from '../src/automation/observation-store.js';
import { RecoveryCoordinator } from '../src/automation/recovery-coordinator.js';

test('A01: contratos universais validam campos obrigatórios, limites e taxonomia normativa', () => {
  const cap = createCapabilityDescriptor({
    id: 'testing-library-dom',
    sdkVersion: '10.4.1',
    operations: ['prepareForm', 'publish'],
    modes: ['observe', 'verify'],
    dependencyGroup: 'chromium-dom',
    health: 'healthy',
    qualificationScope: 'fixture',
  });
  assert.equal(cap.id, 'testing-library-dom');
  assert.deepEqual(cap.modes, ['observe', 'verify']);

  const ctx = createTaskContext({
    resourceId: 'prod-1',
    platform: 'olx',
    objective: 'Localizar campo preço',
    allowedActions: ['observe'],
  });
  assert.equal(ctx.resourceVersion, 1);
  assert.equal(ctx.platform, 'olx');

  const obs = createObservation({
    producer: 'chromium-cdp',
    snapshotId: 'snap-1',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:2',
    confidenceEvidence: { token: 'secret_should_redact_1234567890' },
  });
  assert.equal(obs.snapshotId, 'snap-1');

  const proposal = createProposal({
    observationIds: [obs.id],
    snapshotId: 'snap-1',
    typedSteps: [{ kind: 'fill', input: 'price' }],
    expectedEffect: 'price_filled',
  });
  assert.equal(proposal.typedSteps.length, 1);

  const receipt = createExecutionReceipt({
    operationId: ctx.operationId,
    executor: 'playwright-deterministic',
    outcome: 'succeeded',
    commitState: 'verified',
    evidenceRefs: ['ev-1'],
  });
  assert.equal(receipt.commitState, 'verified');

  const validExec = validateExecutorContract({
    probe: async () => true,
    describe: () => cap,
    observe: async () => obs,
    cancel: () => {},
    dispose: async () => {},
  });
  assert.equal(validExec.valid, true);
  assert.deepEqual(validExec.modes, ['observe']);

  const invalidExec = validateExecutorContract({ observe: async () => null });
  assert.equal(invalidExec.valid, false);
  assert.ok(invalidExec.missing.includes('probe'));

  assert.equal(classifyNormativeFailure(Object.assign(new Error('conflito'), { code: 'OBSERVATION_CONFLICT' })), NORMATIVE_FAILURE_CLASSES.AMBIGUOUS);
  assert.equal(classifyNormativeFailure(Object.assign(new Error('drift'), { code: 'OBSERVATION_DRIFT' })), NORMATIVE_FAILURE_CLASSES.STALE_VERSION);
  assert.equal(classifyNormativeFailure(new Error('Target closed unexpectedly')), NORMATIVE_FAILURE_CLASSES.BROWSER_CRASH);
  assert.equal(classifyNormativeFailure(new Error('Captcha detectado')), NORMATIVE_FAILURE_CLASSES.AUTH_REQUIRED);
});

test('A03: CapabilityRegistry isola dependencyGroup degradado e ordena por evidência medida', () => {
  let nowMs = 1_000_000;
  const registry = registerBuiltinCapabilities(new CapabilityRegistry({
    clock: () => nowMs,
    groupFailureThreshold: 2,
    groupCooldownMs: 30_000,
  }));

  // Registra evidência real: testing-library-dom mais rápido e confiável que bounded-form-observer
  for (let i = 0; i < 4; i++) {
    registry.recordOutcome('testing-library-dom', { ok: true, latencyMs: 120 });
    registry.recordOutcome('bounded-form-observer', { ok: i < 2, latencyMs: 800 });
  }
  const ranked = registry.select({ operation: 'publish', mode: 'observe', requiredScope: 'fixture' });
  assert.equal(ranked[0].id, 'testing-library-dom');

  // Bulkhead: 2 falhas graves em chromium-cdp isolam todo o grupo chromium-cdp, preservando chromium-dom
  registry.recordOutcome('chromium-cdp', { ok: false, errorClass: 'browser_crash' });
  registry.recordOutcome('chromium-cdp', { ok: false, errorClass: 'browser_crash' });
  assert.equal(registry.isGroupHealthy('chromium-cdp'), false);
  assert.equal(registry.isGroupHealthy('chromium-dom'), true);

  const afterBulkhead = registry.select({ operation: 'publish', mode: 'observe', requiredScope: 'fixture' });
  assert.ok(afterBulkhead.every((c) => c.dependencyGroup !== 'chromium-cdp'));
  assert.ok(afterBulkhead.some((c) => c.id === 'testing-library-dom'));

  // Após cooldown, grupo volta a ficar elegível
  nowMs += 31_000;
  assert.equal(registry.isGroupHealthy('chromium-cdp'), true);
});

test('A02: SharedObservationStore corrobora consenso na mesma geração, detecta conflito e descarta geração obsoleta', () => {
  const store = new SharedObservationStore();
  store.setActiveSnapshot('op-1', 'snap-v1');

  const r1 = store.record('op-1', {
    producer: 'testing-library-dom',
    snapshotId: 'snap-v1',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:0',
  });
  const r2 = store.record('op-1', {
    producer: 'chromium-cdp',
    snapshotId: 'snap-v1',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:0',
  });
  assert.equal(r1.accepted, true);
  assert.equal(r2.accepted, true);

  const consensus = store.evaluateConsensus('op-1', 'snap-v1', 'price');
  assert.equal(consensus.status, 'corroborated');
  assert.deepEqual(consensus.producers.sort(), ['chromium-cdp', 'testing-library-dom']);

  // Avança geração: observação da geração anterior deve ser descartada (stale_version)
  store.setActiveSnapshot('op-1', 'snap-v2');
  const stale = store.record('op-1', {
    producer: 'bounded-form-observer',
    snapshotId: 'snap-v1',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:0',
  });
  assert.equal(stale.accepted, false);
  assert.equal(stale.reason, 'stale_version');

  // Conflito explícito na nova geração
  store.record('op-1', {
    producer: 'testing-library-dom',
    snapshotId: 'snap-v2',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:0',
  });
  store.record('op-1', {
    producer: 'chromium-cdp',
    snapshotId: 'snap-v2',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: 'HTML:0/BODY:1/INPUT:9',
  });
  const conflict = store.evaluateConsensus('op-1', 'snap-v2', 'price');
  assert.equal(conflict.status, 'conflict');

  // Rejeita segredo ou script em observação
  assert.throws(() => store.record('op-1', {
    producer: 'testing-library-dom',
    snapshotId: 'snap-v2',
    targetKind: 'fill',
    semanticRole: 'price',
    candidateRef: '<script>alert(1)</script>',
  }), /OBSERVATION_REJECTED|rejeitada/i);
});

test('A02/A03 (Chromium real): RecoveryCoordinator registra observações consensuais e cancela observadores em conflito', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <form>
        <label for="p1">Preço</label><input id="p1" name="price" type="text" />
        <label for="p2">Valor alternativo</label><input id="p2" name="alt_price" type="text" />
      </form>
    `);

    const observationStore = new SharedObservationStore();
    const capabilityRegistry = registerBuiltinCapabilities(new CapabilityRegistry());
    const coordinator = new RecoveryCoordinator();

    // 1. Corroboração consensual entre dois especialistas reais sobre o mesmo input no Chromium
    const opOk = 'op-chromium-ok';
    observationStore.setActiveSnapshot(opOk, 'snap-a');
    const resolved = await coordinator.resolve([
      {
        id: 'testing-library-dom',
        tier: 1,
        dependencyGroup: 'chromium-dom',
        resolve: async () => ({ locator: page.locator('#p1'), descriptor: { css: '#p1' } }),
      },
      {
        id: 'chromium-cdp',
        tier: 1,
        dependencyGroup: 'chromium-cdp',
        resolve: async () => ({ locator: page.locator('#p1'), descriptor: { css: '#p1' } }),
      },
    ], {
      platform: 'olx',
      kind: 'fill',
      semanticRole: 'price',
      operationId: opOk,
      snapshotId: 'snap-a',
      observationStore,
      capabilityRegistry,
      cooperative: true,
      identify: async (r) => await r.locator.evaluate((el) => el.id),
    });

    assert.ok(resolved);
    assert.deepEqual(resolved.contributors.sort(), ['chromium-cdp', 'testing-library-dom']);
    const consensus = observationStore.evaluateConsensus(opOk, 'snap-a', 'price');
    assert.equal(consensus.status, 'corroborated');

    // 2. Conflito entre dois especialistas deve sinalizar onConflict e retornar null (sem mutação)
    let conflictTriggered = false;
    const opConflict = 'op-chromium-conflict';
    observationStore.setActiveSnapshot(opConflict, 'snap-b');
    const conflicted = await coordinator.resolve([
      {
        id: 'testing-library-dom',
        tier: 1,
        dependencyGroup: 'chromium-dom',
        resolve: async () => ({ locator: page.locator('#p1'), descriptor: { css: '#p1' } }),
      },
      {
        id: 'chromium-cdp',
        tier: 1,
        dependencyGroup: 'chromium-cdp',
        resolve: async () => ({ locator: page.locator('#p2'), descriptor: { css: '#p2' } }),
      },
    ], {
      platform: 'olx',
      kind: 'fill',
      semanticRole: 'price',
      operationId: opConflict,
      snapshotId: 'snap-b',
      observationStore,
      capabilityRegistry,
      cooperative: true,
      identify: async (r) => await r.locator.evaluate((el) => el.id),
      onConflict: () => { conflictTriggered = true; },
    });

    assert.equal(conflicted, null);
    assert.equal(conflictTriggered, true);

    // 3. Erro fatal (SECURITY_CHALLENGE) em um observador cancela imediatamente o observador concorrente lento
    let slowAborted = false;
    await assert.rejects(() => coordinator.resolve([
      {
        id: 'testing-library-dom',
        tier: 1,
        dependencyGroup: 'chromium-dom',
        resolve: async () => { throw Object.assign(new Error('Captcha detectado'), { code: 'SECURITY_CHALLENGE' }); },
      },
      {
        id: 'chromium-cdp',
        tier: 1,
        dependencyGroup: 'chromium-cdp',
        resolve: async ({ signal }) => await new Promise((resolve) => {
          signal.addEventListener('abort', () => { slowAborted = true; resolve(null); }, { once: true });
        }),
      },
    ], {
      platform: 'olx',
      kind: 'fill',
      semanticRole: 'price',
      operationId: 'op-chromium-abort',
      snapshotId: 'snap-c',
      observationStore,
      capabilityRegistry,
      cooperative: true,
      identify: async (r) => await r.locator.evaluate((el) => el.id),
    }), /Captcha/i);
    assert.equal(slowAborted, true);
  } finally {
    await browser.close();
  }
});
