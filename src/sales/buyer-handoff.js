import { resolveOfferFloor } from '../policy.js';
import { conversationUrl } from '../platforms/conversation-runtime.js';
import { sellerPrice } from './seller-intake.js';

const handoffKey = id => 'sales.buyer-handoff.' + id;
const acceptance = /^(?:fecho|aceito|levo|fico)(?: por)?\s+(?:r\$\s*)?(\d[\d.,]*\d)(?:\s+(?:no pix|em dinheiro|à vista|reais))?[.!]?$/iu;
const priceInReply = /R\$\s*[\d.,]+/giu;

export function buyerHandoffPending(store, conversationId) {
  return Boolean(conversationId && store.getSetting(handoffKey(conversationId), null));
}

export function acceptedBuyerPrice({ text, history, priceCents, minimum, defaultDiscountPercent, buyerRisk }) {
  if (buyerRisk > 0.6 || !Number.isSafeInteger(priceCents) || priceCents <= 0) return null;
  const line = String(text).trim().replace(/\s+/g, ' ');
  const explicit = line.match(acceptance);
  let price;
  if (explicit) {
    price = sellerPrice('R$ ' + explicit[1]);
  } else if (/^aceito o (?:preço|valor) anunciado[.!]?$/iu.test(line)) {
    price = priceCents;
  } else if (/^(?:fechado|combinado|aceito(?: o (?:valor|preço))?)[.!]?$/iu.test(line)) {
    const previous = history.at(-1);
    if (previous?.direction !== 'outbound' || !['sent', 'delivered', 'verified'].includes(previous.status)) return null;
    const quotes = [...String(previous.body).matchAll(priceInReply)];
    if (quotes.length !== 1) return null;
    price = sellerPrice(quotes[0][0]);
  }
  if (!Number.isSafeInteger(price) || price <= 0 || price > priceCents) return null;
  if (price === priceCents) return price;
  const floor = resolveOfferFloor(priceCents, minimum, defaultDiscountPercent);
  return floor !== null && price >= floor ? price : null;
}

export function recordBuyerHandoff({ store, notifications, conversation, listing, title, priceCents, formatPrice }) {
  const url = conversationUrl(conversation.platform, conversation.externalId);
  if (!url || !notifications || buyerHandoffPending(store, conversation.id)) return false;
  const platformName = conversation.platform === 'olx' ? 'OLX' : 'Facebook Marketplace';
  notifications.enqueue(
    `Comprador aceitou ${formatPrice(priceCents)} por ${title} na ${platformName}. Abra a conversa para combinar dia e local:\n${url}`,
    'buyer-handoff:' + conversation.id,
  );
  store.setSetting(handoffKey(conversation.id), { listingId: listing.id, acceptedPriceCents: priceCents });
  store.audit('sales.buyer_handoff', { conversationId: conversation.id, listingId: listing.id, platform: conversation.platform });
  return true;
}
