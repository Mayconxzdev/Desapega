import { cardMatchesProduct, inspectListingCard, listingIdentity } from './listing-evidence.js';

export function inspectNewPublication({ platform, draft, beforeCards, afterCards }) {
  if (!Array.isArray(beforeCards) || !Array.isArray(afterCards)) return null;
  if (beforeCards.some(card => cardMatchesProduct(card, draft) && !listingIdentity(platform, card.url))) return null;
  const previous = new Set(beforeCards.map(card => listingIdentity(platform, card.url)?.id).filter(Boolean));
  const candidates = afterCards.filter(card => {
    const identity = listingIdentity(platform, card.url);
    return identity && !previous.has(identity.id) && cardMatchesProduct(card, draft);
  });
  if (candidates.length !== 1) return null;
  const result = inspectListingCard({ platform, expectedUrl: candidates[0].url, cards: afterCards, title:draft.title, priceCents:draft.priceCents });
  return result.id ? result : null;
}
