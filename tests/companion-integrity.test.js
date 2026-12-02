import test from 'node:test';
import assert from 'node:assert/strict';
import { ExtensionBridgeManager } from '../src/integrations/extension-bridge.js';

const hb = (bridge, clientId, url) => bridge.recordHeartbeat({
  clientId, payload: { marketplaceTabs: [{ tabId: 1, url }] },
});
const receive = (bridge, clientId, platform, commandId, response) => bridge.ingestExtensionEvent({
  clientId, type: 'command_result', payload: { platform, commandId, response },
});

test('companion does not choose another platform or a deceptive URL', async () => {
  const bridge = new ExtensionBridgeManager();
  hb(bridge, 'facebook', 'https://www.facebook.com/marketplace/');
  hb(bridge, 'fake', 'https://example.org/?next=https://www.olx.com.br/anunciar');
  await assert.rejects(bridge.executeCommandAndWait({ kind: 'observe_fields' }, { platform: 'olx' }));
  assert.equal(bridge.pendingCommands.size, 0);
});

test('companion rejects wrong-client and wrong-platform results', async () => {
  const bridge = new ExtensionBridgeManager();
  hb(bridge, 'olx', 'https://www.olx.com.br/anunciar');
  const promise = bridge.executeCommandAndWait({ kind: 'observe_fields' }, { platform: 'olx' });
  const [command] = bridge.dequeueCommands('olx');
  assert.equal(receive(bridge, 'other', 'olx', command.id, { ok: true }).ok, false);
  assert.equal(receive(bridge, 'olx', 'facebook', command.id, { ok: true }).ok, false);
  assert.equal(bridge.pendingResolvers.has(command.id), true);
  receive(bridge, 'olx', 'olx', command.id, { ok: true, verified: true });
  assert.deepEqual(await promise, { ok: true, verified: true });
});

test('timed-out undelivered commands cannot execute on a late heartbeat', async () => {
  const bridge = new ExtensionBridgeManager();
  hb(bridge, 'lab', 'http://127.0.0.1:4177/lab');
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    await assert.rejects(bridge.executeCommandAndWait({ kind: 'observe_fields' }, { platform: 'lab', timeoutMs: 100 }), /Timeout/);
    assert.equal(bridge.dequeueCommands('lab').length, 0);
  } finally { clearTimeout(keepAlive); }
});

test('preparation does not create a publication commit or pretend to edit availability', async () => {
  const bridge = new ExtensionBridgeManager();
  bridge.executeCommandAndWait = async () => ({ ok: true, verified: true });
  let committed = false;
  const result = await bridge.executeTransportOperation('publish', {
    platform: 'olx', context: { beforeCommit: async () => { committed = true; } },
  });
  assert.equal(committed, false);
  assert.equal(result.status, 'assisted_required');
  for (const op of ['editListing', 'updateAvailability', 'sendMessage']) {
    assert.equal((await bridge.executeTransportOperation(op, { platform: 'olx' })).status, 'assisted_required');
  }
});
