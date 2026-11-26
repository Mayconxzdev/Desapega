import { uid } from '../utils.js';
import { redactSecrets } from '../security.js';

function detectPlatform(from = '', subject = '', text = '') {
  const combined = `${from}\n${subject}\n${text}`.toLowerCase();
  if (/olx\.com\.br|\bolx\b/.test(combined)) return 'olx';
  if (/facebookmail\.com|facebook\.com\/marketplace|\bmarketplace\b/.test(combined)) return 'facebook';
  return 'lab';
}

function extractVerifiedListingUrl(platform, text = '') {
  const str = String(text || '');
  if (platform === 'olx') {
    const m = str.match(/https:\/\/(?:[a-z0-9-]+\.)?olx\.com\.br\/[^\s"'<>]+/i);
    return m ? m[0] : null;
  }
  if (platform === 'facebook') {
    const m = str.match(/https:\/\/(?:www\.)?facebook\.com\/marketplace\/item\/\d+[^\s"'<>]*/i);
    return m ? m[0] : null;
  }
  return null;
}

/**
 * Parser e ingestor passivo de notificações por e-mail da OLX Brasil e Facebook Marketplace.
 * Atua como fonte independente (`email-intake`) para evidência de publicação e gatilho
 * imediato de leitura de inbox, sem substituir verificação direta da plataforma.
 */
export class EmailIntakeParser {
  constructor({ store, eventHub = null } = {}) {
    if (!store) throw new Error('Store é obrigatório para EmailIntakeParser.');
    this.store = store;
    this.eventHub = eventHub;
  }

  parseNotificationEmail({ from = '', subject = '', text = '', messageId = null } = {}) {
    const subj = String(subject || '').trim();
    const body = String(text || '').trim();
    const platform = detectPlatform(from, subj, body);
    const combined = `${subj}\n${body}`;

    let kind = 'unknown';
    if (/nova\s+mensagem|respondeu|enviou\s+uma\s+mensagem|interessado|chat/i.test(combined)) {
      kind = 'buyer_message';
    } else if (/an[uú]ncio\s+(?:aprovado|publicado|no\s+ar)|est[aá]\s+ativo|publicado\s+no\s+marketplace/i.test(combined)) {
      kind = 'listing_published';
    }

    const listingUrl = extractVerifiedListingUrl(platform, body);
    const titleMatch = subj.match(/["""']([^"""']{3,100})["""']/);
    const listingTitle = titleMatch ? titleMatch[1].trim() : null;

    return {
      messageId: messageId ? String(messageId) : null,
      platform,
      kind,
      listingUrl,
      listingTitle,
      preview: body.slice(0, 400),
    };
  }

  ingestEmail(raw = {}) {
    const parsed = this.parseNotificationEmail(raw);
    const idempotencyKey = parsed.messageId || `email-${parsed.platform}-${uid()}`;

    const hubResult = this.eventHub
      ? this.eventHub.ingest({
          source: 'email-intake',
          eventType:
            parsed.kind === 'buyer_message'
              ? 'EmailBuyerMessageNotified'
              : parsed.kind === 'listing_published'
                ? 'EmailListingPublishedObserved'
                : 'EmailNotificationObserved',
          platform: parsed.platform,
          idempotencyKey,
          payload: redactSecrets({
            kind: parsed.kind,
            listingUrl: parsed.listingUrl,
            listingTitle: parsed.listingTitle,
            preview: parsed.preview,
          }),
        })
      : { accepted: true, deduplicated: false };

    if (hubResult.deduplicated) {
      return { ok: true, deduplicated: true, parsed, hub: hubResult };
    }

    let scheduledSyncJob = null;
    if (parsed.kind === 'buyer_message' && ['olx', 'facebook'].includes(parsed.platform)) {
      const hasPublished = this.store
        .listListings()
        .some((l) => l.platform === parsed.platform && l.status === 'published');
      if (hasPublished) {
        const syncKey = `email-sync:${parsed.platform}:${idempotencyKey}`;
        if (!this.store.getJobByIdempotencyKey(syncKey)) {
          scheduledSyncJob = this.store.addJob({
            platform: parsed.platform,
            kind: 'sync-inbox',
            idempotencyKey: syncKey,
            payload: { trigger: 'email_intake', listingTitle: parsed.listingTitle },
          });
        }
      }
    }

    return {
      ok: true,
      deduplicated: false,
      parsed,
      hub: hubResult,
      scheduledSyncJob,
    };
  }
}
