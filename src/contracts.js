import { now, uid } from './utils.js';

export const OPERATION_STATUSES = Object.freeze([
  'pending',
  'ready',
  'running',
  'awaiting_verification',
  'succeeded',
  'failed',
  'blocked',
  'cancelled',
]);

export const FAILURE_CAUSES = Object.freeze({
  NETWORK: 'network',
  DNS: 'dns',
  SELECTOR_CHANGED: 'selector_changed',
  AUTH_CHALLENGE: 'auth_challenge',
  RATE_LIMIT: 'rate_limit',
  VALIDATION: 'validation',
  UNKNOWN: 'unknown',
});

/**
 * Classifica a causa de uma falha para aplicar política de retentativa adequada.
 */
export function classifyFailureCause(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  if (/captcha|2fa|two-factor|challenge|verifique que voc[êe]|bloqueio|login necess[áa]rio/.test(msg)) {
    return FAILURE_CAUSES.AUTH_CHALLENGE;
  }
  if (/err_name_not_resolved|enotfound|dns/.test(msg)) {
    return FAILURE_CAUSES.DNS;
  }
  if (/429|rate.?limit|too many requests|flood/.test(msg)) {
    return FAILURE_CAUSES.RATE_LIMIT;
  }
  if (/timeout|econnreset|econnrefused|network|fetch failed|err_connection/.test(msg)) {
    return FAILURE_CAUSES.NETWORK;
  }
  if (/selector|locator|element not found|não localizado|mapeamento ausente/.test(msg)) {
    return FAILURE_CAUSES.SELECTOR_CHANGED;
  }
  if (/inv[áa]lid|obrigat[óo]ri|não encontrado|removido|não suportado/.test(msg)) {
    return FAILURE_CAUSES.VALIDATION;
  }
  return FAILURE_CAUSES.UNKNOWN;
}

/**
 * Retorna a política de retentativa específica por causa da falha.
 */
export function getRetryPolicy(cause) {
  switch (cause) {
    case FAILURE_CAUSES.NETWORK:
      return { retryable: true, maxAttempts: 4, backoffMs: 1000, countsForCircuit: true };
    case FAILURE_CAUSES.RATE_LIMIT:
      return { retryable: true, maxAttempts: 3, backoffMs: 3000, countsForCircuit: true };
    case FAILURE_CAUSES.DNS:
      return { retryable: true, maxAttempts: 2, backoffMs: 2000, countsForCircuit: true };
    case FAILURE_CAUSES.SELECTOR_CHANGED:
      return { retryable: false, maxAttempts: 1, backoffMs: 0, countsForCircuit: false };
    case FAILURE_CAUSES.AUTH_CHALLENGE:
    case FAILURE_CAUSES.VALIDATION:
      return { retryable: false, maxAttempts: 1, backoffMs: 0, countsForCircuit: false };
    default:
      return { retryable: true, maxAttempts: 2, backoffMs: 1000, countsForCircuit: true };
  }
}

/**
 * Cria um contrato Operation normalizado (Gate C.1).
 */
export function createOperation({
  id = uid(),
  businessKey,
  intent,
  platform,
  accountId = null,
  productId = null,
  preconditions = [],
  risk = 'medium',
  capability = {},
  status = 'pending',
  attempt = 0,
  deadlineAt = null,
  evidenceRefs = [],
  version = 1,
} = {}) {
  if (!businessKey) throw new Error('Operation.businessKey é obrigatório.');
  if (!intent) throw new Error('Operation.intent é obrigatório.');
  if (!platform) throw new Error('Operation.platform é obrigatório.');
  if (!OPERATION_STATUSES.includes(status)) {
    throw new Error(`Status de Operation inválido: ${status}`);
  }
  const timestamp = now();
  return {
    id,
    businessKey,
    intent,
    platform,
    accountId,
    productId,
    preconditions: Array.isArray(preconditions) ? preconditions : [],
    risk,
    capability: capability && typeof capability === 'object' ? capability : {},
    status,
    attempt,
    deadlineAt,
    evidenceRefs: Array.isArray(evidenceRefs) ? evidenceRefs : [],
    version,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Cria um contrato Capability normalizado (Gate C.1).
 */
export function createCapability({
  platform,
  action,
  available = false,
  technicallyVerified = false,
  permitted = false,
  lastCheckedAt = null,
  interfaceFingerprint = null,
  procedureVersion = 1,
  blockedReason = null,
} = {}) {
  if (!platform || !action) {
    throw new Error('Capability.platform e Capability.action são obrigatórios.');
  }
  return {
    platform,
    action,
    available: Boolean(available),
    technicallyVerified: Boolean(technicallyVerified),
    permitted: Boolean(permitted),
    lastCheckedAt: lastCheckedAt || now(),
    interfaceFingerprint,
    procedureVersion,
    blockedReason: blockedReason || null,
  };
}

/**
 * Verifica se uma Capability permite execução autônoma real.
 */
export function isCapabilityExecutable(cap) {
  return Boolean(cap && cap.available && cap.technicallyVerified && cap.permitted && !cap.blockedReason);
}

/**
 * Cria um contrato Verifier para validação independente pós-ação (Gate C.1/C.4).
 */
export function createVerifier({ name, verify }) {
  if (!name || typeof verify !== 'function') {
    throw new Error('Verifier requer name e função verify().');
  }
  return {
    name,
    async run(context) {
      const res = await verify(context);
      return {
        verifier: name,
        verified: Boolean(res?.verified),
        status: res?.status || (res?.verified ? 'verified' : 'unverified'),
        evidenceRef: res?.evidenceRef || null,
        reason: res?.reason || null,
      };
    },
  };
}
