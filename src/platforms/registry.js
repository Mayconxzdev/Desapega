/**
 * Registro de plataformas suportadas, hosts permitidos e portões de operação.
 * Nunca inferir que "automação de navegador" autoriza acesso irrestrito;
 * termos da conta e permissão humana explícita continuam obrigatórios.
 */
export const platforms = Object.freeze({
  olx: {
    id: 'olx',
    name: 'OLX Brasil',
    homepage: 'https://www.olx.com.br/',
    sellingUrl: 'https://www.olx.com.br/perfil/meus-anuncios',
    publishUrl: 'https://www.olx.com.br/anunciar',
    inboxUrl: 'https://chat.olx.com.br/',
    allowedHosts: ['olx.com.br'],
    publishing: 'not-validated',
    inbox: 'not-validated',
    automaticCommit: false,
  },
  facebook: {
    id: 'facebook',
    name: 'Facebook Marketplace',
    homepage: 'https://www.facebook.com/marketplace/',
    sellingUrl: 'https://www.facebook.com/marketplace/you/selling',
    publishUrl: 'https://www.facebook.com/marketplace/create/item',
    inboxUrl: 'https://www.facebook.com/marketplace/inbox',
    allowedHosts: ['facebook.com', 'fb.com'],
    publishing: 'not-validated',
    inbox: 'not-validated',
    automaticCommit: false,
  },
  lab: {
    id: 'lab',
    name: 'Laboratório local',
    homepage: 'http://127.0.0.1:4177/lab',
    sellingUrl: 'http://127.0.0.1:4177/lab#listings',
    publishUrl: 'http://127.0.0.1:4177/lab',
    inboxUrl: 'http://127.0.0.1:4177/lab#inbox',
    allowedHosts: ['127.0.0.1', 'localhost'],
    publishing: 'simulated',
    inbox: 'simulated',
    automaticCommit: true,
  },
});

/**
 * Retorna os metadados da plataforma pelo identificador.
 * @param {string} id
 */
export function getPlatform(id) {
  const result = platforms[id];
  if (!result) throw new Error(`Plataforma desconhecida: ${id}`);
  return result;
}

/**
 * Valida se uma URL pertence exatamente aos hosts permitidos da plataforma,
 * bloqueando domínios similares de phishing e protocolos inseguros.
 * @param {string} platformId
 * @param {string} address
 * @returns {boolean}
 */
export function isAllowedUrl(platformId, address) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (!['https:', 'http:'].includes(url.protocol)) return false;
  const platform = getPlatform(platformId);
  if (platformId === 'lab') {
    const labPort = String(process.env.DESAPEGA_PORT || '4177');
    return (
      url.protocol === 'http:' &&
      platform.allowedHosts.includes(url.hostname) &&
      !url.username && !url.password &&
      (url.port || '80') === labPort
    );
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  return platform.allowedHosts.some(
    (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
  );
}
