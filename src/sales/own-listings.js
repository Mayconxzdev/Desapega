import { createHash } from 'node:crypto';
import { displayedPrices, listingIdentity, listingStatus } from '../platforms/listing-evidence.js';
import { browserSessionDigest } from '../platforms/marketplace-permission-records.js';
import { extractProductFields } from './nlp.js';

const platforms = ['olx', 'facebook'];
const labels = { olx: 'OLX', facebook: 'Marketplace' };
const pairingKey = reference => 'sales.manual-listing-pair.' + reference;
const linkedKey = productId => 'sales.linked-device.' + productId;
const pairNoticeKey = reference => 'manual-listing-pair:' + reference;
const trackingKey = platform => 'sales.manual-listing-tracking.' + platform;
const signedInput = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
const modelKey = model => signedInput(model).toLocaleLowerCase('pt-BR').replace(/^samsung\s+(?=galaxy\b)/, '').replace(/\s+/g, '');
const supportedPhone = /^(?:iphone|(?:samsung\s+)?galaxy|samsung\s+[asmf]\d|moto|motorola|xiaomi|redmi|poco)\b|^(?:iphone|galaxy|moto|redmi|poco)\s*\d/i;
const phoneCategory = /^(?:celulares(?: e smartphones)?|smartphones?|telefones celulares)$/i;
const accessoryTitle = /^(?:capa|capinha|pel[ií]cula|carregador|bateria|tela|display|suporte|fonte|cabo|caixa|pe[cç]as?)\b|\bcompat[ií]vel com\b/i;
const privateTitle = /https?:\/\/|[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[a-z]{2,}|\b\d{11,}\b|\b(?:imei|cpf|senha|chave pix)\b/i;

export function ownListingScope(store, dataDir, platform) {
  if (!platforms.includes(platform)) return null;
  const account = store.getAccount(platform);
  const sessionDigest = browserSessionDigest(dataDir, platform);
  if (!account?.id || account.status !== 'connected' || !account.hasSession || !sessionDigest) return null;
  return { accountId: account.id, sessionDigest };
}

export function sameOwnListingScope(a, b) {
  return Boolean(a && b && a.accountId === b.accountId && a.sessionDigest === b.sessionDigest);
}

function parseCard(platform, card) {
  const identity = listingIdentity(platform, card?.url);
  if (!identity) return null;
  const host = new URL(identity.url).hostname;
  const officialListingHost = platform === 'facebook'
    ? host === 'www.facebook.com'
    : host === 'olx.com.br' || host === 'www.olx.com.br' || /^[a-z]{2}\.olx\.com\.br$/.test(host);
  return officialListingHost ? identity : null;
}

export function verifiedPhoneCards(platform, cards) {
  if (!platforms.includes(platform) || !Array.isArray(cards)) return [];
  const byId = new Map();
  for (const card of cards) {
    const identity = parseCard(platform, card);
    if (!identity) continue;
    const list = byId.get(identity.id) ?? [];
    list.push({ card, identity });
    byId.set(identity.id, list);
  }
  const verified = [];
  for (const list of byId.values()) {
    if (list.length !== 1) continue;
    const { card, identity } = list[0];
    if (card.visible === false || listingStatus(card.status) !== 'active') continue;
    const title = signedInput(card.title);
    if (title.length < 3 || title.length > 180 || accessoryTitle.test(title) || privateTitle.test(title)) continue;
    const fields = extractProductFields(title);
    const category = signedInput(card.category);
    const isPhone = supportedPhone.test(fields.model) || phoneCategory.test(category);
    if (!isPhone) continue;
    const prices = displayedPrices(card.priceText || card.text);
    if (prices.length !== 1 || !Number.isSafeInteger(prices[0]) || prices[0] <= 0 || prices[0] > 100000000) continue;
    const model = supportedPhone.test(fields.model) ? fields.model : '';
    if (title.length < 5 && !model) continue;
    verified.push({
      platform, externalId: identity.id, url: identity.url, title, priceCents: prices[0],
      model, storage: model ? fields.storage : '', brand: model ? fields.brand : '',
    });
  }
  return verified;
}

function pairingFingerprint(data) {
  if (!data?.model || !data?.storage) return null;
  return modelKey(data.model) + '|' + signedInput(data.storage).toUpperCase().replace(/\s+/g, '');
}

function metadata(candidate, scope) {
  return { ...scope, externalId: candidate.externalId, model: candidate.model, storage: candidate.storage, observedActive: true };
}

function currentManualListing(store, listing, scope) {
  return Boolean(listing?.status === 'published' && listing.data?.manualOrigin && sameOwnListingScope(listing.data.manualOrigin, scope)
    && listing.data.manualOrigin.observedActive === true
    && !store.getSetting('sales.confirmed-sold.' + listing.productId, false));
}

function sameManualProduct(listing, candidate) {
  const known = listing.data.manualOrigin;
  return (!known.model || modelKey(known.model) === modelKey(candidate.model))
    && (!known.storage || signedInput(known.storage).replace(/\s+/g, '') === signedInput(candidate.storage).replace(/\s+/g, ''));
}

// The caller rechecks the scope after the browser read. Never overwrite an ad
// from another account or reactivate one while a local sale is still recorded.
function applyObservation(store, candidate, scope, { create, rebind }) {
  const sameId = store.listListings({ platform: candidate.platform })
    .filter(row => listingIdentity(candidate.platform, row.externalUrl)?.id === candidate.externalId);
  if (sameId.length > 1) return null;
  const listing = sameId[0];
  if (!listing) {
    if (!create) return null;
    const product = store.addProduct({
      title: candidate.title.length < 5 ? candidate.model : candidate.title, price: candidate.priceCents / 100,
      model: candidate.model, storage: candidate.storage, brand: candidate.brand,
    });
    const draft = store.saveListingDraft(product.id, candidate.platform, {
      title: candidate.title, priceCents: candidate.priceCents, manualOrigin: metadata(candidate, scope),
    });
    return { action: 'imported', listing: store.updateListingStatus(draft.id, 'published', candidate.url) };
  }
  if (listing.externalUrl !== candidate.url || listing.status !== 'published' || store.getSetting('sales.confirmed-sold.' + listing.productId, false)) return null;
  const known = listing.data?.manualOrigin;
  if (!known) return create ? { action: 'tracked', listing } : null;
  if (known.accountId !== scope.accountId || known.externalId !== candidate.externalId
    || (!rebind && !sameOwnListingScope(known, scope)) || !sameManualProduct(listing, candidate)) return null;
  if (sameOwnListingScope(known, scope) && known.observedActive === true && listing.data.priceCents === candidate.priceCents && listing.data.title === candidate.title) {
    return { action: 'tracked', listing };
  }
  const updated = store.saveListingDraft(listing.productId, candidate.platform, {
    ...listing.data, title: candidate.title, priceCents: candidate.priceCents, manualOrigin: metadata(candidate, scope),
  });
  return { action: 'updated', listing: updated };
}

function applySnapshot(store, platform, scope, cards, { create, rebind }) {
  const outcomes = verifiedPhoneCards(platform, cards)
    .map(candidate => applyObservation(store, candidate, scope, { create, rebind }))
    .filter(Boolean);
  const observed = new Set(outcomes.map(item => item.listing.id));
  for (const listing of store.listListings({ platform, status: 'published' })) {
    if (observed.has(listing.id) || !currentManualListing(store, listing, scope)) continue;
    store.saveListingDraft(listing.productId, platform, {
      ...listing.data, manualOrigin: { ...listing.data.manualOrigin, observedActive: false },
    });
  }
  return outcomes;
}

export function refreshTrackedManualListings({ store, dataDir, platform, scope, cards, discover = false }) {
  if (!sameOwnListingScope(scope, ownListingScope(store, dataDir, platform))) return [];
  const create = discover && sameOwnListingScope(store.getSetting(trackingKey(platform)), scope);
  return store.transaction(() => applySnapshot(store, platform, scope, cards, { create, rebind: false })
    .filter(item => item.listing.data?.manualOrigin).map(item => item.listing));
}

export function linkedProductIds(store, productId) {
  const peer = store.getSetting(linkedKey(productId), null);
  return typeof peer === 'string' && peer !== productId && store.getSetting(linkedKey(peer), null) === productId
    ? [productId, peer] : [productId];
}

export function collapseLinkedProducts(store, products) {
  const seen = new Set();
  return products.filter(product => {
    const group = linkedProductIds(store, product.id);
    if (group.some(id => seen.has(id))) return false;
    for (const id of group) seen.add(id);
    return true;
  });
}

function priceBRL(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}

function sameSellerRoute(expected, actual) {
  return actual && ['whatsapp', 'telegram'].includes(actual.channel) && String(actual.recipient ?? '').length > 0
    && (!expected || expected.channel === actual.channel && String(expected.recipient) === String(actual.recipient));
}

export class OwnListingsRuntime {
  constructor({ store, config, getAdapter, notifications, authorize }) {
    Object.assign(this, { store, config, getAdapter, notifications, authorize });
    this.inFlight = new Map();
  }

  async sync({ platform = null } = {}) {
    if (platform !== null && !platforms.includes(platform)) throw new Error('Plataforma inválida.');
    const outcomes = [];
    for (const id of platform ? [platform] : platforms) outcomes.push(await this.syncPlatform(id));
    const suggested = this.store.transaction(() => this.suggestPairs());
    return { platforms: outcomes, suggested };
  }

  async syncPlatform(platform) {
    if (this.inFlight.has(platform)) return this.inFlight.get(platform);
    const work = this.readAndImport(platform);
    this.inFlight.set(platform, work);
    try {
      return await work;
    } finally {
      if (this.inFlight.get(platform) === work) this.inFlight.delete(platform);
    }
  }

  async readAndImport(platform) {
    const totals = { platform, imported: 0, updated: 0, tracked: 0 };
    const scope = ownListingScope(this.store, this.config.dataDir, platform);
    if (!scope) return { ...totals, status: 'login_required', reason: 'Conecte a conta e verifique a sessão.' };
    if (this.authorize(platform, 'listListings')?.allowed !== true) {
      return { ...totals, status: 'authorization_required', reason: 'A leitura dos anúncios não está autorizada para esta conta.' };
    }
    try {
      const read = await this.getAdapter(platform).readOwnListingCards({ scope });
      if (read?.verified !== true || !sameOwnListingScope(scope, ownListingScope(this.store, this.config.dataDir, platform))
        || this.authorize(platform, 'listListings')?.allowed !== true) {
        return { ...totals, status: 'blocked', reason: 'Não foi possível verificar a área de anúncios da mesma sessão.' };
      }
      return this.store.transaction(() => {
        for (const observation of applySnapshot(this.store, platform, scope, read.cards, { create: true, rebind: true })) totals[observation.action]++;
        this.store.setSetting(trackingKey(platform), scope);
        this.store.audit('listing.own_import.checked', totals);
        return { ...totals, status: 'checked' };
      });
    } catch {
      this.store.audit('listing.own_import.unavailable', { platform });
      return { ...totals, imported: 0, updated: 0, tracked: 0, status: 'unavailable', reason: 'A leitura dos anúncios não pôde ser concluída.' };
    }
  }

  suggestPairs() {
    if (!this.notifications) return 0;
    const grouped = new Map();
    for (const listing of this.store.listListings({ status: 'published' })) {
      const origin = listing.data?.manualOrigin;
      const fingerprint = pairingFingerprint(origin);
      if (!fingerprint || linkedProductIds(this.store, listing.productId).length !== 1) continue;
      const scope = ownListingScope(this.store, this.config.dataDir, listing.platform);
      if (!currentManualListing(this.store, listing, scope) || this.authorize(listing.platform, 'listListings')?.allowed !== true) continue;
      if (!grouped.has(fingerprint)) grouped.set(fingerprint, { olx: [], facebook: [] });
      grouped.get(fingerprint)[listing.platform].push(listing);
    }
    let suggested = 0;
    for (const { olx, facebook } of grouped.values()) {
      // A choice between multiple similar devices cannot be represented by a yes/no question.
      if (olx.length !== 1 || facebook.length !== 1 || olx[0].productId === facebook[0].productId) continue;
      const pair = [olx[0], facebook[0]];
      const ids = pair.map(listing => listing.id);
      const reference = createHash('sha256').update(JSON.stringify(ids)).digest('hex').slice(0, 12);
      const key = pairingKey(reference);
      if (this.store.getSetting(key)) continue;
      const product = pair[0].data.manualOrigin;
      const rows = pair.map(item => labels[item.platform] + ' · ' + priceBRL(item.data.priceCents) + ' · ' + item.externalUrl);
      this.notifications.enqueue(
        'Estes anúncios são do mesmo aparelho (' + [product.model, product.storage].join(' ') + ')?\n' + rows.join('\n') +
          '\nResponda “Desapega, vincular #' + reference + '” ou “Desapega, separar #' + reference + '”.',
        pairNoticeKey(reference),
      );
      this.store.setSetting(key, { listingIds: ids, state: 'pending' });
      suggested++;
    }
    return suggested;
  }

  answer(text, { replyTarget } = {}) {
    const match = signedInput(text).match(/^desapega[,:]?\s+(vincular|separar)\s+#([a-f0-9]{12})[.!]?$/i);
    if (!match) return null;
    const [action, reference] = match.slice(1).map(x => x.toLowerCase());
    return this.store.transaction(() => {
      const key = pairingKey(reference);
      const question = this.store.getSetting(key);
      const notice = this.store.getOutboxByIdempotencyKey(pairNoticeKey(reference));
      if (!question || !notice || !sameSellerRoute(notice.payload?.route, replyTarget)) {
        return { action: 'manual_link_rejected', reply: 'Não encontrei essa confirmação neste canal.' };
      }
      if (question.state !== 'pending') return { action: 'manual_link_completed', reply: 'Essa confirmação já foi respondida.' };
      if (action === 'separar') {
        this.store.setSetting(key, { ...question, state: 'separate' });
        this.store.cancelOutbox(notice.id, 'Anúncios confirmados como separados.');
        return { action: 'manual_link_separated', reply: 'Certo. Vou acompanhar os anúncios como aparelhos diferentes.' };
      }
      const [a, b] = question.listingIds.map(id => this.store.getListing(id));
      if (!a || !b || a.platform === b.platform || a.productId === b.productId
        || [a, b].some(listing => !currentManualListing(this.store, listing, ownListingScope(this.store, this.config.dataDir, listing.platform))
          || this.authorize(listing.platform, 'listListings')?.allowed !== true
          || linkedProductIds(this.store, listing.productId).length !== 1)
        || pairingFingerprint(a.data.manualOrigin) !== pairingFingerprint(b.data.manualOrigin)) {
        return { action: 'manual_link_rejected', reply: 'Um dos anúncios mudou. Verifique meus anúncios no Desapega antes de vincular.' };
      }
      this.store.setSetting(linkedKey(a.productId), b.productId);
      this.store.setSetting(linkedKey(b.productId), a.productId);
      this.store.setSetting(key, { ...question, state: 'linked' });
      this.store.cancelOutbox(notice.id, 'Vínculo dos anúncios confirmado.');
      this.store.audit('listing.own_import.linked', { listingIds: question.listingIds });
      return { action: 'manual_link_confirmed', reply: 'Vinculei os dois anúncios. Quando você confirmar a venda, vou encerrar ambos.' };
    });
  }
}
