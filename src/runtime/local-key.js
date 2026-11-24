import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let ephemeralKey;

function readKey(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > 128) throw new Error('Chave local inválida. Restaure a chave original; nenhum arquivo foi substituído.');
  const hex = fs.readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Chave local inválida. Restaure a chave original; nenhum arquivo foi substituído.');
  return Buffer.from(hex, 'hex');
}

export function getLocalKey(dataDir = null, { create = true } = {}) {
  const envSecret = process.env.DESAPEGA_FALLBACK_KEY || process.env.DESAPEGA_SECRET_KEY;
  if (envSecret && envSecret.length >= 16) return crypto.createHash('sha256').update(envSecret).digest();
  if (!dataDir) {
    if (!ephemeralKey && !create) throw new Error('Chave efêmera indisponível.');
    return ephemeralKey ??= crypto.randomBytes(32);
  }
  const dir = path.resolve(dataDir), file = path.join(dir, '.local-key');
  try { return readKey(file); } catch (error) { if (error.code !== 'ENOENT' || !create) throw error; }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, `.local-key-${process.pid}-${crypto.randomUUID()}.tmp`);
  const generated = crypto.randomBytes(32);
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(fd, generated.toString('hex'));
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    // Publish only if absent. Concurrent initializers always read the same winning key.
    try { fs.linkSync(temp, file); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    return readKey(file);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try { fs.unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
