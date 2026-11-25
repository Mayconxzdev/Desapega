import test from 'node:test';
import assert from 'node:assert/strict';
import { createAdapter, labAdapter } from '../src/platforms/adapters.js';

test('Gate E.2–E.4: matriz granular de capacidades, remoção de stubs falsos e awaiting_verification', async () => {
  const olx = createAdapter('olx', {
    homologatedOperations: { readInbox: true, publish: false },
  });

  // 1. Contrato granular por plataforma e operação
  const inboxCap = olx.operationStatus('readInbox');
  assert.equal(inboxCap.available, false);
  assert.equal(inboxCap.technicallyVerified, false);
  assert.equal(inboxCap.permitted, false);
  assert.match(inboxCap.blockedReason,/scope chat|webhook público/i);

  const pubCap = olx.operationStatus('publish');
  assert.equal(pubCap.available, false);
  assert.equal(pubCap.permitted, false);
  assert.ok(pubCap.blockedReason);

  const allCaps = olx.detailedCapabilities();
  assert.ok(allCaps.some((c) => c.operation === 'publish' && c.permitted === false));

  // 2. Stubs falsos removidos: prepareForm/editListing/updateAvailability sem skill não fingem sucesso
  const labPage = {
    url: () => 'http://127.0.0.1:4177/lab',
    title: async () => 'Lab',
    locator: () => ({ count: async () => 0, innerText: async () => '' }),
  };

  const prepRes = await labAdapter.prepareForm({
    page: labPage,
    product: { title: 'iPhone 13', priceCents: 200000, description: 'Ok', photos: [] },
  });
  assert.equal(prepRes.status, 'assisted_required');

  const editRes = await labAdapter.editListing({ page: labPage, listingId: 'lab-1', patch: { price: 1900 } });
  assert.equal(editRes.status, 'not_implemented');

  const availRes = await labAdapter.updateAvailability({
    page: labPage,
    listingId: 'lab-1',
    availability: 'paused',
  });
  assert.equal(availRes.status, 'not_implemented');

  // 3. Resultado incerto de publish/sendMessage vai para awaiting_verification (reconciliação)
  const uncertainPage = {
    url: () => 'http://127.0.0.1:4177/lab',
    title: async () => 'Lab',
    locator: (sel) => {
      if (sel === '#lab-publish' || sel === '#lab-message-input' || sel === '#lab-message-send') {
        return { count: async () => 1, click: async () => {}, fill: async () => {} };
      }
      return { count: async () => 0, innerText: async () => '' };
    },
  };

  const pubUncertain = await labAdapter.publish({ page: uncertainPage });
  assert.equal(pubUncertain.status, 'awaiting_verification');
  assert.equal(pubUncertain.reconciliationRequired, true);

  const msgUncertain = await labAdapter.sendMessage({
    page: uncertainPage,
    threadId: 't1',
    text: 'Ainda disponível!',
  });
  assert.equal(msgUncertain.status, 'awaiting_verification');
  assert.equal(msgUncertain.reconciliationRequired, true);
});
