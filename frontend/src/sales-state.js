export const MARKETPLACES = [
  { id: 'olx', name: 'OLX', setupStep: 'C', host: 'olx.com.br' },
  { id: 'facebook', name: 'Facebook Marketplace', setupStep: 'D', host: 'facebook.com' },
];

export function verifiedSession(account) {
  return account?.status === 'connected' && account.hasSession === true;
}

export function channelConnections(data) {
  const whatsapp = data?.whatsapp;
  const telegram = data?.telegram;
  return {
    whatsapp: data?.readiness?.channels?.whatsapp ?? (whatsapp?.connected === true || whatsapp?.status === 'connected'),
    telegram: data?.readiness?.channels?.telegram ?? (
      telegram?.enabled === true && telegram?.running === true && telegram.allowedChatIds?.length > 0
    ),
  };
}

export function marketplaceLink(platform, value) {
  const host = MARKETPLACES.find(market => market.id === platform)?.host;
  if (!host || typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (url.hostname !== host && !url.hostname.endsWith('.' + host)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function verifiedListing(listing) {
  return ['published', 'active'].includes(listing.status) &&
    Boolean(marketplaceLink(listing.platform, listing.externalUrl)) && !listing.confirmedSold;
}

export function accountPresentation(account) {
  if (verifiedSession(account)) return { status: 'verified', label: 'Sessão verificada' };
  if (account?.status === 'impedimento_externo' || account?.status === 'blocked') {
    return { status: 'impedimento_externo', label: 'Acesso bloqueado' };
  }
  if (account?.hasSession || account?.status === 'connected' || account?.status === 'assisted_required') {
    return { status: 'warning', label: 'Sessão a verificar' };
  }
  return { status: 'not_connected', label: 'Sem sessão verificada' };
}
