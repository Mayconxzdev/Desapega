/**
 * Cliente HTTP centralizado para comunicação com o backend local do Desapega.
 * Utiliza cookies HttpOnly (desapega_session) quando servido pelo próprio backend
 * em http://127.0.0.1:4177.
 */

const API_BASE = '';

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'same-origin',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : await res.text().catch(() => '');

  if (!res.ok) {
    const msg = (data && data.error) || `Erro HTTP ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return data;
}

export const api = {
  // Saúde e Visão Geral
  health: () => request('/api/health'),
  overview: () => request('/api/overview'),

  // Diagnóstico, Provisionamento e Setup Inicial
  getDiagnostics: () => request('/api/diagnostics'),
  probeExtension: () => request('/api/extension/probe', {method:'POST',body:'{}'}),
  runDiagnostics: () => request('/api/diagnostics/run', { method: 'POST', body: '{}' }),
  createSupportReport: () => request('/api/diagnostics/support-report', { method: 'POST', body: '{}' }),
  getProvisionStatus: () => request('/api/provision/status'),
  listBrowsers: (platform = '') =>
    request(`/api/browsers${platform ? `?platform=${encodeURIComponent(platform)}` : ''}`),
  runProvision: (payload = {}) =>
    request('/api/provision/run', { method: 'POST', body: JSON.stringify(payload) }),
  provisionBrowser: (payload = {}) =>
    request('/api/provision/browser', { method: 'POST', body: JSON.stringify(payload) }),
  getSetupStatus: () => request('/api/setup/status'),
  getSetupReadiness: () => request('/api/setup/readiness'),
  completeSetup: (payload = {}) =>
    request('/api/setup/complete', { method: 'POST', body: JSON.stringify(payload) }),
  saveSetupRules: (rules) =>
    request('/api/setup/rules', { method: 'POST', body: JSON.stringify(rules) }),

  // Contas (OLX / Facebook)
  listAccounts: () => request('/api/accounts'),
  connectAccount: (platform, payload = {}) =>
    request(`/api/accounts/connect/${encodeURIComponent(platform)}`, { method: 'POST', body: JSON.stringify(payload) }),
  finishLoginAccount: (platform) =>
    request(`/api/accounts/finish-login/${encodeURIComponent(platform)}`, { method: 'POST', body: '{}' }),
  checkAccount: (platform) =>
    request(`/api/accounts/check/${encodeURIComponent(platform)}`, { method: 'POST', body: '{}' }),
  disconnectAccount: (platform) =>
    request(`/api/accounts/${encodeURIComponent(platform)}`, { method: 'DELETE' }),

  // WhatsApp & Telegram
  whatsappStatus: () => request('/api/whatsapp/status'),
  whatsappConnect: (payload = {}) =>
    request('/api/whatsapp/connect', { method: 'POST', body: JSON.stringify(payload) }),
  whatsappPair: (payloadOrPhone) => {
    const body =
      typeof payloadOrPhone === 'string'
        ? { phoneNumber: payloadOrPhone }
        : payloadOrPhone;
    return request('/api/whatsapp/pair', { method: 'POST', body: JSON.stringify(body) });
  },
  whatsappDisconnect: (payload = {}) =>
    request('/api/whatsapp/disconnect', { method: 'POST', body: JSON.stringify(payload) }),
  whatsappRepairSession: () =>
    request('/api/whatsapp/repair-session', { method: 'POST', body: JSON.stringify({ confirm:true }) }),
  whatsappTest: (payload = {}) =>
    request('/api/whatsapp/test', { method: 'POST', body: JSON.stringify(payload) }),
  salesConfig:()=>request('/api/sales/config'),
  saveSalesConfig:payload=>request('/api/sales/config',{method:'POST',body:JSON.stringify(payload)}),
  setLiveMode: (payload = {}) =>
    request('/api/sales/live-mode', { method: 'POST', body: JSON.stringify(payload) }),
  telegramStatus: () => request('/api/telegram/status'),
  telegramConfig: (payload) =>
    request('/api/telegram/config', { method: 'POST', body: JSON.stringify(payload) }),

  // Produtos & Uploads
  listProducts: () => request('/api/products'),
  createProduct: (product) =>
    request('/api/products', { method: 'POST', body: JSON.stringify(product) }),
  uploadImage: (payload) =>
    request('/api/uploads', { method: 'POST', body: JSON.stringify(payload) }),

  // Anúncios & Fila de Trabalho
  listListings: () => request('/api/listings'),
  discoverListings: () => request('/api/listings/discover', { method: 'POST', body: '{}' }),
  pauseListing: (id) =>
    request(`/api/listings/${encodeURIComponent(id)}/pause`, { method: 'POST', body: '{}' }),
  resumeListing:id=>request('/api/listings/'+encodeURIComponent(id)+'/resume',{method:'POST',body:'{}'}),
  editListing:(id,patch)=>request('/api/listings/'+encodeURIComponent(id)+'/edit',{method:'POST',body:JSON.stringify({patch})}),
  markListingSold: (id) =>
    request(`/api/listings/${encodeURIComponent(id)}/sold`, { method: 'POST', body: '{}' }),
  prepareJobs: (productId, platforms) =>
    request('/api/jobs/prepare', {
      method: 'POST',
      body: JSON.stringify({ productId, platforms }),
    }),
  runJobs: () => request('/api/jobs/run', { method: 'POST', body: '{}' }),
  pauseWorker: () => request('/api/worker/pause', { method: 'POST', body: '{}' }),
  resumeWorker: () => request('/api/worker/resume', { method: 'POST', body: '{}' }),

  // Conversas & Aprovações
  listConversations: () => request('/api/conversations'),
  getMessages: (conversationId) =>
    request(`/api/conversations/${encodeURIComponent(conversationId)}/messages`),
  replyConversation: (conversationId, body) =>
    request(`/api/conversations/${encodeURIComponent(conversationId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  listApprovals: () => request('/api/approvals'),
  resolveApproval: (id, decision, note = '') =>
    request(`/api/approvals/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),

  // IA & Backups
  aiStatus: () => request('/api/ai/status'),
  startFreeCloudOAuth: consent=>request('/api/ai/free-cloud/oauth/start',{method:'POST',body:JSON.stringify({consent})}),
  freeCloudOAuthStatus: ()=>request('/api/ai/free-cloud/oauth/status'),
  cancelFreeCloudOAuth: ()=>request('/api/ai/free-cloud/oauth/cancel',{method:'POST',body:'{}'}),
  connectFreeCloud: (apiKey,consent,options={}) => request('/api/ai/free-cloud/connect',{method:'POST',body:JSON.stringify({apiKey,consent,...options})}),
  testFreeCloud: () => request('/api/ai/free-cloud/test',{method:'POST',body:'{}'}),
  disconnectFreeCloud: () => request('/api/ai/free-cloud/disconnect',{method:'POST',body:'{}'}),
  aiProvisionStatus: () => request('/api/ai/provision/status'),
  aiProvision: (payload = {}) => request('/api/ai/provision', {method:'POST',body:JSON.stringify(payload)}),
  aiConfig: (payload) =>
    request('/api/ai/config', { method: 'POST', body: JSON.stringify(payload) }),
  aiModels: () => request('/api/ai/models').catch(() => null),
  aiEval: () => request('/api/ai/benchmark', { method: 'POST', body: '{}' }).catch(() => null),
  capabilities: () => request('/api/capabilities').catch(() => null),
  getCooperativeStatus: () => request('/api/cooperative/status').catch(() => null),
  getCooperativeMethods: () => request('/api/cooperative/methods').catch(() => null),
  getEventHubStatus: () => request('/api/events/hub').catch(() => null),
  getExtensionStatus: () => request('/api/extension/status').catch(() => null),
  getCompanionSetup: () => request('/api/extension/setup'),
  prepareCompanion: payload => request('/api/extension/setup',{method:'POST',body:JSON.stringify(payload)}),
  openCompanionBrowser: payload => request('/api/extension/open-browser',{method:'POST',body:JSON.stringify({...payload,confirm:true})}),
  registerNativeMessagingHost: payload =>
    request('/api/extension/register-native-host', { method:'POST', body:JSON.stringify(payload) }),
  registerExtensionManifests: (payload = {}) =>
    request('/api/extension/register-manifests', { method: 'POST', body: JSON.stringify(payload) }),
  getTransportMatrix: () => request('/api/cooperative/transports').catch(() => null),
  ingestMobileNotification: (payload = {}) =>
    request('/api/mobile/notification', { method: 'POST', body: JSON.stringify(payload) }),
  ingestEmailNotification: (payload = {}) =>
    request('/api/email/ingest', { method: 'POST', body: JSON.stringify(payload) }),
  planCooperativeTask: (payload = {}) =>
    request('/api/cooperative/plan', { method: 'POST', body: JSON.stringify(payload) }),
  rollbackCooperativeSkill: (payload = {}) =>
    request('/api/cooperative/skills/rollback', { method: 'POST', body: JSON.stringify(payload) }),
  listBackups: () => request('/api/backups'),
  createBackup: () => request('/api/backups/create', { method: 'POST', body: '{}' }),
  restoreBackup: (filePath) =>
    request('/api/backups/restore', { method: 'POST', body: JSON.stringify({ filePath }) }),

  integrationStatus: () => request('/api/integrations/status'),
  integrationConfig: (payload) => request('/api/integrations/config', {method:'POST',body:JSON.stringify(payload)}),
  integrationProbe: (provider) => request('/api/integrations/mcp/probe', {method:'POST',body:JSON.stringify({provider})}),
  createLabSkill: () => request('/api/integrations/lab-skill', {method:'POST',body:'{}'}),
  compileBrowserLearn: (skillId) => request('/api/integrations/browserlearn/compile', {method:'POST',body:JSON.stringify({skillId})}),
  importBrowserLearn: (workflow) => request('/api/integrations/browserlearn/import', {method:'POST',body:JSON.stringify({workflow})}),
  exportUiVision: (skillId) => request('/api/integrations/uivision/export', {method:'POST',body:JSON.stringify({skillId})}),

  // Ferramentas Avançadas (Teach Studio)
  listSkills: () => request('/api/skills'),
  teachActive: () => request('/api/teach/active'),
  teachStart: (platform, operation) =>
    request('/api/teach/start', {
      method: 'POST',
      body: JSON.stringify({ platform, operation }),
    }),
  teachStop: (runId) =>
    request('/api/teach/stop', { method: 'POST', body: JSON.stringify({ runId }) }),
  reviewSkill: (id) =>
    request(`/api/skills/${encodeURIComponent(id)}/review`, { method: 'POST', body: '{}' }),
  testSkill: (id) =>
    request(`/api/teach/skills/${encodeURIComponent(id)}/test`, { method: 'POST', body: '{}' }),
  rollbackSkill: (id) =>
    request(`/api/teach/skills/${encodeURIComponent(id)}/rollback`, { method: 'POST', body: '{}' }),
  replayLab: (skillId, params) =>
    request('/api/lab/replay', { method: 'POST', body: JSON.stringify({ skillId, params }) }),
};

/**
 * Converte File do navegador em payload base64 para /api/uploads.
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({
        filename: file.name,
        mimeType: file.type,
        dataBase64: base64,
      });
    };
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem'));
    reader.readAsDataURL(file);
  });
}

/**
 * Formata valores monetários em BRL (R$).
 */
export function formatBRL(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/**
 * Formata data/hora ISO em pt-BR curto.
 */
export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
