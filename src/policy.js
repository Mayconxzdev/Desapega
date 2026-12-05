import { assert, safeJsonParse, textValue } from './utils.js';

export const SALES_POLICY = Object.freeze({
  payments: ['pix', 'dinheiro'],
  tradeIns: false,
  paidBoosts: false,
  shareResidentialAddress: false,
  publicMeetingOnly: true,
  humanApprovalForClosing: true,
  humanApprovalForUnspecifiedDiscounts: true,
});

export function validateProduct(input) {
  const title = textValue(input?.title, 90);
  const description = textValue(input?.description, 6000);
  const priceCents = Math.round(Number(input?.price) * 100);
  const errors = [];
  if (title.length < 5) errors.push('O título precisa ter pelo menos 5 caracteres.');
  if (!Number.isSafeInteger(priceCents) || priceCents <= 0) errors.push('Preço inválido.');
  const photos = Array.isArray(input?.photos) ? input.photos : [];
  // An image can be added later, but publish stays blocked until images verified.
  if (photos.length > 20) errors.push('Máximo interno de 20 referências de fotos.');
  if (!Array.isArray(input?.photos) && input?.photos !== undefined) errors.push('Fotos devem ser uma lista.');
  if (errors.length) return { ok: false, errors };
  const optional = {};
  const category = textValue(input?.category, 120);
  const brand = textValue(input?.brand, 60);
  const model = textValue(input?.model, 80);
  const storage = textValue(input?.storage, 40);
  const city = textValue(input?.city, 80);
  const neighborhood = textValue(input?.neighborhood, 80);
  if (category && /^[\p{L}\p{M}][\p{L}\p{M} /&-]{0,119}$/u.test(category)) optional.category = category;
  if (brand) optional.brand = brand;
  if (model) optional.model = model;
  if (storage) optional.storage = storage;
  if (city) optional.city = city;
  if (neighborhood) optional.neighborhood = neighborhood;
  if (input?.batteryHealth !== undefined && input?.batteryHealth !== '' && input?.batteryHealth !== null) {
    const rawBh = String(input.batteryHealth).replace(/[^\d]/g, '');
    const bh = rawBh ? parseInt(rawBh, 10) : NaN;
    if (Number.isFinite(bh) && bh >= 0 && bh <= 100) optional.batteryHealth = bh;
  }
  if (input?.minPrice !== undefined && input?.minPrice !== '' && input?.minPrice !== null) {
    const mp = Math.round(Number(input.minPrice) * 100);
    if (!Number.isSafeInteger(mp) || mp <= 0 || mp > priceCents) return {ok:false,errors:['Limite de negociação inválido.']};
    optional.minPriceCents = mp;
  }

  return {
    ok: true,
    value: {
      title,
      description,
      priceCents,
      photos,
      condition: textValue(input?.condition, 100),
      location: textValue(input?.location, 200) || [neighborhood, city].filter(Boolean).join(', '),
      ...optional,
    },
  };
}

const validMinimum = value => Number.isSafeInteger(value) && value > 0;

export function resolveOfferFloor(priceCents, approvedMinimumCents = null, defaultDiscountPercent = null) {
  if (validMinimum(approvedMinimumCents)) return approvedMinimumCents;
  if (!Number.isFinite(defaultDiscountPercent) || defaultDiscountPercent < 0 || defaultDiscountPercent > 50) return null;
  return Math.ceil(priceCents * (100 - defaultDiscountPercent) / 100);
}

export function assessOffer(product, offeredCents, approvedMinimumCents = null, { defaultDiscountPercent = null, buyerRisk = 0 } = {}) {
  assert(product && Number.isSafeInteger(product.priceCents) && product.priceCents > 0, 'Produto inválido.');
  const { priceCents } = product;
  if (!Number.isSafeInteger(offeredCents) || offeredCents <= 0) {
    return { decision: 'decline', reason: 'Proposta inválida' };
  }
  if (buyerRisk > 0.6) {
    return { decision: 'escalate_human', reason: 'Proposta precisa de revisão de risco' };
  }
  if (offeredCents >= priceCents) {
    return { decision: 'escalate_human', reason: 'Oferta no valor anunciado ou acima' };
  }
  const floor = resolveOfferFloor(priceCents, approvedMinimumCents, defaultDiscountPercent);
  if (floor === null) {
    return { decision: 'escalate_human', reason: 'Não há desconto autorizado' };
  }
  if (floor >= priceCents || (validMinimum(approvedMinimumCents) && offeredCents < floor)) {
    return { decision: 'decline', reason: 'Oferta fora da faixa autorizada' };
  }

  const step = 1000;
  const proposed = Math.max(floor, offeredCents + (priceCents - offeredCents) * 0.4);
  const rounded = Math.round(proposed / step) * step;
  // Keep the rounded quote inside the authorized range and above the private minimum.
  const firstAllowedStep = Math.ceil((floor + (floor === approvedMinimumCents ? 1 : 0)) / step) * step;
  const counterAmountCents = Math.min(priceCents, Math.max(rounded, firstAllowedStep));
  if (counterAmountCents <= offeredCents) return { decision: 'accept' };
  return { decision: 'counter', counterAmountCents };
}

export function prepareListingCopy(product, platform) {
  assert(['olx', 'facebook'].includes(platform), 'Plataforma inválida');
  return {
    title: product.title,
    priceCents: product.priceCents,
    description: [
      product.description,
      product.condition && `Estado: ${product.condition}`,
      'Pagamento: Pix ou dinheiro. Entrega em local público. Não aceito trocas.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    location: product.location,
    ...(typeof product.condition==='string'&&product.condition.trim()?{condition:product.condition}:{}),
    ...(typeof product.brand==='string'&&product.brand.trim()?{brand:product.brand}:{}),
    ...(typeof product.category==='string'&&product.category.trim()?{category:product.category}:{}),
    photos: [...product.photos],
    platform,
  };
}

export function canCommitLiveAction({ platform, approved, validatedAdapter, complianceApproved }) {
  return platform === 'lab' || Boolean(approved && validatedAdapter && complianceApproved);
}

/**
 * Retorna a política efetiva combinando SALES_POLICY imutável com preferências operacionais salvas.
 */
export function getEffectivePolicy(store = null) {
  const savedCommercial = store?.getSetting?.('commercial_rules_json', {});
  const commercial = typeof savedCommercial === 'string' ? safeJsonParse(savedCommercial) : savedCommercial;
  const custom = store?.getSetting?.('sales.rules', {}) || {};
  const merged = { ...(typeof commercial === 'object' ? commercial : {}), ...(typeof custom === 'object' ? custom : {}) };
  const discount = merged.defaultDiscountPercent;
  const hasDiscount = typeof discount === 'number' || (typeof discount === 'string' && discount.trim() !== '');
  return {
    ...SALES_POLICY,
    preferredMeetingPlace: textValue(merged.preferredMeetingPlace || merged.meetingPlace || '', 200),
    defaultDiscountPercent: hasDiscount && Number.isFinite(Number(discount))
      ? Math.max(0, Math.min(50, Number(discount)))
      : null,
    autoReplyEnabled: merged.autoReplyEnabled===undefined||merged.autoReplyEnabled===true,
  };
}
