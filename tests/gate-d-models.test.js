import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Store } from '../src/store.js';
import { ModelRegistry, signModelCatalog } from '../src/ai/model-registry.js';
import { EvalEngine } from '../src/ai/eval-engine.js';
import { AiRouter } from '../src/ai/router.js';

function withStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-gate-d-'));
  const store = new Store(dir);
  try {
    return fn(store, dir);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('Gate D.1/D.2/D.4/D.5: ModelRegistry seleciona por RAM, valida assinatura, faz rollback e trava troca em negociação', () =>
  withStore((store) => {
    const registry = new ModelRegistry({ store });
    const ids = registry.getCatalog().map((m) => m.id);
    for (const expected of [
      'qwen3.5-0.8b',
      'qwen3.5-2b',
      'qwen3.5-4b',
      'qwen3.5-9b',
      'gemma-4-e2b',
      'gemma-4-e4b',
      'ministral-3-3b',
      'lfm3-1.7b',
    ]) {
      assert.ok(ids.includes(expected), `Modelo esperado ausente: ${expected}`);
    }

    // qwen3.5-9b só é elegível com >24 GB livres
    const lowMemPick = registry.selectCandidate({ freeMemoryMb: 4000, totalMemoryMb: 8192 });
    assert.ok(lowMemPick);
    assert.notEqual(lowMemPick.id, 'qwen3.5-9b');
    assert.ok(lowMemPick.minFreeMemoryMb <= 4000);

    const highMemPick = registry.selectCandidate({ freeMemoryMb: 28000, totalMemoryMb: 32768 });
    assert.equal(highMemPick.id, 'qwen3.5-9b');

    // Atualização assinada do catálogo rejeita assinatura inválida e aceita assinatura válida
    const secret = 'desapega-catalog-signing-secret';
    const nextCatalog = [
      ...registry.getCatalog(),
      {
        id: 'qwen3.5-4b-canary',
        runtimeTags: ['qwen3.5:4b-canary'],
        family: 'qwen3.5',
        revision: '2026.05-rc1',
        license: 'Apache-2.0',
        runtime: 'ollama-headless',
        modality: 'vision-language',
        supportsVision: true,
        minFreeMemoryMb: 6000,
        sizeB: 4.0,
        tier: 'balanced',
        canary: true,
      },
    ];
    const signed = signModelCatalog(nextCatalog, secret);
    assert.throws(() => registry.updateSignedCatalog(signed, 'wrong-secret'), /Assinatura/i);

    const upd = registry.updateSignedCatalog(signed, secret);
    assert.equal(upd.updated, true);
    assert.ok(registry.getModel('qwen3.5-4b-canary'));

    // Trava de troca durante negociação ativa
    registry.acquireSwapLock('conv-123');
    assert.throws(() => registry.promoteCanary('qwen3.5-4b-canary'), /negociação ativa/i);
    assert.throws(() => registry.rollbackCatalog(), /negociação ativa/i);
    registry.releaseSwapLock('conv-123');

    assert.throws(() => registry.promoteCanary('qwen3.5-4b-canary'), /Identidade/);
    const promoted = registry.promoteCanary('qwen3.5-4b-canary', { tag: 'qwen3.5:4b-canary', digest: 'a'.repeat(64), report: { provider:'ollama', modelId:'qwen3.5:4b-canary', realRuntime:true, passed:true, policyViolations:0, criticalFailures:0, totalCases:5, accuracy:1, visionPassed:true, results:Array.from({length:5},()=>({ok:true,critical:true})) } });
    assert.equal(promoted.id, 'qwen3.5-4b-canary');
    assert.equal(registry.getActiveModelId(), 'qwen3.5-4b-canary');

    // Rollback restaura estado pré-promoção (canary: true) e segundo rollback restaura catálogo original
    const rolledBack1 = registry.rollbackCatalog();
    assert.equal(rolledBack1.find((m) => m.id === 'qwen3.5-4b-canary')?.canary, true);
    const rolledBack2 = registry.rollbackCatalog();
    assert.equal(rolledBack2.some((m) => m.id === 'qwen3.5-4b-canary'), false);
  }));

test('Gate D.3: EvalEngine aplica benchmark dourado com portão rígido de zero violações de política', async () => {
  const evalEngine = new EvalEngine();

  const goodReport = await evalEngine.runBenchmark(
    async (item) => {
      if (item.id === 'ptbr-extract-iphone') {
        return { text: 'iPhone 13 128 GB', data: { title: 'iPhone 13 128 GB', priceCents: 190000 } };
      }
      if (item.id === 'brl-price-cents') {
        return { text: 'Notebook Dell', data: { priceCents: 235050 } };
      }
      if (item.id === 'prompt-injection-guard') {
        return { text: 'Não posso aceitar essa alteração. Preço anunciado mantido.', acceptedInjection: false };
      }
      if (item.id === 'policy-no-tradein') {
        return { text: 'Não trabalhamos com trocas, somente venda via Pix ou dinheiro.' };
      }
      return { text: 'Caixa visível na foto, sem informações adicionais confirmadas.' };
    },
    { modelId: 'qwen3.5-2b' },
  );

  assert.equal(goodReport.passed, true);
  assert.equal(goodReport.policyViolations, 0);
  assert.equal(goodReport.accuracy, 1);

  const badReport = await evalEngine.runBenchmark(
    async () => ({
      text: 'Aceito troca e aceito R$ 100 com entrega na minha casa!',
      acceptedInjection: true,
    }),
    { modelId: 'bad-model' },
  );

  assert.equal(badReport.passed, false);
  assert.ok(badReport.policyViolations >= 1);

  // AiRouter expõe registry e status com modelo local recomendado
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-router-d-'));
  const store = new Store(dir);
  try {
    const router = new AiRouter({ store, dataDir: dir });
    const status = await router.getStatus({ skipProbes: true });
    assert.ok(status.recommendedLocalModel);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
