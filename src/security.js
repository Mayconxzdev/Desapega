import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Dpapi, isPlatformSupported } from '@primno/dpapi';

const DPAPI_PREFIX = 'dpapi:v1:';
const FALLBACK_PREFIX = 'local:v1:';
const SENSITIVE_KEY_RE =
  /^(cookie|cookies|set-cookie|token|access_token|refresh_token|auth_token|password|passwd|secret|api_?key|apikey|authorization|encrypted_session|encrypted_value|session|credentials|pairing_code|private_key)$/i;

/**
 * Verifica se o DPAPI nativo do Windows está disponível neste ambiente.
 */
export function isDpapiAvailable() {
  if (process.platform !== 'win32') return false;
  try {
    return typeof isPlatformSupported === 'function' ? isPlatformSupported() : true;
  } catch {
    return false;
  }
}

let ephemeralFallbackKey = null;

/**
 * Deriva uma chave local segura para fallback em ambientes não-Windows ou de teste.
 * Nunca usa string estática hardcoded; sem dataDir usa chave efêmera aleatória por processo.
 */
function getFallbackKey(dataDir = null) {
  const envSecret = process.env.DESAPEGA_FALLBACK_KEY || process.env.DESAPEGA_SECRET_KEY;
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  if (dataDir) {
    const keyFile = path.join(path.resolve(dataDir), '.local-key');
    try {
      if (fs.existsSync(keyFile)) {
        const hex = fs.readFileSync(keyFile, 'utf8').trim();
        if (hex.length === 64) return Buffer.from(hex, 'hex');
      }
      fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
      const generated = crypto.randomBytes(32);
      fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
      return generated;
    } catch {
      // Segue para chave efêmera aleatória por processo.
    }
  }
  if (!ephemeralFallbackKey) {
    ephemeralFallbackKey = crypto.randomBytes(32);
  }
  return ephemeralFallbackKey;
}

/**
 * Criptografa uma string sensível usando Windows DPAPI (CurrentUser) quando disponível,
 * com fallback seguro AES-256-GCM para ambientes não-Windows ou testes isolados.
 */
export function encryptSecret(plaintext, options = {}) {
  if (plaintext === null || plaintext === undefined) return null;
  const text = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);
  const useDpapi = options.forceFallback ? false : isDpapiAvailable();

  if (useDpapi) {
    try {
      const protectedBuf = Dpapi.protectData(Buffer.from(text, 'utf8'), null, 'CurrentUser');
      return `${DPAPI_PREFIX}${Buffer.from(protectedBuf).toString('base64')}`;
    } catch {
      // Em caso de falha pontual do DPAPI (ex: sessão sem perfil), usa fallback AES-256-GCM.
    }
  }

  const key = getFallbackKey(options.dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, tag, encrypted]).toString('base64');
  return `${FALLBACK_PREFIX}${payload}`;
}

/**
 * Descriptografa uma string protegida por encryptSecret().
 */
export function decryptSecret(ciphertext, options = {}) {
  if (ciphertext === null || ciphertext === undefined) return null;
  if (typeof ciphertext !== 'string') {
    throw new Error('Conteúdo criptografado inválido.');
  }

  if (ciphertext.startsWith(DPAPI_PREFIX)) {
    if (!isDpapiAvailable()) {
      throw new Error('DPAPI indisponível neste sistema operacional para descriptografar.');
    }
    const raw = Buffer.from(ciphertext.slice(DPAPI_PREFIX.length), 'base64');
    const plainBuf = Dpapi.unprotectData(raw, null, 'CurrentUser');
    return Buffer.from(plainBuf).toString('utf8');
  }

  if (ciphertext.startsWith(FALLBACK_PREFIX)) {
    const raw = Buffer.from(ciphertext.slice(FALLBACK_PREFIX.length), 'base64');
    if (raw.length < 28) throw new Error('Payload criptografado corrompido.');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = getFallbackKey(options.dataDir);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  }

  throw new Error('Formato de segredo desconhecido ou não criptografado.');
}

/**
 * Criptografa um objeto JSON usando DPAPI/fallback.
 */
export function encryptJson(obj, options = {}) {
  return encryptSecret(JSON.stringify(obj), options);
}

/**
 * Descriptografa e faz parse de um objeto JSON protegido.
 */
export function decryptJson(ciphertext, fallback = null, options = {}) {
  if (!ciphertext) return fallback;
  try {
    const raw = decryptSecret(ciphertext, options);
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Remove segredos (cookies, tokens, senhas, chaves de API) de textos livres.
 */
function redactString(input) {
  let out = input;
  // Tokens de provedores conhecidos (OpenAI, Anthropic, Google/Gemini, GitHub, etc.)
  out = out.replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]');
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]');
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '[REDACTED_TOKEN]');
  // Headers Bearer / Basic
  out = out.replace(/(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [REDACTED]');
  // Cookies de sessão
  out = out.replace(/(desapega_session|connect\.sid|sessionid|c_user|xs|fr|datr)=([^;\s]+)/gi, '$1=[REDACTED]');
  // Pares chave=valor ou "chave": "valor"
  out = out.replace(
    /((?:api[_-]?key|token|secret|password|passwd|cookie|authorization)\s*[:=]\s*)(["']?)[^\s"',;}{]+\2/gi,
    '$1$2[REDACTED]$2',
  );
  return out;
}

/**
 * Remove recursivamente cookies, tokens, senhas e chaves de API de objetos ou textos
 * antes de gravar logs, auditorias ou relatórios.
 */
export function redactSecrets(objOrText, seen = new WeakSet()) {
  if (objOrText === null || objOrText === undefined) return objOrText;
  if (typeof objOrText === 'string') return redactString(objOrText);
  if (typeof objOrText !== 'object') return objOrText;
  if (objOrText instanceof Date) return objOrText.toISOString();
  if (Buffer.isBuffer(objOrText)) return '[REDACTED_BUFFER]';

  if (seen.has(objOrText)) return '[CIRCULAR]';
  seen.add(objOrText);

  if (Array.isArray(objOrText)) {
    return objOrText.map((item) => redactSecrets(item, seen));
  }

  const clone = {};
  for (const [key, value] of Object.entries(objOrText)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      clone[key] = value ? '[REDACTED]' : value;
    } else {
      clone[key] = redactSecrets(value, seen);
    }
  }
  return clone;
}

export const encrypt = encryptSecret;
export const decrypt = decryptSecret;

