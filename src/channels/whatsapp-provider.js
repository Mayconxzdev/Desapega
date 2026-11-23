/**
 * Contrato de provedor WhatsApp (Gate B.1) + trava de provedor único ativo por sessão
 * + gerenciador de fallback exclusivo (nunca simultâneo).
 */

export const BAILEYS_PINNED_PACKAGE_VERSION = '6.7.24';

/**
 * Interface base para provedores de canal WhatsApp.
 */
export class WhatsAppProvider {
  constructor(id = 'unknown') {
    this.providerId = id;
  }

  getStatus() {
    throw new Error('Método getStatus() não implementado pelo provedor.');
  }

  async connect() {
    throw new Error('Método connect() não implementado pelo provedor.');
  }

  onMessage() {
    throw new Error('Método onMessage() não implementado pelo provedor.');
  }

  async send() {
    throw new Error('Método send() não implementado pelo provedor.');
  }

  async disconnect() {
    throw new Error('Método disconnect() não implementado pelo provedor.');
  }
}

/**
 * Trava em processo para garantir que apenas um provedor ativo opere uma sessão por vez.
 * Impede colisão de sockets Baileys / Web na mesma conta.
 */
export class SingleActiveProviderLock {
  constructor() {
    this.activeBySession = new Map();
  }

  acquire(sessionKey = 'default', providerId) {
    const key = String(sessionKey || 'default');
    const current = this.activeBySession.get(key);
    if (current && current !== providerId) {
      throw new Error(
        `Já existe um provedor WhatsApp ativo (${current}) para a sessão "${key}". Desconecte-o antes de ativar "${providerId}".`,
      );
    }
    this.activeBySession.set(key, providerId);
    return true;
  }

  release(sessionKey = 'default', providerId) {
    const key = String(sessionKey || 'default');
    const current = this.activeBySession.get(key);
    if (!current || current === providerId) {
      this.activeBySession.delete(key);
      return true;
    }
    return false;
  }

  getActive(sessionKey = 'default') {
    return this.activeBySession.get(String(sessionKey || 'default')) || null;
  }
}

export const globalProviderLock = new SingleActiveProviderLock();

/**
 * Gerencia fallback exclusivo de canal (Baileys -> WhatsApp Web Assistido -> Telegram),
 * garantindo que nunca operem simultaneamente na mesma sessão e registrando limitações.
 */
export class ExclusiveChannelFallback {
  constructor({ store = null } = {}) {
    this.store = store;
    this.activeChannel = 'baileys';
    this.history = [];
  }

  getActiveChannel() {
    return this.activeChannel;
  }

  async switchTo(targetChannel, { baileys = null, telegram = null, reason = '' } = {}) {
    const allowed = new Set(['baileys', 'whatsapp_web_assisted', 'telegram']);
    if (!allowed.has(targetChannel)) {
      throw new Error(`Canal de fallback inválido: ${targetChannel}`);
    }

    if (targetChannel !== 'baileys' && baileys) {
      await baileys.disconnect().catch(() => {});
    }
    if (targetChannel !== 'telegram' && telegram) {
      telegram.stop?.();
    }

    const prev = this.activeChannel;
    this.activeChannel = targetChannel;
    const limitation =
      targetChannel === 'whatsapp_web_assisted'
        ? 'WhatsApp Web assistido exige navegador aberto e confirmação manual; Baileys desativado para evitar conflito.'
        : targetChannel === 'telegram'
          ? 'Fallback exclusivo para Telegram; respostas via WhatsApp ficam pausadas.'
          : 'Baileys ativo como canal principal.';

    const entry = { from: prev, to: targetChannel, reason, limitation, at: new Date().toISOString() };
    this.history.push(entry);
    this.store?.audit?.('channel.fallback.switched', entry);
    return entry;
  }
}
