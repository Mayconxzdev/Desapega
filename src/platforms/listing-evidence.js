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
  return [...String(text??'').matchAll(/R\$\s*(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?(?![\d.,])/gi)]
    .map(m=>Number(m[1].replaceAll('.',''))*100+Number(m[2]||0));
}
export function verifyListingCard({platform,expectedUrl,title,priceCents,cards}) {
  const expected=listingIdentity(platform,expectedUrl);
  if (!expected || !normalized(title) || !Number.isSafeInteger(priceCents) || priceCents<=0 || !Array.isArray(cards)) return null;
  const found=cards.filter(c=>{
    const id=listingIdentity(platform,c.url);
    if (!id || id.id!==expected.id || id.url!==expected.url) return false;
    if (c.active!==true || normalized(c.title)!==normalized(title)) return false;
    const prices=displayedPrices(c.text);
    return prices.length===1 && prices[0]===priceCents;
  });
  return found.length===1 ? expected : null;
}
