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
  return {
    ok: true,
    value: {
      title,
      description,
      priceCents,
      photos,
      condition: textValue(input?.condition, 100),
      location: textValue(input?.location, 200),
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
  if (approvedMinimumCents === null) {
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
  const custom = store?.getSetting?.('sales.rules', {}) || {};
  return {
    ...SALES_POLICY,
    preferredMeetingPlace: textValue(custom.preferredMeetingPlace || '', 200),
    defaultDiscountPercent: Number.isFinite(Number(custom.defaultDiscountPercent))
      ? Math.max(0, Math.min(50, Number(custom.defaultDiscountPercent)))
      : 0,
    autoReplyEnabled: Boolean(custom.autoReplyEnabled),
  };
}
