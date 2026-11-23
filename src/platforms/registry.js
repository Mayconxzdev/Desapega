/**
 * Allowed hosts and operation gates. Never infer that "browser automation"
 * authorizes access; account terms and explicit human permission still apply.
 */
export const platforms = Object.freeze({
  olx: {
    id: 'olx', name: 'OLX Brasil', homepage: 'https://www.olx.com.br/',
    allowedHosts: ['olx.com.br'],
    publishing: 'not-validated', inbox: 'not-validated', automaticCommit: false,
  },
  facebook: {
    id: 'facebook', name: 'Facebook Marketplace', homepage: 'https://www.facebook.com/marketplace/',
    allowedHosts: ['facebook.com', 'fb.com'],
    publishing: 'not-validated', inbox: 'not-validated', automaticCommit: false,
  },
  lab: {
    id: 'lab', name: 'Laboratório local', homepage: 'http://127.0.0.1:4177/lab',
    allowedHosts: ['127.0.0.1', 'localhost'],
    publishing: 'simulated', inbox: 'simulated', automaticCommit: true,
  },
});

export function getPlatform(id) {
  const result = platforms[id];
  if (!result) throw new Error(`Plataforma desconhecida: ${id}`);
  return result;
}
export function isAllowedUrl(platformId, address) {
  let url;
  try { url = new URL(address); } catch { return false; }
  if (!['https:', 'http:'].includes(url.protocol)) return false;
  const platform = getPlatform(platformId);
  if (platformId === 'lab') return url.protocol === 'http:' &&
    platform.allowedHosts.includes(url.hostname) && (url.port === '4177' || url.port === '');
  if (url.protocol !== 'https:') return false;
  return platform.allowedHosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`));
}
