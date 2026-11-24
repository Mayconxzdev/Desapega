import { createHmac } from 'node:crypto';

const HEX_KEY = /^[0-9a-f]{64}$/;

export function localBinding(host) {
  if (host === '127.0.0.1' || host === 'localhost') return '127.0.0.1';
  throw new Error('O Desapega aceita apenas servidor IPv4 loopback (127.0.0.1).');
}

export function isLocalRequest(req, port) {
  const remote = req.socket?.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)) return false;
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return false;
  const origin = req.headers.origin;
  return origin === undefined || [`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'tauri://localhost', 'http://tauri.localhost'].includes(origin);
}

export function takeBootSecret(env = process.env) {
  const key = env.DESAPEGA_BOOT_SECRET;
  delete env.DESAPEGA_BOOT_SECRET;
  if (key === undefined) return null;
  if (typeof key !== 'string' || !HEX_KEY.test(key)) throw new Error('Chave de inicialização inválida.');
  return Buffer.from(key, 'hex');
}

export function bootProof(secret, nonce, pid = process.pid) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32 || typeof nonce !== 'string' || !HEX_KEY.test(nonce) || !Number.isSafeInteger(pid) || pid <= 0) return null;
  return createHmac('sha256', secret).update(`desapega-boot-v1:${pid}:${nonce}`).digest('hex');
}

export function handleBootRequest(req, res, url, secret, port) {
  if (url.pathname !== '/__desapega_boot') return false;
  const nonce = url.searchParams.get('nonce');
  const proof = req.method === 'GET' && isLocalRequest(req, port) ? bootProof(secret, nonce) : null;
  res.writeHead(proof ? 200 : 404, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'connection': 'close' });
  res.end(proof || '');
  return true;
}
