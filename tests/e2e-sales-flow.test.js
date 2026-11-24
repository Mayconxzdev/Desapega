import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import { appConfig } from '../src/config.js';
import { createApplication } from '../src/server.js';
import { createAdapter } from '../src/platforms/adapters.js';
import { SalesNlpProcessor } from '../src/sales/nlp.js';
import { NegotiationEngine } from '../src/sales/negotiation.js';
import { createWorker } from '../src/worker.js';

async function launchHeadlessBrowser() {
  for (const channel of ['msedge', 'chrome', undefined]) {
    try {
      return await chromium.launch({ ...(channel ? { channel } : {}), headless: true });
    } catch {
      // Tenta o próximo canal disponível.
    }
  }
  throw new Error('Nenhum navegador Playwright disponível para o teste E2E.');
}

test('E2E Phase 7: fluxo completo de venda (WhatsApp -> /lab Playwright -> Inbox -> Aprovação -> Pós-venda)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-e2e-sales-'));
  const app = createApplication(appConfig({ port: 0, dataDir: dir }));
  let browser = null;

  try {
    await app.listen();
    const actualPort = app.server.address().port;
    const { store } = app;

    // Simula WhatsApp conectado com número autorizado do vendedor
    const sentToSeller = [];
    const whatsappMock = {
      status: 'connected',
      authorizedSellerPhone: '5511999990000',
      async sendMessage(to, text) {
        sentToSeller.push({ to, text });
        return { ok: true, id: `wa-${sentToSeller.length}` };
      },
    };

    const negotiation = new NegotiationEngine({ store, whatsapp: whatsappMock });
    const nlp = new SalesNlpProcessor({ store });
    const labAdapter = createAdapter('lab', { store, dataDir: dir });

    // Registra habilidade revisada para publicar no /lab
    const teachRun = store.createTeachRun('lab', 'publish');
    const skill = store.finishTeachRun(teachRun.id, [
      { kind: 'fill', selector: { css: '#lab-title' }, input: 'title' },
      { kind: 'fill', selector: { css: '#lab-price' }, input: 'price' },
      { kind: 'fill', selector: { css: '#lab-description' }, input: 'description' },
      { kind: 'click', selector: { css: '#lab-publish' }, critical: true },
    ]);
    store.reviewSkill(skill.id);

    browser = await launchHeadlessBrowser();
    const context = await browser.newContext();
    const page = await context.newPage();
    // Encaminha http://127.0.0.1:4177/* para a porta efêmera do servidor de teste, evitando conflito de porta em testes paralelos
    await page.route('http://127.0.0.1:4177/**', async (route) => {
      const targetUrl = route.request().url().replace('127.0.0.1:4177', `127.0.0.1:${actualPort}`);
      const res = await fetch(targetUrl);
      const body = Buffer.from(await res.arrayBuffer());
      await route.fulfill({
        status: res.status,
        contentType: res.headers.get('content-type') || 'text/html; charset=utf-8',
        body,
      });
    });
    await page.goto('http://127.0.0.1:4177/lab', { waitUntil: 'domcontentloaded' });

    const worker = createWorker({
      store,
      config: { livePublishingEnabled: true },
      adapters: { lab: labAdapter },
      negotiation,
      whatsapp: whatsappMock,
      getPage: async () => page,
    });

    // 1) Vendedor envia fotos + comando via WhatsApp
    const photoRes = await nlp.handleSellerMessage({
      senderKey: 'seller-1',
      text: '',
      media: [{ id: 'img-1', url: '/uploads/iphone13.png' }],
    });
    assert.equal(photoRes.action, 'photos_buffered');

    const cmdRes = await nlp.handleSellerMessage({
      senderKey: 'seller-1',
      text: 'Publica esse iPhone 13 de 128 GB, bateria 85%, R$ 1.900.',
    });
    assert.equal(cmdRes.ok, true);
    assert.equal(cmdRes.action, 'product_queued');
    const product = cmdRes.product;
    assert.equal(product.priceCents, 190000);
    assert.deepEqual(product.photos, ['/uploads/iphone13.png']);

    // Enfileira prepare-listing e publish-listing no /lab
    store.addJob({ productId: product.id, platform: 'lab', kind: 'prepare-listing' });
    store.addJob({ productId: product.id, platform: 'lab', kind: 'publish-listing', payload: { skillId: skill.id } });

    const prepAndPub = await worker.processAll(10);
    const labPub = prepAndPub.find((r) => r.job.kind === 'publish-listing' && r.job.platform === 'lab');
    assert.ok(labPub);
    assert.equal(labPub.job.status, 'published', labPub.job.error || 'publish failed');
    assert.equal(labPub.listing.status, 'published');

    // 2) Verifica anúncio publicado no DOM real do /lab
    const labResultText = await page.locator('#published-result').innerText();
    assert.match(labResultText, /iPhone 13/i);
    assert.match(labResultText, /1900/);
    assert.ok(sentToSeller.some((m) => m.text.includes('Anúncio publicado em lab')));

    // 3) Simula caixa de entrada / chat de comprador na página /lab
    await page.evaluate(() => {
      const box = document.createElement('section');
      box.id = 'lab-inbox';
      box.innerHTML = `
        <div class="lab-thread" data-thread-id="lab-chat-1">Aceita troca em outro aparelho?</div>
        <div class="messages-list"></div>
        <input id="lab-message-input" type="text" />
        <button id="lab-message-send" type="button">Enviar</button>
      `;
      document.body.appendChild(box);
      const input = box.querySelector('#lab-message-input');
      const list = box.querySelector('.messages-list');
      box.querySelector('#lab-message-send').addEventListener('click', () => {
        const item = document.createElement('div');
        item.className = 'lab-message';
        item.textContent = input.value;
        list.appendChild(item);
        input.value = '';
      });
    });

    // sync-inbox lê o /lab -> NegotiationEngine gera resposta -> enfileira reply-buyer -> envia e verifica no DOM
    store.addJob({ productId: product.id, platform: 'lab', kind: 'sync-inbox' });
    const inboxResults = await worker.processAll(5);
    assert.equal(inboxResults.length, 2, JSON.stringify(inboxResults)); // sync-inbox + reply-buyer
    assert.equal(inboxResults[0].job.kind, 'sync-inbox');
    assert.equal(inboxResults[0].job.status, 'completed');
    assert.equal(inboxResults[1].job.kind, 'reply-buyer');
    assert.equal(inboxResults[1].job.status, 'completed');
    assert.equal(inboxResults[1].result.verified, true);

    const sentDomMsg = await page.locator('.lab-message').last().innerText();
    assert.match(sentDomMsg, /não aceit(?:o|amos) trocas/i);

    // 4) Comprador envia oferta de desconto R$ 1.800 -> escala aprovação ao vendedor -> vendedor aprova -> envia aceite -> marca vendido
    const offerRes = await negotiation.processIncomingBuyerMessage({
      platform: 'lab',
      conversationExternalId: 'lab-chat-1',
      messageExternalId: 'lab-msg-offer-1',
      productId: product.id,
      listingId: labPub.listing.id,
      buyerName: 'Maria',
      text: 'Fecha por R$ 1.800 no Pix?',
    });
    assert.ok(offerRes.approval);
    assert.equal(offerRes.approval.status, 'pending');
    assert.ok(sentToSeller.some((m) => m.text.includes('Nova proposta:')));

    const approvalCmd = await nlp.handleSellerMessage({
      senderKey: 'seller-1',
      text: 'Pode aceitar 1.800',
    });
    assert.equal(approvalCmd.ok, true);
    assert.equal(approvalCmd.action, 'offer_approved');
    assert.equal(store.getApproval(offerRes.approval.id).status, 'approved');

    // Fixture visual de disponibilidade, com alvo explícito e verificação real de DOM.
    await page.evaluate((id) => {
      const listing=document.createElement('section');
      listing.dataset.listingId=id;
      listing.dataset.availability='active';
      const sold=document.createElement('button');
      sold.dataset.setAvailability='sold';
      sold.textContent='Marcar vendido (laboratório)';
      sold.addEventListener('click',()=>{listing.dataset.availability='sold';});
      listing.appendChild(sold);document.body.appendChild(listing);
    },labPub.listing.id);
    // Envia aceite ao comprador e atualiza anúncio para vendido
    store.addJob({
      productId: product.id,
      platform: 'lab',
      kind: 'reply-buyer',
      payload: { threadId: 'lab-chat-1', text: 'Proposta de R$ 1.800,00 aceita! Vamos combinar o local público.' },
    });
    store.addJob({
      productId: product.id,
      platform: 'lab',
      kind: 'update-listing',
      payload: { listingId: labPub.listing.id, availability: 'sold' },
    });

    const closingResults = await worker.processAll(5);
    assert.ok(closingResults.length >= 2);
    assert.ok(closingResults.some((r) => r.job.kind === 'reply-buyer' && r.job.status === 'completed'));
    assert.ok(closingResults.some((r) => r.job.kind === 'update-listing' && r.job.status === 'completed'));
    assert.equal(store.getListing(labPub.listing.id).status, 'sold');
    assert.equal(await page.locator(`[data-listing-id="${labPub.listing.id}"]`).getAttribute('data-availability'),'sold');
  } finally {
    if (browser) await browser.close();
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
