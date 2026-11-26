import { now, uid } from '../utils.js';
import { redactSecrets } from '../security.js';

function detectPlatformFromMobile({ appPackage = '', title = '', text = '', platform = null } = {}) {
  if (platform === 'olx' || platform === 'facebook') return platform;
  const pkg = String(appPackage || '').toLowerCase();
  const body = `${title} ${text}`.toLowerCase();
  if (pkg.includes('bomnegocio') || pkg.includes('olx') || /\bolx\b/.test(body)) return 'olx';
  if (pkg.includes('facebook') || pkg.includes('orca') || /\bmarketplace\b/.test(body)) return 'facebook';
  return 'lab';
}

function extractBuyerFromNotification(title = '', text = '') {
  const cleanTitle = String(title || '').trim();
  const cleanText = String(text || '').trim();
  const colonIdx = cleanText.indexOf(':');
  if (cleanTitle && !/^(olx|facebook|marketplace|nova mensagem)/i.test(cleanTitle)) {
    return { buyerName: cleanTitle.slice(0, 80), messageText: cleanText.slice(0, 800) };
  }
  if (colonIdx > 1 && colonIdx < 40) {
    return {
      buyerName: cleanText.slice(0, colonIdx).trim(),
      messageText: cleanText.slice(colonIdx + 1).trim().slice(0, 800),
    };
  }
  return { buyerName: 'Comprador', messageText: cleanText.slice(0, 800) };
}

/**
 * Gateway de Companion Mobile (Android Notification Listener, MacroDroid/Tasker/Shortcuts).
 * Permite ingerir notificações de mensagens de compradores e comandos do vendedor
 * compartilhando integralmente o EventHub e o cérebro comercial (NLP/Negociação).
 */
export class MobileCompanionGateway {
  constructor({ store, eventHub = null, nlp = null, negotiation = null, notifications = null } = {}) {
    if (!store) throw new Error('Store é obrigatório para MobileCompanionGateway.');
    this.store = store;
    this.eventHub = eventHub;
    this.nlp = nlp;
    this.negotiation = negotiation;
    this.notifications = notifications;
  }

  async ingestNotification({
    appPackage = '',
    title = '',
    text = '',
    platform = null,
    receivedAt = null,
    notificationId = null,
    listingId = null,
    conversationExternalId = null,
    enqueueReply = false,
  } = {}) {
    const resolvedPlatform = detectPlatformFromMobile({ appPackage, title, text, platform });
    const { buyerName, messageText } = extractBuyerFromNotification(title, text);
    const idempotencyKey = String(notificationId || `mob-${resolvedPlatform}-${uid()}`);

    const hubResult = this.eventHub
      ? this.eventHub.ingest({
          source: 'mobile-companion',
          eventType: 'BuyerNotificationObserved',
          platform: resolvedPlatform,
          idempotencyKey,
          payload: redactSecrets({
            appPackage,
            buyerName,
            preview: messageText,
            receivedAt: receivedAt || now(),
          }),
        })
      : { accepted: true, deduplicated: false };

    if (hubResult.deduplicated) {
      return { ok: true, deduplicated: true, platform: resolvedPlatform, hub: hubResult };
    }

    const publishedListings = this.store
      .listListings()
      .filter((l) => l.platform === resolvedPlatform && l.status === 'published');

    const targetListing = listingId
      ? publishedListings.find((l) => l.id === listingId) || null
      : publishedListings.length === 1
        ? publishedListings[0]
        : null;

    let negotiationOutcome = null;
    let scheduledSyncJob = null;

    if (targetListing && messageText && this.negotiation && conversationExternalId) {
      negotiationOutcome = await this.negotiation.processIncomingBuyerMessage({
        platform: resolvedPlatform,
        productId: targetListing.productId,
        listingId: targetListing.id,
        conversationExternalId: String(conversationExternalId),
        messageExternalId: idempotencyKey,
        buyerName,
        text: messageText,
        enqueueReply: Boolean(enqueueReply),
      });
    } else if (['olx', 'facebook'].includes(resolvedPlatform) && publishedListings.length > 0) {
      const syncKey = `mobile-sync:${resolvedPlatform}:${idempotencyKey}`;
      if (!this.store.getJobByIdempotencyKey(syncKey)) {
        scheduledSyncJob = this.store.addJob({
          platform: resolvedPlatform,
          kind: 'sync-inbox',
          idempotencyKey: syncKey,
          payload: { trigger: 'mobile_notification', buyerName },
        });
      }
    }

    return {
      ok: true,
      deduplicated: false,
      platform: resolvedPlatform,
      buyerName,
      hub: hubResult,
      negotiationOutcome,
      scheduledSyncJob,
    };
  }

  async ingestSellerCommand({
    senderKey = 'mobile-companion',
    messageId = null,
    text = '',
    media = [],
    sourceApp = 'android-shortcut',
  } = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText && (!Array.isArray(media) || media.length === 0)) {
      throw new Error('Comando do vendedor vazio.');
    }
    const resolvedMessageId = String(messageId || `mobcmd-${uid()}`);

    const hubResult = this.eventHub
      ? this.eventHub.ingest({
          source: 'mobile-companion',
          eventType: 'SellerCommandReceived',
          platform: 'system',
          idempotencyKey: resolvedMessageId,
          payload: redactSecrets({ sourceApp, senderKey, hasMedia: Array.isArray(media) && media.length > 0 }),
        })
      : { accepted: true, deduplicated: false };

    if (hubResult.deduplicated) {
      return { ok: true, action: 'duplicate_command', deduplicated: true, hub: hubResult };
    }

    if (!this.nlp) {
      return { ok: true, action: 'event_recorded', hub: hubResult };
    }

    const nlpResult = await this.nlp.handleSellerMessage({
      senderKey: String(senderKey || 'mobile-companion'),
      messageId: resolvedMessageId,
      isFromMe: true,
      text: cleanText,
      media: Array.isArray(media) ? media : [],
    });

    return {
      ok: true,
      ...nlpResult,
      hub: hubResult,
    };
  }
}
