import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Store } from '../src/store.js';
import { SalesNlpProcessor } from '../src/sales/nlp.js';
import { NegotiationEngine } from '../src/sales/negotiation.js';
import { NotificationRuntime } from '../src/sales/notification-runtime.js';
import { SharedOperationalMemory } from '../src/automation/operational-memory.js';
import {
  confirmedFacts,
  commercialFactKey,
  recordCommercialFact,
} from '../src/sales/fact-runtime.js';

function createFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'desapega-commercial-mem-'));
  const store = new Store(dir);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const notifications = new NotificationRuntime({ store, whatsapp: null });
  const engine = new NegotiationEngine({ store, notifications });
  const nlp = new SalesNlpProcessor({ store, notifications });
  const memory = new SharedOperationalMemory({ store });
  return { store, notifications, engine, nlp, memory };
}

test('compartilhamento cross-platform OLX -> Facebook para o mesmo produto via memória comercial e evento FactConfirmed', async (t) => {
  const { store, engine, nlp, memory } = createFixture(t);
  const product = store.addProduct({
    title: 'iPhone 13 128GB',
    price: 2000,
    minPrice: 1800,
    description: 'Aparelho bem conservado',
  });

  // 1. Comprador na OLX pergunta sobre nota fiscal (ainda desconhecida)
  const olxQ = await engine.processIncomingBuyerMessage({
    platform: 'olx',
    conversationExternalId: 'olx-thread-1',
    messageExternalId: 'olx-msg-1',
    productId: product.id,
    buyerName: 'Comprador OLX',
    text: 'Tem nota fiscal?',
    enqueueReply: true,
  });
  assert.match(olxQ.reply, /confirmar se acompanha nota fiscal/i);
  assert.equal(
    store.listOutbox().filter((o) => o.idempotencyKey === `missing-fact:${product.id}:invoice`).length,
    1,
  );

  // 2. Vendedor confirma o fato uma única vez
  const sellerAns = await nlp.handleSellerMessage({
    senderKey: 'seller:self',
    messageId: 'seller-fact-1',
    isFromMe: true,
    text: `Tem nota fiscal #${product.id.slice(0, 8)}`,
  });
  assert.equal(sellerAns.action, 'fact_confirmed');

  // 3. Verifica persistência no domínio 'commercial' da SharedOperationalMemory vinculado a productId
  const memEntry = memory.get('commercial', commercialFactKey(product.id, 'invoice'), {
    productId: product.id,
  });
  assert.ok(memEntry);
  assert.equal(memEntry.domain, 'commercial');
  assert.equal(memEntry.productId, product.id);
  assert.equal(memEntry.data.factKey, 'invoice');
  assert.equal(memEntry.data.value, true);
  assert.deepEqual(memEntry.data.sourcePlatforms, ['olx']);

  // Verifica emissão do evento de domínio FactConfirmed
  const factEvents = store.listAudit(50).filter((a) => a.action === 'event.FactConfirmed');
  assert.equal(factEvents.length, 1);
  assert.equal(factEvents[0].details.resourceId, product.id);
  assert.equal(factEvents[0].details.payload.factKey, 'invoice');
  assert.equal(factEvents[0].details.payload.value, true);

  // Cancela outbox inicial para confirmar que nenhuma nova pergunta será criada ao vendedor
  assert.equal(
    store.listOutbox({ status: 'pending' }).filter((o) => o.idempotencyKey.startsWith('missing-fact:')).length,
    0,
  );

  // 4. Comprador diferente no Facebook Marketplace pergunta sobre o mesmo fato para o mesmo produto
  const fbQ = await engine.processIncomingBuyerMessage({
    platform: 'facebook',
    conversationExternalId: 'fb-thread-1',
    messageExternalId: 'fb-msg-1',
    productId: product.id,
    buyerName: 'Comprador FB',
    text: 'Vem com nota fiscal?',
    enqueueReply: true,
  });
  assert.equal(fbQ.reply, 'Sim, acompanha nota fiscal.');
  assert.ok(fbQ.replyJob);
  assert.equal(fbQ.replyJob.platform, 'facebook');
  assert.equal(fbQ.replyJob.payload.factKey, 'invoice');
  // Não pergunta novamente ao vendedor
  assert.equal(
    store.listOutbox().filter((o) => o.idempotencyKey === `missing-fact:${product.id}:invoice`).length,
    1,
  );

  // 5. Também recupera diretamente da memória comercial mesmo se o setting legado for limpo
  store.deleteSetting(`sales.facts.${product.id}`);
  assert.equal(confirmedFacts(store, product.id).invoice?.value, true);
  const fbQ2 = await engine.processIncomingBuyerMessage({
    platform: 'facebook',
    conversationExternalId: 'fb-thread-2',
    messageExternalId: 'fb-msg-2',
    productId: product.id,
    buyerName: 'Outro Comprador FB',
    text: 'Tem NF?',
    enqueueReply: true,
  });
  assert.equal(fbQ2.reply, 'Sim, acompanha nota fiscal.');
});

test('isolamento estrito entre Produto A e Produto B na memória comercial', async (t) => {
  const { store, engine, nlp, memory } = createFixture(t);
  const prodA = store.addProduct({
    title: 'Samsung S23 256GB',
    price: 2500,
    description: 'Aparelho seminovo',
  });
  const prodB = store.addProduct({
    title: 'Samsung S23 256GB Preto',
    price: 2400,
    description: 'Outro aparelho seminovo',
  });

  // Pergunta e confirma saúde da bateria apenas para o Produto A
  await engine.processIncomingBuyerMessage({
    platform: 'olx',
    conversationExternalId: 'olx-a',
    messageExternalId: 'msg-a1',
    productId: prodA.id,
    text: 'Qual a saúde da bateria?',
    enqueueReply: true,
  });
  const ansA = await nlp.handleSellerMessage({
    senderKey: 'seller:self',
    messageId: 'seller-bat-a',
    isFromMe: true,
    text: `bateria 92% #${prodA.id.slice(0, 8)}`,
  });
  assert.equal(ansA.action, 'fact_confirmed');

  // Memória comercial de A tem bateria=92; memória comercial de B está vazia
  assert.equal(memory.list('commercial', { productId: prodA.id }).length, 1);
  assert.equal(memory.list('commercial', { productId: prodB.id }).length, 0);
  assert.equal(confirmedFacts(store, prodB.id).battery, undefined);

  // Comprador no Facebook perguntando bateria do Produto B NÃO recebe o 92% do Produto A
  const fbB = await engine.processIncomingBuyerMessage({
    platform: 'facebook',
    conversationExternalId: 'fb-b',
    messageExternalId: 'msg-b1',
    productId: prodB.id,
    text: 'Qual a saúde da bateria?',
    enqueueReply: true,
  });
  assert.doesNotMatch(fbB.reply, /92%/);
  assert.match(fbB.reply, /confirmar a saúde da bateria/i);
  assert.ok(
    store.listOutbox().some((o) => o.idempotencyKey === `missing-fact:${prodB.id}:battery`),
  );
});

test('bloqueia vazamento de minPriceCents e PII de comprador na memória comercial, eventos e respostas cross-platform', async (t) => {
  const { store, engine, nlp, memory } = createFixture(t);
  const product = store.addProduct({
    title: 'Motorola Edge 40',
    price: 1800,
    minPrice: 1550,
    description: 'Bem conservado',
  });

  // Comprador na OLX com PII em metadados de conversa e produto com minPriceCents privado
  await engine.processIncomingBuyerMessage({
    platform: 'olx',
    conversationExternalId: 'olx-pii',
    messageExternalId: 'msg-pii-1',
    productId: product.id,
    buyerName: 'João Pereira',
    buyerHandle: '11988887777',
    text: 'Tem carregador?',
    enqueueReply: true,
  });

  const confirmed = await nlp.handleSellerMessage({
    senderKey: 'seller:self',
    messageId: 'seller-charger-1',
    isFromMe: true,
    text: `Tem carregador #${product.id.slice(0, 8)}`,
  });
  assert.equal(confirmed.action, 'fact_confirmed');

  // Memória comercial e evento FactConfirmed não contêm minPriceCents nem PII do comprador
  const commercialDump = JSON.stringify(memory.list('commercial', { productId: product.id }));
  const eventsDump = JSON.stringify(store.listAudit(50).filter((a) => a.action === 'event.FactConfirmed'));
  for (const forbidden of ['155000', '1550', 'minPriceCents', 'João Pereira', '11988887777']) {
    assert.equal(commercialDump.includes(forbidden), false, `Memória comercial vazou: ${forbidden}`);
    assert.equal(eventsDump.includes(forbidden), false, `Evento FactConfirmed vazou: ${forbidden}`);
  }

  // Resposta cross-platform no Facebook também não vaza nada
  const fbReply = await engine.processIncomingBuyerMessage({
    platform: 'facebook',
    conversationExternalId: 'fb-clean',
    messageExternalId: 'msg-clean-1',
    productId: product.id,
    buyerName: 'Maria',
    text: 'Acompanha carregador?',
    enqueueReply: true,
  });
  assert.equal(fbReply.reply, 'Sim, acompanha carregador.');
  assert.doesNotMatch(fbReply.reply, /1550|João|11988887777/);

  // Bloqueio explícito contra tentativa de gravar minPriceCents ou PII na memória comercial
  assert.throws(
    () =>
      memory.put(
        'commercial',
        `product:${product.id}:leak`,
        { minPriceCents: 155000 },
        { productId: product.id },
      ),
    /MEMORY_PRIVACY_VIOLATION|rejeitou dado sensível/i,
  );
  assert.throws(
    () =>
      recordCommercialFact(store, {
        productId: product.id,
        key: 'invoice',
        value: true,
        rendered: 'CPF 123.456.789-00',
      }),
    /COMMERCIAL_PRIVACY_VIOLATION|bloqueou dado pessoal/i,
  );
});
