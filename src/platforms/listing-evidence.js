// Port of the old OLX same-card verification principle, generalized to both platforms.
import { isAllowedUrl, getPlatform } from './registry.js';

export function listingIdentity(platform, raw) {
  if (!raw || platform === 'lab') return null;
  try {
    const url = new URL(raw, getPlatform(platform).homepage);
    if (!isAllowedUrl(platform,url.href) || url.username || url.password || url.port) return null;
    const match = platform === 'facebook'
      ? url.pathname.match(/^\/marketplace\/item\/(\d{5,})\/?$/)
      : (/(^|\/)(?:editar|edit|anunciar|perfil|meus-anuncios|login|chat)(\/|$)/i.test(url.pathname)||/^(?:chat|anunciar)\./i.test(url.hostname)?null:url.pathname.match(/\/(?:[^/]+-)?(\d{6,})\/?$/));
    if (!match) return null;
    return { id:match[1], url:url.origin+url.pathname.replace(/\/$/,'') };
  } catch { return null; }
}
const normalized = s=>String(s??'').normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('pt-BR');
export function displayedPrices(text) {
  return [...String(text??'').matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?(?!\d|[.,]\d)/gi)]
    .map(m=>Number(m[1].replaceAll('.',''))*100+Number(m[2]||0));
}
export function listingStatus(status) {
  const s=normalized(status).normalize('NFD').replace(/\p{M}/gu,'');
  if(/^(ativo|active|disponivel|em estoque|publicado|published)$/.test(s))return 'active';
  if(/^(rascunho|draft|nao publicado|not published)$/.test(s))return 'draft';
  if(/^(em analise|em revisao|pending|in review|pending review|aguardando aprovacao)$/.test(s))return 'review';
  if(/^(reprovado|rejected|recusado|nao aprovado)$/.test(s))return 'rejected';
  if(/^(vendido|sold)$/.test(s))return 'sold';
  if(/^(pausado|paused|inativo|inactive|indisponivel)$/.test(s))return 'paused';
  return 'unknown';
}
export function cardMatchesProduct(card,{title,priceCents}) {
  if(!normalized(title)||!Number.isSafeInteger(priceCents)||priceCents<=0||normalized(card?.title)!==normalized(title))return false;
  const prices=displayedPrices(card.text);
  return prices.length===1&&prices[0]===priceCents;
}
export function inspectListingCard({platform,expectedUrl,title,priceCents,cards}) {
  const expected=listingIdentity(platform,expectedUrl);
  if(!expected||!Array.isArray(cards))return {verified:false,status:'unknown'};
  // Count all representations of the ID before filtering. A draft/active
  // conflict, even if one card matches the price, cannot prove publication.
  const found=cards.filter(c=>listingIdentity(platform,c.url)?.id===expected.id);
  if(found.length!==1)return {verified:false,status:found.length?'ambiguous':'unknown'};
  const card=found[0],identity=listingIdentity(platform,card.url);
  if(identity.url!==expected.url||!cardMatchesProduct(card,{title,priceCents}))return {verified:false,status:'mismatch'};
  const status=listingStatus(card.status);
  // Explicit status always wins over any derived active flag. Legacy synthetic
  // callers without a status remain supported, but production extractors set it.
  const active=card.active===true&&(card.status===undefined||status==='active');
  return {verified:active,status:active?'active':status,...expected};
}
export function verifyListingCard(input) {
  const result=inspectListingCard(input);
  return result.verified?{id:result.id,url:result.url}:null;
}
// When the submit page has no item URL, an exact title/price alone is not an
// identity. Only a newly observed, uniquely identified active card may qualify.
export function resolveNewListing({platform,title,priceCents,beforeCards,afterCards}) {
  if(!Array.isArray(beforeCards)||!Array.isArray(afterCards))return null;
  const existing=beforeCards.filter(c=>cardMatchesProduct(c,{title,priceCents}));
  // Without an ID a preexisting same-product card cannot be distinguished.
  if(existing.some(c=>!listingIdentity(platform,c.url)))return null;
  const oldIds=new Set(beforeCards.map(c=>listingIdentity(platform,c.url)?.id).filter(Boolean));
  const candidates=afterCards.filter(c=>cardMatchesProduct(c,{title,priceCents})&&listingIdentity(platform,c.url)&&!oldIds.has(listingIdentity(platform,c.url).id));
  if(candidates.length!==1)return null;
  return verifyListingCard({platform,title,priceCents,expectedUrl:candidates[0].url,cards:afterCards});
}
