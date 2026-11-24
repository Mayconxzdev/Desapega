import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { localBinding, isLocalRequest, takeBootSecret, bootProof, handleBootRequest } from '../src/runtime/local-http.js';

test('HTTP boundary refuses wildcard binding, remote addresses and foreign origins', () => {
  assert.equal(localBinding('localhost'), '127.0.0.1');
  for (const host of ['0.0.0.0', '::', '192.168.1.2', 'example.com']) assert.throws(() => localBinding(host));
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:4177' } };
  assert.equal(isLocalRequest(req, 4177), true);
  assert.equal(isLocalRequest({ ...req, socket: { remoteAddress: '192.168.1.2' } }, 4177), false);
  assert.equal(isLocalRequest({ ...req, headers: { ...req.headers, origin: 'https://example.com' } }, 4177), false);
  assert.equal(isLocalRequest({ ...req, headers: { host: 'example.com:4177' } }, 4177), false);
});

test('per-launch secret is removed from environment and proof binds nonce and pid', () => {
  const env = { DESAPEGA_BOOT_SECRET: 'ab'.repeat(32) };
  const secret = takeBootSecret(env);
  assert.deepEqual(env, {});
  const nonce = 'cd'.repeat(32);
  const expected = createHmac('sha256', Buffer.from('ab'.repeat(32), 'hex')).update(`desapega-boot-v1:123:${nonce}`).digest('hex');
  assert.equal(bootProof(secret, nonce, 123), expected);
  assert.notEqual(bootProof(secret, nonce, 124), expected);
  assert.notEqual(bootProof(secret, 'ef'.repeat(32), 123), expected);
  assert.equal(bootProof(null, nonce, 123), null);
  assert.equal(bootProof(secret, 'bad', 123), null);
  assert.throws(() => takeBootSecret({ DESAPEGA_BOOT_SECRET: 'bad' }));
});

test('real HTTP listener returns only boot proof, denies invalid requests and does not disclose secret', async () => {
  const secret = Buffer.alloc(32, 3);
  const server = http.createServer((req, res) => {
    if (!handleBootRequest(req, res, new URL(req.url, 'http://127.0.0.1'), secret, server.address().port)) { res.writeHead(404); res.end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/__desapega_boot?nonce=${'aa'.repeat(32)}`;
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), bootProof(secret, 'aa'.repeat(32)));
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(url, { method: 'POST' })).status, 404);
    assert.equal((await fetch(url, { headers: { origin: 'https://example.com' } })).status, 404);
    assert.equal((await fetch(url.replace('aa'.repeat(32), 'invalid'))).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
