import { assert, textValue } from './utils.js';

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

export function assessOffer(product, offeredCents, approvedMinimumCents = null) {
  assert(product && Number.isSafeInteger(product.priceCents), 'Produto inválido.');
  if (!Number.isSafeInteger(offeredCents) || offeredCents <= 0) {
    return { decision: 'ignore', reason: 'Proposta inválida' };
  }
  if (offeredCents >= product.priceCents) {
    return { decision: 'escalate', reason: 'Fechamento exige autorização humana' };
  }
  if (!Number.isSafeInteger(approvedMinimumCents) || approvedMinimumCents <= 0 || approvedMinimumCents > product.priceCents) {
    return { decision: 'escalate', reason: 'Não há desconto autorizado' };
  }
  if (offeredCents < approvedMinimumCents) {
    return { decision: 'decline_discount', reason: 'Abaixo do mínimo autorizado' };
  }
  return { decision: 'escalate', reason: 'Proposta dentro da faixa, fechamento humano' };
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
  const commercial = store?.getSetting?.('commercial_rules_json', {}) || {};
  const custom = store?.getSetting?.('sales.rules', {}) || {};
  const merged = { ...(typeof commercial === 'object' ? commercial : {}), ...(typeof custom === 'object' ? custom : {}) };
  return {
    ...SALES_POLICY,
    preferredMeetingPlace: textValue(merged.preferredMeetingPlace || merged.meetingPlace || '', 200),
    defaultDiscountPercent: Number.isFinite(Number(merged.defaultDiscountPercent))
      ? Math.max(0, Math.min(50, Number(merged.defaultDiscountPercent)))
      : 0,
    autoReplyEnabled: merged.autoReplyEnabled===undefined||merged.autoReplyEnabled===true,
  };
}
