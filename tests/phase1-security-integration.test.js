import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encryptSecret, decryptSecret, encryptJson, decryptJson, redactSecrets } from '../src/security.js';

const setup = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-crypto-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { dataDir: dir, forceFallback: true };
};
test('production security module encrypts and authenticates local data', t => {
  const opts = setup(t), input = { account: 'fixture', cookie: 'dummy-cookie' };
  const a = encryptJson(input, opts), b = encryptJson(input, opts);
  assert.notEqual(a, b);
  assert.ok(!a.includes(input.cookie));
  assert.deepEqual(decryptJson(a, null, opts), input);
  const bytes = Buffer.from(a.slice('local:v1:'.length), 'base64');
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => decryptSecret('local:v1:' + bytes.toString('base64'), opts));
});
test('lost key never causes destructive regeneration during decryption', t => {
  const opts = setup(t), cipher = encryptSecret('fixture', opts), file = path.join(opts.dataDir, '.local-key');
  fs.unlinkSync(file);
  assert.throws(() => decryptSecret(cipher, opts));
  assert.ok(!fs.existsSync(file));
});
test('diagnostic redaction hides structured credentials and authorization values', () => {
  const out = redactSecrets({ password: 'dummy-secret', nested: [{ cookie: 'dummy-cookie' }], message: 'Bearer dummy-credential' });
  assert.equal(out.password, '[REDACTED]');
  assert.equal(out.nested[0].cookie, '[REDACTED]');
  assert.equal(out.message, 'Bearer [REDACTED]');
});
