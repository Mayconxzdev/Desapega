import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import { ModelRegistry } from '../src/ai/model-registry.js';
import { CapabilityRegistry, registerBuiltinCapabilities } from '../src/automation/capability-registry.js';
import {
  locateWithAdaptiveSignature,
  loadDomSignatures,
  scoreCandidate,
} from '../src/automation/adaptive-selector.js';
import { CAPABILITIES } from '../src/automation/router.js';

test('ModelRegistry expõe modelos leves (qwen3-1.7b, qwen3-vl-2b, phi4-mini) com seleção por RAM e visão', () => {
  const registry = new ModelRegistry();
  const ids = registry.getCatalog().map((m) => m.id);
  assert.ok(ids.includes('qwen3-1.7b'));
  assert.ok(ids.includes('qwen3-vl-2b'));
  assert.ok(ids.includes('phi4-mini'));

  const edgePick = registry.selectCandidate({ freeMemoryMb: 2200, totalMemoryMb: 4096, requireVision: false });
  assert.equal(edgePick.id, 'qwen3-1.7b');

  const compactVisionPick = registry.selectCandidate({ freeMemoryMb: 2900, totalMemoryMb: 8192, requireVision: true });
  assert.equal(compactVisionPick.id, 'qwen3-vl-2b');

  const jsonPrecisionPick = registry.selectCandidate({ freeMemoryMb: 3900, totalMemoryMb: 8192, requireVision: false });
  assert.equal(jsonPrecisionPick.id, 'phi4-mini');
});

test('CapabilityRegistry registra adaptive-dom-signature e CAPABILITIES expõe adaptiveSignature', () => {
  assert.equal(CAPABILITIES.adaptiveSignature, 'integrated-dom-signature-observer');
  const reg = registerBuiltinCapabilities(new CapabilityRegistry());
  const cap = reg.get('adaptive-dom-signature');
  assert.ok(cap);
  assert.equal(cap.dependencyGroup, 'chromium-dom');
  assert.equal(cap.qualificationScope, 'fixture');
  assert.deepEqual(cap.modes, ['observe', 'verify']);
});

test('adaptive-dom-signature recupera campo renomeado em Chromium real, persiste assinatura e bloqueia termos sensíveis', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-adaptive-sig-'));
  const browser = await chromium.launch({ headless: true });
  t.after(async () => {
    await browser.close().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const page = await browser.newPage();
  await page.route('https://www.olx.com.br/anunciar', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><body>
        <form>
          <div>
            <span>Valor pedido do aparelho</span>
            <input id="campo-val-x99" name="ad_amount_v2" placeholder="Digite o valor em reais" />
          </div>
          <div>
            <span>Turbinar anúncio (plano pago)</span>
            <input id="boost-paid" name="turbinar" placeholder="Valor do plano pago" />
          </div>
          <div>
            <span>Chave Pix</span>
            <input id="pix-key" name="pix" placeholder="Sua chave Pix" />
          </div>
        </form>
      </body></html>`,
    }),
  );
  await page.goto('https://www.olx.com.br/anunciar', { waitUntil: 'domcontentloaded' });

  // 1. Campo de preço renomeado é encontrado sem IA e assinatura é persistida
  const found = await locateWithAdaptiveSignature(
    page,
    { kind: 'fill', input: 'price', selector: { label: 'Preço' } },
    { platform: 'olx', dataDir: tmpDir },
  );
  assert.ok(found);
  assert.equal(found.source, 'adaptive_dom_signature');
  assert.equal(found.descriptor.css, '#campo-val-x99');
  const sigs = loadDomSignatures(tmpDir);
  assert.ok(Object.keys(sigs).some((k) => k.startsWith('olx:default:price')));

  // 2. Passo crítico é bloqueado
  const blockedCritical = await locateWithAdaptiveSignature(
    page,
    { kind: 'fill', input: 'price', critical: true, selector: { label: 'Preço' } },
    { platform: 'olx', dataDir: tmpDir },
  );
  assert.equal(blockedCritical, null);

  // 3. Termos sensíveis/pagos recebem score -1
  assert.equal(scoreCandidate({ id: 'boost-paid', name: 'turbinar', placeholder: 'Valor do plano pago', tag: 'input' }, null, ['Valor']), -1);
  assert.equal(scoreCandidate({ id: 'pix-key', name: 'pix', placeholder: 'Sua chave Pix', tag: 'input' }, null, ['Pix']), -1);
});
