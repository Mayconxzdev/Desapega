import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { getLocalKey } from '../src/runtime/local-key.js';

const temp = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-key-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const env = { ...process.env, DESAPEGA_FALLBACK_KEY: '', DESAPEGA_SECRET_KEY: '' };
function child(dir) {
  const url = new URL('../src/runtime/local-key.js', import.meta.url).href;
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', `import {getLocalKey} from ${JSON.stringify(url)}; console.log(getLocalKey(process.argv[1]).toString('hex'));`, dir], { env });
    let out = '', err = ''; p.stdout.on('data', x => out += x); p.stderr.on('data', x => err += x); p.on('error', reject); p.on('exit', code => code === 0 ? resolve(out.trim()) : reject(new Error(err)));
  });
}
test('persistent key initialization is atomic across processes', async t => {
  const dir = temp(t);
  const keys = await Promise.all(Array.from({ length: 8 }, () => child(dir)));
  assert.equal(new Set(keys).size, 1);
  assert.match(keys[0], /^[0-9a-f]{64}$/);
  assert.deepEqual(fs.readdirSync(dir), ['.local-key']);
  assert.equal(await child(dir), keys[0]);
});
test('corrupt key fails closed, is never replaced', t => {
  const dir = temp(t), file = path.join(dir, '.local-key');
  fs.writeFileSync(file, 'z'.repeat(64));
  assert.throws(() => getLocalKey(dir), /inválida/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'z'.repeat(64));
});
test('decrypt path must never generate a lost persistent key', t => {
  const dir = temp(t);
  assert.throws(() => getLocalKey(dir, { create: false }), /ENOENT/);
  assert.equal(fs.existsSync(path.join(dir, '.local-key')), false);
  const key = getLocalKey(dir);
  assert.deepEqual(getLocalKey(dir, { create: false }), key);
});
