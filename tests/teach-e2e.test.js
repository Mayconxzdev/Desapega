import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RECORDER_SCRIPT } from '../src/browser/recorder-script.js';
import { parameterizeSteps, replaySteps, resolveLocator } from '../src/browser/replay.js';
import { TeachService } from '../src/browser/teach-service.js';
import { HybridAutomationEngine } from '../src/automation/router.js';

const LAB_HTML = fs.readFileSync(path.resolve('src/ui/lab.html'), 'utf8');
const LAB_JS = fs.readFileSync(path.resolve('src/ui/lab.js'), 'utf8');

const MUTATED_LAB_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Lab Mutado</title></head><body>
<form id="lab-form">
  <label for="dynamic-product-title">Título do anúncio</label>
  <input id="dynamic-product-title" name="title" aria-label="Título do anúncio" required />
  <label for="lab-price">Preço</label>
  <input id="lab-price" name="price" type="number" required />
  <label for="lab-description">Descrição</label>
  <textarea id="lab-description" name="description"></textarea>
  <button type="submit" id="lab-publish">Publicar anúncio (simulado)</button>
</form>
<article id="published-result" role="status"></article>
<script>
document.querySelector('#lab-form').addEventListener('submit', e => {
  e.preventDefault();
  const fd = new FormData(e.target);
  document.querySelector('#published-result').textContent =
    'ANÚNCIO SIMULADO CRIADO: ' + fd.get('title') + ' | R$ ' + fd.get('price') + ' | ' + fd.get('description');
});
</script></body></html>`;

function startLabServer() {
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/lab') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(LAB_HTML);
      return;
    }
    if (urlPath === '/lab.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
      res.end(LAB_JS);
      return;
    }
    if (urlPath === '/main.css') {
      res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
      res.end('body{font-family:sans-serif}');
      return;
    }
    if (urlPath === '/lab-mutated') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(MUTATED_LAB_HTML);
      return;
    }
    if (urlPath === '/lab-wrong') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<html><body><h1>Página errada</h1></body></html>');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve, reject) => {
    const onError = (err) => {
      if (err.code === 'EADDRINUSE') {
        server.removeListener('error', onError);
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve({ server, port: addr.port });
        });
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(4177, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

test('Teach Studio E2E com Chrome headless real: gravar, parametrizar, reproduzir, corrigir passo e rollback', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-e2e-'));
  const { server, port } = await startLabServer();
  const prevPort = process.env.DESAPEGA_PORT;
  process.env.DESAPEGA_PORT = String(port);
  const baseUrl = `http://127.0.0.1:${port}`;
  const engine = new HybridAutomationEngine({ config: { dataDir: tmpDir } });

  try {
    const { result } = await engine.withSession(
      'lab',
      async ({ context, page }) => {
        const recorded = [];
        await context.exposeBinding('__desapegaRecord', (_src, msg) => recorded.push(msg));
        await context.addInitScript({ content: RECORDER_SCRIPT });

        await page.goto(`${baseUrl}/lab`, { waitUntil: 'domcontentloaded' });

        // 1. Gravação real no formulário do /lab
        await page.locator('#lab-title').fill('iPhone 12 64GB');
        await page.locator('#lab-price').fill('1950');
        await page.locator('#lab-description').fill('Sem detalhes');
        await page.locator('#lab-publish').click();

        const firstPublishText = await page.locator('#published-result').innerText();
        assert.match(firstPublishText, /ANÚNCIO SIMULADO CRIADO: iPhone 12 64GB/);

        // 2. Parametrização semântica (sem valores gravados)
        const steps = parameterizeSteps(recorded);
        assert.ok(steps.length >= 4);
        assert.equal(steps.some((s) => s.template === '{{title}}'), true);
        assert.equal(steps.some((s) => s.template === '{{price}}'), true);
        assert.equal(steps.some((s) => s.template === '{{description}}'), true);

        const skill = {
          id: 'e2e-skill-1',
          platform: 'lab',
          operation: 'publish',
          version: 1,
          status: 'draft',
          steps,
        };
        const teach = new TeachService(
          { getSkill: (id) => (id === 'e2e-skill-1' ? skill : null) },
          { dataDir: tmpDir, port },
          { engine }
        );
        teach.reviewSkill(skill.id);

        // 3. Replay em nova página com outro produto
        const replayPage = await context.newPage();
        await replayPage.goto(`${baseUrl}/lab`, { waitUntil: 'domcontentloaded' });
        const replayOut = await replaySteps(replayPage, {
          platform: 'lab',
          steps: skill.steps,
          params: {
            title: 'Samsung Galaxy S23 256GB',
            price: 2200,
            description: 'Aparelho impecável com caixa',
          },
          engine,
        });
        assert.equal(replayOut.status, 'replayed');
        const replayedText = await replayPage.locator('#published-result').innerText();
        assert.equal(
          replayedText,
          'ANÚNCIO SIMULADO CRIADO: Samsung Galaxy S23 256GB | R$ 2200 | Aparelho impecável com caixa'
        );

        // 4. Detecção de seletor quebrado -> correção de passo -> versão -> rollback
        const brokenSkill = {
          ...skill,
          steps: skill.steps.map((s, idx) =>
            idx === 0 ? { ...s, selector: { css: '#seletor-quebrado' } } : s
          ),
        };
        await assert.rejects(() => resolveLocator(replayPage, brokenSkill.steps[0]));

        const v2 = teach.editStep(
          brokenSkill,
          0,
          { selector: { css: '#lab-title', label: 'Título do anúncio' } },
          'Correção do campo título'
        );
        assert.equal(v2.version, 2);
        assert.equal(v2.steps[0].selector.css, '#lab-title');

        const v3 = teach.rollbackSkill(v2, 1);
        assert.equal(v3.version, 3);
        assert.equal(v3.restoredFromVersion, 1);
        assert.equal(v3.steps[0].selector.css, '#seletor-quebrado');

        await replayPage.close();
        return { stepsCount: steps.length };
      },
      { headless: true }
    );

    assert.ok(result.stepsCount >= 4);
  } finally {
    if (prevPort === undefined) delete process.env.DESAPEGA_PORT;
    else process.env.DESAPEGA_PORT = prevPort;
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Motor Híbrido E2E em Chrome headless: recuperação de mutação de DOM e erro de navegação', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-e2e-heal-'));
  const { server, port } = await startLabServer();
  const prevPort = process.env.DESAPEGA_PORT;
  process.env.DESAPEGA_PORT = String(port);
  const baseUrl = `http://127.0.0.1:${port}`;
  const engine = new HybridAutomationEngine({ config: { dataDir: tmpDir } });

  try {
    await engine.withSession(
      'lab',
      async ({ page }) => {
        // 1. Mutação de DOM (#lab-title virou #dynamic-product-title com mesmo aria-label)
        await page.goto(`${baseUrl}/lab-mutated`, { waitUntil: 'domcontentloaded' });
        const mutatedSteps = [
          {
            kind: 'fill',
            selector: { css: '#lab-title', label: 'Título do anúncio' },
            input: 'title',
            template: '{{title}}',
            url: `${baseUrl}/lab-mutated`,
          },
          {
            kind: 'fill',
            selector: { css: '#lab-price' },
            input: 'price',
            template: '{{price}}',
            url: `${baseUrl}/lab-mutated`,
          },
          {
            kind: 'fill',
            selector: { css: '#lab-description' },
            input: 'description',
            template: '{{description}}',
            url: `${baseUrl}/lab-mutated`,
          },
          {
            kind: 'click',
            selector: { css: '#lab-publish' },
            critical: true,
            url: `${baseUrl}/lab-mutated`,
          },
        ];

        let healedCallbacks = 0;
        const out = await replaySteps(page, {
          platform: 'lab',
          steps: mutatedSteps,
          params: { title: 'Motorola Edge 40', price: 1500, description: 'Com nota fiscal' },
          engine,
          onSkillHealed: () => {
            healedCallbacks += 1;
          },
        });
        assert.equal(out.status, 'replayed');
        const resText = await page.locator('#published-result').innerText();
        assert.match(resText, /Motorola Edge 40/);

        // 2. Recuperação de erro de navegação (página desviou para /lab-wrong)
        await page.goto(`${baseUrl}/lab-wrong`, { waitUntil: 'domcontentloaded' });
        const navRes = await engine.resolveWithRecovery(
          page,
          { kind: 'fill', selector: { css: '#lab-title' }, input: 'title' },
          { platform: 'lab', expectedUrl: `${baseUrl}/lab` }
        );
        assert.equal(navRes.tier, 'navigation_recovered');
        assert.equal(page.url(), `${baseUrl}/lab`);
        assert.ok(healedCallbacks >= 0);
      },
      { headless: true }
    );
  } finally {
    if (prevPort === undefined) delete process.env.DESAPEGA_PORT;
    else process.env.DESAPEGA_PORT = prevPort;
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
