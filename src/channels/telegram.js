import { now } from '../utils.js';

/**
 * Canal opcional do Telegram via Bot API com long-polling usando `fetch` nativo.
 * Permanece desativado até que um token de bot seja configurado.
 */
export class TelegramChannel {
  constructor({ store = null, security = null, fetchImpl = globalThis.fetch, pollTimeoutSec = 25 } = {}) {
    this.store = store;
    this.security = security;
    this.fetch = fetchImpl;
    this.pollTimeoutSec = pollTimeoutSec;

    this.enabled = false;
    this.botToken = '';
    this.allowedChatIds = [];
    this.running = false;
    this.offset = 0;
    this.botUsername = null;
    this.lastError = null;
    this.lastPollAt = null;
    this.abortController = null;
    this.handlers = new Set();

    this._loadConfig();
  }

  _encrypt(value) {
    if (!value) return '';
    if (typeof this.security?.encrypt === 'function') return this.security.encrypt(value);
    if (typeof this.security?.encryptString === 'function') return this.security.encryptString(value);
    return value;
  }

  _decrypt(value) {
    if (!value) return '';
    if (typeof this.security?.decrypt === 'function') return this.security.decrypt(value);
    if (typeof this.security?.decryptString === 'function') return this.security.decryptString(value);
    return value;
  }

  _getSetting(key) {
    try {
      if (typeof this.store?.getSetting === 'function') return this.store.getSetting(key);
      if (this.store?.db) {
        const row = this.store.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
        return row ? row.value : null;
      }
    } catch {
      // ignora erro de leitura
    }
    return null;
  }

  _setSetting(key, val) {
    try {
      if (typeof this.store?.setSetting === 'function') {
        this.store.setSetting(key, String(val));
      } else if (this.store?.db) {
        this.store.db
          .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
          .run(key, String(val));
      }
    } catch {
      // ignora erro de persistência
    }
  }

  _loadConfig() {
    const rawToken = this._getSetting('telegram_bot_token');
    const rawEnabled = this._getSetting('telegram_enabled');
    const rawChats = this._getSetting('telegram_allowed_chats');

    this.botToken = rawToken ? this._decrypt(rawToken) : '';
    this.enabled = rawEnabled === 'true' && Boolean(this.botToken);
    if (rawChats) {
      try {
        const parsed = JSON.parse(rawChats);
        if (Array.isArray(parsed)) this.allowedChatIds = parsed.map(String);
      } catch {
        this.allowedChatIds = [];
      }
    }
  }

  onMessage(handler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  getStatus() {
    return {
      enabled: this.enabled,
      configured: Boolean(this.botToken),
      running: this.running,
      botUsername: this.botUsername,
      allowedChatIds: [...this.allowedChatIds],
      lastPollAt: this.lastPollAt,
      lastError: this.lastError,
    };
  }

  /**
   * Atualiza e persiste configuração do Telegram (token criptografado com DPAPI quando disponível).
   */
  configure({ botToken, allowedChatIds, enabled } = {}) {
    if (typeof botToken === 'string') {
      this.botToken = botToken.trim();
      this._setSetting('telegram_bot_token', this.botToken ? this._encrypt(this.botToken) : '');
    }
    if (Array.isArray(allowedChatIds)) {
      this.allowedChatIds = allowedChatIds.map((id) => String(id).trim()).filter(Boolean);
      this._setSetting('telegram_allowed_chats', JSON.stringify(this.allowedChatIds));
    }
    if (typeof enabled === 'boolean') {
      this.enabled = enabled && Boolean(this.botToken);
    } else if (this.botToken && enabled === undefined) {
      this.enabled = true;
    }
    this._setSetting('telegram_enabled', String(this.enabled));
    this.lastError = null;
    return this.getStatus();
  }

  async _callApi(method, payload = null, signal = undefined) {
    if (!this.botToken) throw new Error('Token do Telegram não configurado.');
    const url = `https://api.telegram.org/bot${this.botToken}/${method}`;
    const res = await this.fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: payload ? { 'content-type': 'application/json' } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
      signal,
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.description || `Erro Telegram HTTP ${res.status}`);
    }
    return data.result;
  }

  /**
   * Executa um ciclo único de `getUpdates` (útil também em testes determinísticos).
   */
  async pollOnce() {
    if (!this.enabled || !this.botToken) return [];
    this.abortController = new AbortController();
    const updates = await this._callApi(
      'getUpdates',
      { offset: this.offset, timeout: this.pollTimeoutSec, allowed_updates: ['message'] },
      this.abortController.signal,
    );
    this.lastPollAt = now();
    this.lastError = null;

    const processed = [];
    for (const upd of updates || []) {
      if (typeof upd.update_id === 'number' && upd.update_id >= this.offset) {
        this.offset = upd.update_id + 1;
      }
      const msg = upd.message;
      if (!msg?.text) continue;
      const chatId = String(msg.chat?.id || '');
      if (this.allowedChatIds.length > 0 && !this.allowedChatIds.includes(chatId)) continue;

      const payload = {
        id: String(msg.message_id),
        chatId,
        senderName: [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' '),
        username: msg.from?.username || '',
        text: msg.text.trim(),
        timestamp: msg.date ? new Date(msg.date * 1000).toISOString() : now(),
      };
      processed.push(payload);
      for (const handler of this.handlers) {
        try {
          await handler(payload, this);
        } catch (err) {
          this.lastError = err.message;
        }
      }
    }
    return processed;
  }

  async start() {
    if (!this.enabled || !this.botToken || this.running) return this.getStatus();
    try {
      const me = await this._callApi('getMe');
      this.botUsername = me?.username || null;
    } catch (err) {
      this.lastError = err.message;
      throw err;
    }

    this.running = true;
    this._loop();
    return this.getStatus();
  }

  async _loop() {
    while (this.running && this.enabled) {
      try {
        await this.pollOnce();
      } catch (err) {
        if (!this.running) break;
        this.lastError = err.message;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  stop() {
    this.running = false;
    try {
      this.abortController?.abort();
    } catch {
      // ignora erro de abort
    }
    this.abortController = null;
    return this.getStatus();
  }

  async sendMessage(chatId, text) {
    if (!this.enabled || !this.botToken) throw new Error('Telegram não está habilitado.');
    const target = String(chatId || this.allowedChatIds[0] || '').trim();
    if (!target) throw new Error('Chat ID do Telegram não informado.');
    return this._callApi('sendMessage', { chat_id: target, text: String(text || '').trim() });
  }
}
