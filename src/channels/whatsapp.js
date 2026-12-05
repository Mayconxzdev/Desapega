import fs from 'node:fs';
import path from 'node:path';
import {
  makeWASocket,
  initAuthCreds,
  BufferJSON,
  proto,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  Browsers,
  jidNormalizedUser,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import { uploadImage } from '../uploads.js';
import { now, uid } from '../utils.js';
import {
  WhatsAppProvider,
  BAILEYS_PINNED_PACKAGE_VERSION,
  globalProviderLock,
} from './whatsapp-provider.js';

/**
 * Normaliza JID `@lid` removendo sufixo de dispositivo (ex: "12345:2@lid" -> "12345@lid").
 */
export function normalizeLid(lid) {
  const raw = String(lid ?? '').trim();
  if (!raw || !raw.includes('@lid')) return '';
  return raw.replace(/:\d+@lid$/, '@lid');
}

export function isSameLid(a, b) {
  const la = normalizeLid(a);
  const lb = normalizeLid(b);
  return Boolean(la && lb && la === lb);
}

/**
 * Normaliza número de telefone brasileiro ou internacional para apenas dígitos.
 * Ex.: "+55 (11) 99999-8888" -> "5511999998888".
 */
export function normalizePhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  // Se tiver 10 ou 11 dígitos (DDD + número BR sem DDI), prefixa 55
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

/**
 * Converte telefone ou JID em JID padrão do WhatsApp (preserva @lid se já for LID).
 */
export function phoneToJid(phoneOrJid) {
  const raw = String(phoneOrJid || '').trim();
  if (!raw) return '';
  if (raw.includes('@')) {
    if (raw.endsWith('@lid')) return raw.replace(/:\d+@lid$/, '@lid');
    return jidNormalizedUser(raw);
  }
  const digits = normalizePhone(raw);
  return digits ? `${digits}@s.whatsapp.net` : '';
}

/**
 * Resolve o JID real do remetente em mensagens Baileys 6.7.24,
 * tratando `@lid` (Linked ID) via `remoteJidAlt` ou `lidMapping.getPNForLID`.
 */
export async function resolveSenderJid(msg, sock = null) {
  const remoteJid = msg?.key?.remoteJid || '';
  if (!remoteJid) return '';
  if (!remoteJid.endsWith('@lid')) {
    return remoteJid.replace(/:\d+@/, '@');
  }
  const alt = msg?.key?.remoteJidAlt || msg?.key?.participantAlt || '';
  if (alt && !alt.endsWith('@lid')) {
    return alt.replace(/:\d+@/, '@');
  }
  try {
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(remoteJid);
    if (pn) return String(pn).replace(/:\d+@/, '@');
  } catch {
    // fallback para o próprio @lid
  }
  return remoteJid;
}

/**
 * Compara se dois números/JIDs pertencem ao mesmo telefone (tratando 9º dígito BR opcional).
 */
export function isSamePhone(a, b) {
  const da = normalizePhone(String(a || '').split('@')[0]);
  const db = normalizePhone(String(b || '').split('@')[0]);
  if (!da || !db) return false;
  if (da === db) return true;
  // Tolerância para 9º dígito no Brasil: 55 + DDD (2) + 9 + 8 dígitos vs 55 + DDD (2) + 8 dígitos
  const stripNine = (d) => (d.startsWith('55') && d.length === 13 && d[4] === '9' ? d.slice(0, 4) + d.slice(5) : d);
  return stripNine(da) === stripNine(db);
}

/**
 * Garante acesso defensivo à tabela `whatsapp_auth` no Store (usando métodos do Store
 * quando disponíveis ou SQLite direto como fallback).
 */
function createAuthRepo(store) {
  if (store?.db) {
    store.db.exec(`
      CREATE TABLE IF NOT EXISTS whatsapp_auth (
        key TEXT PRIMARY KEY,
        encrypted_value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }
  return {
    get(key) {
      if (typeof store?.getWhatsappAuth === 'function') return store.getWhatsappAuth(key);
      if (typeof store?.getWhatsAppAuth === 'function') return store.getWhatsAppAuth(key);
      if (!store?.db) return null;
      const row = store.db.prepare('SELECT encrypted_value FROM whatsapp_auth WHERE key = ?').get(key);
      return row ? row.encrypted_value : null;
    },
    set(key, encryptedValue) {
      if (typeof store?.setWhatsappAuth === 'function') return store.setWhatsappAuth(key, encryptedValue);
      if (typeof store?.setWhatsAppAuth === 'function') return store.setWhatsAppAuth(key, encryptedValue);
      if (!store?.db) return;
      store.db
        .prepare('INSERT INTO whatsapp_auth (key, encrypted_value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET encrypted_value=excluded.encrypted_value, updated_at=excluded.updated_at')
        .run(key, encryptedValue, now());
    },
    del(key) {
      if (typeof store?.deleteWhatsappAuth === 'function') return store.deleteWhatsappAuth(key);
      if (typeof store?.deleteWhatsAppAuth === 'function') return store.deleteWhatsAppAuth(key);
      if (!store?.db) return;
      store.db.prepare('DELETE FROM whatsapp_auth WHERE key = ?').run(key);
    },
    clear() {
      if (typeof store?.clearWhatsappAuth === 'function') return store.clearWhatsappAuth();
      if (typeof store?.clearWhatsAppAuth === 'function') return store.clearWhatsAppAuth();
      if (!store?.db) return;
      store.db.prepare('DELETE FROM whatsapp_auth').run();
    },
  };
}

/**
 * Estado de autenticação do Baileys persistido em SQLite + criptografado com DPAPI (via security).
 * Substitui `useMultiFileAuthState` evitando arquivos de sessão em texto claro no disco.
 */
export async function useSqliteAuthState(store, security = null) {
  const repo = createAuthRepo(store);
  const secOpts = { dataDir: store?.dataDir };
  const encrypt = (plain) => {
    if (typeof security?.encryptSecret === 'function') return security.encryptSecret(plain, secOpts);
    if (typeof security?.encrypt === 'function') return security.encrypt(plain);
    if (typeof security?.encryptString === 'function') return security.encryptString(plain);
    return plain;
  };
  const decrypt = (cipher) => {
    if (typeof security?.decryptSecret === 'function') return security.decryptSecret(cipher, secOpts);
    if (typeof security?.decrypt === 'function') return security.decrypt(cipher);
    if (typeof security?.decryptString === 'function') return security.decryptString(cipher);
    return cipher;
  };

  const readData = (key) => {
    const stored = repo.get(key);
    if (!stored) return null;
    try {
      // store.getWhatsappAuth já descriptografa e pode retornar objeto parseado
      if (typeof stored === 'object') {
        return JSON.parse(JSON.stringify(stored), BufferJSON.reviver);
      }
      const decrypted = decrypt(stored);
      if (typeof decrypted === 'object') {
        return JSON.parse(JSON.stringify(decrypted), BufferJSON.reviver);
      }
      return JSON.parse(decrypted, BufferJSON.reviver);
    } catch {
      return null;
    }
  };

  const writeData = (key, data) => {
    const json = JSON.stringify(data, BufferJSON.replacer);
    // Se store.setWhatsappAuth existe, ele já aplica encryptSecret; caso contrário usamos encrypt()
    if (typeof store?.setWhatsappAuth === 'function') {
      repo.set(key, json);
    } else {
      repo.set(key, encrypt(json));
    }
  };

  const creds = readData('creds') || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result = {};
          for (const id of ids) {
            let value = readData(`${type}-${id}`);
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            if (value !== null && value !== undefined) {
              result[id] = value;
            }
          }
          return result;
        },
        set: async (data) => {
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const storageKey = `${category}-${id}`;
              if (value) writeData(storageKey, value);
              else repo.del(storageKey);
            }
          }
        },
      },
    },
    saveCreds: async () => {
      writeData('creds', creds);
    },
    clearState: async () => {
      repo.clear();
    },
  };
}

/**
 * Extrai texto de diferentes tipos de mensagem do Baileys (conversa, extendedText, legenda de imagem/vídeo).
 */
export function extractMessageText(msg) {
  let m = msg?.message;
  for (let i=0;i<3 && m?.ephemeralMessage?.message;i++) m=m.ephemeralMessage.message;
  if (!m || m.viewOnceMessage || m.viewOnceMessageV2) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  ).trim();
}

/**
 * Limitador de taxa simples para envios no WhatsApp (evita rajadas e risco de bloqueio).
 */
class RateLimiter {
  constructor({ minIntervalMs = 800, maxPerMinute = 20 } = {}) {
    this.minIntervalMs = minIntervalMs;
    this.maxPerMinute = maxPerMinute;
    this.lastSentAt = 0;
    this.timestamps = [];
    this.queue = Promise.resolve();
  }

  schedule(fn) {
    const run = this.queue.then(async () => {
      const nowMs = Date.now();
      this.timestamps = this.timestamps.filter((t) => nowMs - t < 60_000);
      if (this.timestamps.length >= this.maxPerMinute) {
        const waitMinute = 60_000 - (nowMs - this.timestamps[0]) + 50;
        await new Promise((r) => setTimeout(r, waitMinute));
      }
      const elapsed = Date.now() - this.lastSentAt;
      if (elapsed < this.minIntervalMs) {
        await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
      }
      this.lastSentAt = Date.now();
      this.timestamps.push(this.lastSentAt);
      return fn();
    });
    this.queue = run.catch(() => {});
    return run;
  }
}

/**
 * Classifica o motivo de desconexão do Baileys com mensagens claras em pt-BR
 * e política segura de reconexão / preservação de credenciais.
 */
export function classifyDisconnectReason(statusCode) {
  if (statusCode === DisconnectReason.loggedOut) {
    return {
      code: statusCode,
      reason: 'loggedOut',
      messagePtBr: 'Sessão desconectada no celular. Faça um novo pareamento por QR Code ou código.',
      shouldReconnect: false,
      isLoggedOut: true,
      shouldBackupCreds: true,
    };
  }
  if (statusCode === DisconnectReason.restartRequired) {
    return {
      code: statusCode,
      reason: 'restartRequired',
      messagePtBr: 'WhatsApp solicitou reinício da sessão após pareamento. Reconectando...',
      shouldReconnect: true,
      isLoggedOut: false,
      shouldBackupCreds: false,
    };
  }
  if (statusCode === DisconnectReason.connectionClosed) {
    return {
      code: statusCode,
      reason: 'connectionClosed',
      messagePtBr: 'Conexão WebSocket com o WhatsApp foi encerrada. Tentando reconectar...',
      shouldReconnect: true,
      isLoggedOut: false,
      shouldBackupCreds: false,
    };
  }
  if (statusCode === DisconnectReason.timedOut) {
    return {
      code: statusCode,
      reason: 'timedOut',
      messagePtBr: 'Tempo limite de conexão com o WhatsApp excedido. Tentando reconectar...',
      shouldReconnect: true,
      isLoggedOut: false,
      shouldBackupCreds: false,
    };
  }
  if (statusCode === DisconnectReason.badSession) {
    return {
      code: statusCode,
      reason: 'badSession',
      messagePtBr: 'Sessão do WhatsApp inválida ou corrompida. Faça um novo pareamento.',
      shouldReconnect: false,
      isLoggedOut: false,
      shouldBackupCreds: true,
    };
  }
  if (statusCode === DisconnectReason.connectionReplaced) {
    return {
      code: statusCode,
      reason: 'connectionReplaced',
      messagePtBr: 'Conexão substituída por outra sessão ativa do WhatsApp.',
      shouldReconnect: false,
      isLoggedOut: false,
      shouldBackupCreds: false,
    };
  }
  return {
    code: statusCode ?? null,
    reason: 'unknown',
    messagePtBr: 'Conexão com o WhatsApp interrompida. Tentando reconectar...',
    shouldReconnect: true,
    isLoggedOut: false,
    shouldBackupCreds: false,
  };
}

const SILENT_LOGGER = {
  level: 'silent',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
  child() { return SILENT_LOGGER; },
};

/**
 * Canal WhatsApp via Baileys com QR Code, código de pareamento,
 * persistência SQLite+DPAPI, filtro de vendedor autorizado, modo assistente dedicado,
 * reconexão exponencial e download seguro de mídia em `uploads/`.
 */
export class WhatsAppChannel extends WhatsAppProvider {
  constructor({
    store,
    security = null,
    dataDir = './data',
    makeSocket = makeWASocket,
    fetchVersion = fetchLatestBaileysVersion,
    qrLib = QRCode,
    rateLimit = {},
    reconnectBaseMs = 1500,
    reconnectMaxMs = 60_000,
    maxReconnectAttempts = 8,
    maxRestartAttempts = 3,
    pairingStabilizeMs = 1200,
    debounceMs = 1500,
    allowSelfCommands = null,
    providerLock = globalProviderLock,
    sessionKey = null,
    speechGateway = null,
    mediaDownloader = downloadMediaMessage,
  } = {}) {
    super(`baileys-${uid().slice(0, 8)}`);
    this.store = store;
    this.security = security;
    this.dataDir = dataDir;
    this.makeSocket = makeSocket;
    this.fetchVersion = fetchVersion;
    this.qrLib = qrLib;
    this.rateLimiter = new RateLimiter(rateLimit);
    this.reconnectBaseMs = reconnectBaseMs;
    this.reconnectMaxMs = reconnectMaxMs;
    this.maxReconnectAttempts = maxReconnectAttempts;
    this.maxRestartAttempts = maxRestartAttempts;
    this.pairingStabilizeMs = Math.max(0, Number(pairingStabilizeMs));
    this.debounceMs = Math.max(0, Number(debounceMs));
    this.allowSelfCommands = allowSelfCommands;
    this.providerLock = providerLock;
    this.sessionKey = sessionKey || dataDir || 'default';
    this.speechGateway=speechGateway;
    this.mediaDownloader=mediaDownloader;

    this.sock = null;
    this.authState = null;
    this.status = 'disconnected'; // disconnected | connecting | qr_ready | pairing_ready | connected | logged_out | error
    this.qrCodeDataUrl = null;
    this.qrExpiresAt = null;
    this.qrGeneratedAt = null;
    this.qrAttempt = 0;
    this.pairingCode = null;
    this.linkedAccountPhone = null;
    this.linkedAccountLid = normalizeLid(this._loadSetting('whatsapp_linked_lid', ''));
    this.connectedPhone = null;
    this.lastError = null;
    this.disconnectReason = null;
    this.reconnectAttempts = 0;
    this.restartAttempts = 0;
    this.reconnectTimer = null;
    this.manualDisconnect = false;
    this.handlers = new Set();
    this.sentMessageIds = new Set();
    this.pendingSentTexts = new Map();
    this.seenIncomingIds = new Map();
    this.dispatchChain = Promise.resolve();
    this.debounceBuckets = new Map();

    // Configurações persistidas no Store (coerção defensiva para string/boolean)
    this.authorizedSellerPhone = normalizePhone(String(this._loadSetting('whatsapp_seller_phone', '') ?? ''));
    const rawDed = this._loadSetting('whatsapp_dedicated_mode', false);
    this.dedicatedMode = rawDed !== false && rawDed !== 'false';
  }

  _backupCredsBeforeClear() {
    try {
      // Copy opaque DPAPI ciphertext directly. Calling getWhatsappAuth() here
      // would decrypt the credentials and persist the secret in settings.
      const rows = this.store?.db?.prepare(
        'SELECT key, encrypted_value, updated_at FROM whatsapp_auth ORDER BY key',
      ).all();
      if (!Array.isArray(rows) || !rows.some(row => row.key === 'creds' && row.encrypted_value)) return false;
      this._saveSetting('whatsapp_auth_encrypted_snapshot_' + Date.now(), JSON.stringify({
        schema: 'whatsapp-auth-snapshot-v1',
        rows,
      }));
      this.store?.audit?.('whatsapp.credentials_snapshot_saved', {
        reason: 'session_repair',
        recordCount: rows.length,
      });
      return true;
    } catch {
      return false;
    }
  }

  preserveAuthForRepair() {
    return this._backupCredsBeforeClear();
  }

  /**
   * Verifica se já existe sessão registrada no SQLite para restauração automática.
   */
  hasSavedSession() {
    try {
      const repo = createAuthRepo(this.store);
      const raw = repo.get('creds');
      return Boolean(raw);
    } catch {
      return false;
    }
  }

  /**
   * Restaura automaticamente a sessão salva no SQLite ao iniciar o servidor.
   */
  async autoRestoreIfSaved() {
    if (!this.hasSavedSession()) return null;
    if (this.status === 'connected' || this.status === 'connecting') return this.getStatus();
    try {
      return await this.connect({ mode: 'qr' });
    } catch (err) {
      this.lastError = `Falha na restauração automática do WhatsApp: ${err.message}`;
      return this.getStatus();
    }
  }

  _loadSetting(key, fallback) {
    try {
      if (typeof this.store?.getSetting === 'function') {
        const val = this.store.getSetting(key);
        return val !== null && val !== undefined ? val : fallback;
      }
      if (this.store?.db) {
        const row = this.store.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
        return row ? row.value : fallback;
      }
    } catch {
      // ignora erro de leitura inicial
    }
    return fallback;
  }

  _saveSetting(key, value) {
    try {
      if (typeof this.store?.setSetting === 'function') {
        this.store.setSetting(key, String(value));
      } else if (this.store?.db) {
        this.store.db
          .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
          .run(key, String(value));
      }
    } catch {
      // ignora falha não crítica
    }
  }

  setAuthorizedSellerPhone(phone) {
    this.authorizedSellerPhone = normalizePhone(phone);
    this._saveSetting('whatsapp_seller_phone', this.authorizedSellerPhone);
    return this.authorizedSellerPhone;
  }

  setDedicatedMode(enabled) {
    this.dedicatedMode = Boolean(enabled);
    this._saveSetting('whatsapp_dedicated_mode', String(this.dedicatedMode));
    return this.dedicatedMode;
  }

  onMessage(handler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  getStatus() {
    return {
      providerId: this.providerId,
      baileysVersion: BAILEYS_PINNED_PACKAGE_VERSION,
      status: this.status,
      connected: this.status === 'connected',
      canRepairSession: ['error','disconnected','logged_out'].includes(this.status) && this.hasSavedSession(),
      qrCodeDataUrl: this.qrCodeDataUrl,
      qrExpiresAt: this.qrExpiresAt,
      qrGeneratedAt: this.qrGeneratedAt,
      qrAttempt: this.qrAttempt,
      pairingCode: this.pairingCode,
      linkedAccountPhone: this.linkedAccountPhone,
      linkedAccountLid: this.linkedAccountLid || null,
      connectedPhone: this.connectedPhone,
      authorizedSellerPhone: String(this.authorizedSellerPhone ?? ''),
      dedicatedMode: Boolean(this.dedicatedMode),
      reconnectAttempts: this.reconnectAttempts,
      restartAttempts: this.restartAttempts,
      disconnectReason: this.disconnectReason,
      lastError: this.lastError,
    };
  }

  async send(to, text) {
    return this.sendMessage(to, text);
  }

  /**
   * Inicia conexão via QR Code ou código de pareamento de 8 dígitos.
   * Aguarda emissão real do QR Code, código de pareamento ou abertura da conexão
   * antes de retornar (nunca reporta sucesso falso sem evidência).
   */
  async connect({ mode = 'qr', phoneNumber = '', waitTimeoutMs = 12_000 } = {}) {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.providerLock?.acquire(this.sessionKey, this.providerId);
    this.manualDisconnect = false;
    this.lastError = null;
    this.disconnectReason = null;
    this.qrCodeDataUrl = null;
    this.qrExpiresAt = null;
    this.qrGeneratedAt = null;
    this.pairingCode = null;
    this.status = 'connecting';

    const targetDigits = mode === 'pairing' ? normalizePhone(phoneNumber) : '';
    if (mode === 'pairing' && (!targetDigits || targetDigits.length < 10)) {
      this.status = 'error';
      this.lastError = 'Número de telefone inválido para pareamento por código.';
      throw new Error(this.lastError);
    }

    this.authState = await useSqliteAuthState(this.store, this.security);
    let version;
    try {
      const res = await this.fetchVersion();
      version = res?.version;
    } catch {
      version = undefined;
    }

    const sock = this.makeSocket({
      version,
      auth: this.authState.state,
      printQRInTerminal: false,
      browser: Browsers.windows('Desktop'),
      logger: SILENT_LOGGER,
      syncFullHistory: false,
      markOnlineOnConnect: false,
    });
    this.sock = sock;

    let pairingRequested = false;
    let settled = false;
    let resolveWait;
    const waitPromise = new Promise((resolve) => {
      resolveWait = resolve;
    });
    const finishWait = () => {
      if (!settled) {
        settled = true;
        resolveWait();
      }
    };

    const timer = setTimeout(() => {
      if (!settled && this.status === 'connecting') {
        this.lastError =
          mode === 'pairing'
            ? 'Tempo esgotado aguardando o WhatsApp liberar o código de pareamento.'
            : 'Tempo esgotado aguardando a geração do QR Code pelo WhatsApp.';
        this.status = 'error';
        this.providerLock?.release(this.sessionKey, this.providerId);
      }
      finishWait();
    }, Math.max(50, Number(waitTimeoutMs)));

    sock.ev.on('creds.update', async () => {
      try {
        await this.authState.saveCreds();
      } catch (err) {
        this.lastError = `Falha ao salvar credenciais: ${err.message}`;
      }
    });

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update || {};

      // Pareamento por código só deve ser chamado após o WebSocket entrar em connecting/qr
      // com pequeno atraso de estabilização para evitar Connection Closed (428)
      if (
        mode === 'pairing' &&
        !pairingRequested &&
        !this.authState.state.creds.registered &&
        (connection === 'connecting' || Boolean(qr)) &&
        typeof sock.requestPairingCode === 'function'
      ) {
        pairingRequested = true;
        try {
          if (this.pairingStabilizeMs > 0) {
            await new Promise((r) => setTimeout(r, this.pairingStabilizeMs));
          }
          if (this.manualDisconnect || this.sock !== sock) return;
          const code = await sock.requestPairingCode(targetDigits);
          this.pairingCode = code;
          this.status = 'pairing_ready';
          finishWait();
        } catch (err) {
          this.status = 'error';
          this.lastError = `Falha ao solicitar código de pareamento: ${err.message}`;
          finishWait();
        }
      }

      if (qr && mode === 'qr') {
        try {
          this.qrCodeDataUrl = await this.qrLib.toDataURL(qr);
          this.qrGeneratedAt = now();
          this.qrExpiresAt = new Date(Date.now() + 60_000).toISOString();
          this.qrAttempt += 1;
          this.status = 'qr_ready';
          finishWait();
        } catch (err) {
          this.lastError = `Erro ao gerar QR Code: ${err.message}`;
          this.status = 'error';
          finishWait();
        }
      }

      if (connection === 'open') {
        this.status = 'connected';
        this.qrCodeDataUrl = null;
        this.qrExpiresAt = null;
        this.pairingCode = null;
        this.reconnectAttempts = 0;
        this.restartAttempts = 0;
        this.lastError = null;
        this.disconnectReason = null;
        const phone = normalizePhone(sock.user?.id?.split(':')[0] || sock.user?.id?.split('@')[0] || '');
        const lid = normalizeLid(sock.user?.lid || '');
        this.linkedAccountPhone = phone;
        this.connectedPhone = phone;
        if (lid) {
          this.linkedAccountLid = lid;
          this._saveSetting('whatsapp_linked_lid', lid);
        }
        this.store?.audit?.('whatsapp.connected', { phone, lid: lid || null });
        finishWait();
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode ?? lastDisconnect?.error?.statusCode;
        const classified = classifyDisconnectReason(statusCode);
        this.disconnectReason = classified.reason;
        this.linkedAccountPhone = null;
        this.connectedPhone = null;

        if (classified.isLoggedOut || classified.reason === 'badSession') {
          this.status = classified.isLoggedOut ? 'logged_out' : 'error';
          this.lastError = classified.messagePtBr;
          if (classified.shouldBackupCreds) this._backupCredsBeforeClear();
          if (classified.isLoggedOut) {
            await this.authState?.clearState?.();
          }
          this.providerLock?.release(this.sessionKey, this.providerId);
          this.store?.audit?.('whatsapp.disconnected', { reason: classified.reason, code: classified.code });
          finishWait();
          return;
        }

        if (classified.reason === 'restartRequired') {
          if (!this.manualDisconnect && this.restartAttempts < this.maxRestartAttempts) {
            this.status = 'connecting';
            this.restartAttempts += 1;
            this.lastError = classified.messagePtBr;
            this.reconnectTimer = setTimeout(() => {
              this.connect({ mode: 'qr' }).catch(() => {});
            }, 300);
            this.reconnectTimer.unref?.();
          } else {
            this.status = 'error';
            this.lastError = 'Limite de reinícios (515) atingido. Reconecte manualmente.';
            this.providerLock?.release(this.sessionKey, this.providerId);
          }
          finishWait();
          return;
        }

        if (!this.manualDisconnect && classified.shouldReconnect && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.status = 'disconnected';
          this.lastError = classified.messagePtBr;
          this.reconnectAttempts += 1;
          const delay = Math.min(this.reconnectMaxMs, this.reconnectBaseMs * 2 ** (this.reconnectAttempts - 1));
          this.reconnectTimer = setTimeout(() => {
            this.connect({ mode: 'qr' }).catch(() => {});
          }, delay);
          this.reconnectTimer.unref?.();
        } else {
          this.status = 'disconnected';
          this.lastError = classified.messagePtBr;
          this.providerLock?.release(this.sessionKey, this.providerId);
        }
        finishWait();
      }
    });

    sock.ev.on('messages.upsert', async (event) => {
      if (event?.type && event.type !== 'notify') return;
      for (const msg of event?.messages || []) {
        await this._handleIncomingMessage(msg);
      }
    });

    await waitPromise;
    clearTimeout(timer);
    return this.getStatus();
  }

  /**
   * Encerra conexão de forma limpa sem apagar credenciais salvas.
   */
  async disconnect({ clearAuth = false } = {}) {
    this.manualDisconnect = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const bucket of this.debounceBuckets.values()) {
      clearTimeout(bucket.timer);
    }
    this.debounceBuckets.clear();
    try {
      if (clearAuth) {
        await this.sock?.logout?.();
        await this.authState?.clearState?.();
      } else {
        this.sock?.end?.(undefined);
      }
    } catch {
      // ignora erro ao fechar socket já encerrado
    }
    this.sock = null;
    this.status = 'disconnected';
    this.qrCodeDataUrl = null;
    this.pairingCode = null;
    this.linkedAccountPhone = null;
    this.connectedPhone = null;
    this.providerLock?.release(this.sessionKey, this.providerId);
    return this.getStatus();
  }

  async _dispatchPayload(payload) {
    for (const handler of this.handlers) {
      try {
        await handler(payload, this);
      } catch (err) {
        this.lastError = `Erro ao processar mensagem: ${err.message}`;
      }
    }
  }

  /**
   * Processa mensagem recebida aplicando filtro de modo dedicado, proteção contra loop fromMe,
   * normalização @lid/@s.whatsapp.net, debounce de fotos consecutivas e download de mídia.
   */
  async _handleIncomingMessage(msg) {
    try {
      const rawRemoteJid = msg?.key?.remoteJid || '';
      if (!rawRemoteJid) return;

      // Ignora grupos, transmissões de status e canais
      if (rawRemoteJid.endsWith('@g.us') || rawRemoteJid === 'status@broadcast' || rawRemoteJid.endsWith('@newsletter') || rawRemoteJid.endsWith('@broadcast')) {
        return;
      }

      const msgId = msg.key?.id || '';
      // Nunca reprocessa mensagens enviadas pelo próprio Desapega (previne loop infinito)
      if (msgId && this.sentMessageIds.has(msgId)) {
        return;
      }

      const resolvedJid = await resolveSenderJid(msg, this.sock);
      const senderPhone = normalizePhone(resolvedJid.split('@')[0]);
      const isFromMe = Boolean(msg.key?.fromMe);
      const allowSelf = this.allowSelfCommands !== null ? Boolean(this.allowSelfCommands) : !this.dedicatedMode;

      if (isFromMe) {
        if (!allowSelf) return;
        const isSelfChat =
          (this.connectedPhone && isSamePhone(senderPhone, this.connectedPhone)) ||
          (this.linkedAccountLid && isSameLid(rawRemoteJid, this.linkedAccountLid));
        if (!isSelfChat) return;
      }

      const isAuthorizedSeller = Boolean(
        (this.authorizedSellerPhone && isSamePhone(senderPhone, this.authorizedSellerPhone)) ||
        (isFromMe && allowSelf),
      );

      // No modo assistente dedicado, ignora chats não autorizados quando há vendedor configurado
      if (!isAuthorizedSeller || (!this.dedicatedMode && !isFromMe)) return;
      let text = extractMessageText(msg);
      const current=Date.now();
      for (const [key,until] of this.pendingSentTexts) if(until<=current) this.pendingSentTexts.delete(key);
      for (const [key,until] of this.seenIncomingIds) if(until<=current) this.seenIncomingIds.delete(key);
      if (isFromMe && this.pendingSentTexts.has(text)) return;
      const identity=msgId ? rawRemoteJid+'|'+msgId : null;
      if (!identity || this.seenIncomingIds.has(identity)) return;
      this.seenIncomingIds.set(identity,current+10*60_000);
      if(this.seenIncomingIds.size>5000) this.seenIncomingIds.delete(this.seenIncomingIds.keys().next().value);
      const media = [];
      let voiceUnsupported=false;
      let inner=msg.message;
      for(let i=0;i<3 && inner?.ephemeralMessage?.message;i++) inner=inner.ephemeralMessage.message;
      if (inner?.imageMessage) {
        const saved = await this._downloadImage({...msg,message:inner});
        if (saved) media.push(saved);
      }

      if(inner?.audioMessage){const spoken=await this._downloadVoice({...msg,message:inner});if(spoken)text=[text,spoken].filter(Boolean).join('\n');else voiceUnsupported=true;}
      if (!text && media.length === 0 && !voiceUnsupported) return;

      const basePayload = {
        id: msgId || uid(),
        from: resolvedJid || rawRemoteJid,
        rawRemoteJid,
        senderPhone,
        isFromMe,
        isAuthorizedSeller,
        pushName: msg.pushName || '',
        text,
        media,
        voiceUnsupported,
        timestamp: msg.messageTimestamp ? new Date(Number(msg.messageTimestamp) * 1000).toISOString() : now(),
        raw: msg,
      };

      if (this.debounceMs <= 0) {
        await this._dispatchPayload(basePayload);
        return;
      }

      const bucketKey = basePayload.from;
      const existing = this.debounceBuckets.get(bucketKey);
      if (existing) {
        clearTimeout(existing.timer);
        if (text) existing.texts.push(text);
        if (media.length) existing.media.push(...media);
        existing.lastPayload = basePayload;
        existing.voiceUnsupported=Boolean(existing.voiceUnsupported||voiceUnsupported);
        existing.ids.push(basePayload.id);
      } else {
        this.debounceBuckets.set(bucketKey, {
          texts: text ? [text] : [],
          media: [...media],
          voiceUnsupported,
          lastPayload: basePayload,
          ids:[basePayload.id],
          timer: null,
        });
      }

      const bucket = this.debounceBuckets.get(bucketKey);
      bucket.timer = setTimeout(() => {
        this.debounceBuckets.delete(bucketKey);
        const merged = {
          ...bucket.lastPayload,
          text: bucket.texts.join('\n').trim(),
          media: bucket.media,
          voiceUnsupported:bucket.voiceUnsupported,
          messageIds:[...new Set(bucket.ids)],
        };
        this.dispatchChain=this.dispatchChain.catch(()=>{}).then(()=>this._dispatchPayload(merged));
        this.dispatchChain.catch(()=>{});
      }, this.debounceMs);
      bucket.timer.unref?.();
    } catch (err) {
      this.lastError = err.message;
    }
  }

  /**
   * Baixa imagem recebida no WhatsApp para `dataDir/uploads/` com validação básica.
   */
  async _downloadVoice(msg){
    const voice=msg?.message?.audioMessage;
    const durationSec=Number(voice?.seconds);
    const fileBytes=Number(voice?.fileLength);
    const mime=String(voice?.mimetype||'').split(';')[0].trim();
    if(!this.speechGateway?.enabled?.()||!Number.isSafeInteger(durationSec)||durationSec<1||durationSec>90||
      !Number.isSafeInteger(fileBytes)||fileBytes<64||fileBytes>8*1024*1024||
      !['audio/ogg','audio/opus','audio/mpeg','audio/mp4','audio/wav','audio/webm'].includes(mime))return null;
    try{
      const bytes=await this.mediaDownloader(msg,'buffer',{},{
       logger:SILENT_LOGGER,reuploadRequest:this.sock?.updateMediaMessage});
      if(!Buffer.isBuffer(bytes)||bytes.length<64||bytes.length>8*1024*1024)return null;
      return this.speechGateway.transcribe({bytes,mime,durationSec});
    }catch{return null;}
  }
  async _downloadImage(msg) {
    try {
      const buffer = await downloadMediaMessage(
        msg,
        'buffer',
        {},
        { logger: SILENT_LOGGER, reuploadRequest: this.sock?.updateMediaMessage },
      );
      if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > 5 * 1024 * 1024) return null;

      const mime=msg.message?.imageMessage?.mimetype;
      return uploadImage(this.dataDir,{mime,base64:buffer.toString('base64')});
    } catch {
      return null;
    }
  }

  /**
   * Envia mensagem de texto respeitando o limitador de taxa e exigindo confirmação real de envio.
   */
  async sendMessage(to, text) {
    if (this.status !== 'connected' || !this.sock) {
      throw new Error('WhatsApp não está conectado.');
    }
    const jid = phoneToJid(to);
    if (!jid) throw new Error('Destinatário inválido.');
    const body = String(text || '').trim();
    if (!body) throw new Error('Mensagem vazia.');

    return this.rateLimiter.schedule(async () => {
      this.pendingSentTexts.set(body,Date.now()+8000);
      const sent = await this.sock.sendMessage(jid, { text: body });
      const messageId = sent?.key?.id;
      if (!messageId) {
        throw new Error('WhatsApp não retornou ID de confirmação da mensagem.');
      }
      this.sentMessageIds.add(messageId);
      if (this.sentMessageIds.size > 500) {
        const first = this.sentMessageIds.values().next().value;
        this.sentMessageIds.delete(first);
      }
      this.store?.audit?.('whatsapp.message.sent', { to: jid, messageId });
      return { ok: true, to: jid, messageId, timestamp: now() };
    });
  }

  /**
   * Envia mensagem de teste para o número informado (ou vendedor autorizado).
   */
  async sendTestMessage(phone = '', text = '') {
    const target = phone || this.authorizedSellerPhone || this.connectedPhone;
    if (!target) throw new Error('Informe um número de telefone para o teste.');
    const msg = text || 'Desapega Hybrid: conexão WhatsApp validada com sucesso.';
    return this.sendMessage(target, msg);
  }
}
