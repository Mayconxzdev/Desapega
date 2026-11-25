import { now, uid } from './utils.js';
import { redactSecrets } from './security.js';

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
 * Taxonomia normativa de falhas (docs/CONTRATOS_E_ARQUITETURA.md §4).
 */
export const NORMATIVE_FAILURE_CLASSES = Object.freeze({
  INPUT_MISSING: 'input_missing',
  AMBIGUOUS: 'ambiguous',
  LOCATOR_CHANGED: 'locator_changed',
  UNSUPPORTED_FORM: 'unsupported_form',
  MODEL_UNAVAILABLE: 'model_unavailable',
  DEPENDENCY_UNHEALTHY: 'dependency_unhealthy',
  BROWSER_CRASH: 'browser_crash',
  NETWORK_TRANSIENT: 'network_transient',
  QUOTA: 'quota',
  AUTH_REQUIRED: 'auth_required',
  PERMISSION_DENIED: 'permission_denied',
  IDENTITY_MISMATCH: 'identity_mismatch',
  COMMIT_UNCERTAIN: 'commit_uncertain',
  STALE_VERSION: 'stale_version',
});

export const CAPABILITY_MODES = Object.freeze(['observe', 'plan', 'execute', 'verify']);

export const DOMAIN_EVENT_TYPES = Object.freeze([
  'SellerMessageReceived',
  'MediaReady',
  'ProductRecorded',
  'PublishRequested',
  'ObservationProduced',
  'PlanProposed',
  'StepVerified',
  'TechnicalFailure',
  'EffectUncertain',
  'ListingVerified',
  'BuyerMessageReceived',
  'ReplyRequested',
  'OfferReceived',
  'SellerDecisionRecorded',
  'FactRequested',
  'FactConfirmed',
  'SaleConfirmed',
  'ListingUpdateRequested',
  'ProcedureCandidateCreated',
  'ProcedureQualified',
  'CapabilityHealthChanged',
  'NotificationQueued',
]);

/**
 * Classifica uma falha na taxonomia normativa de 14 classes.
 */
export function classifyNormativeFailure(error) {
  const code = String(error?.code || '').toUpperCase();
  const msg = String(error?.message || error || '').toLowerCase();
  if (code === 'OBSERVATION_CONFLICT' || /discordam|amb[ií]gu/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.AMBIGUOUS;
  }
  if (code === 'OBSERVATION_DRIFT' || /stale|obsolet|mudou durante|vers[ãa]o anterior/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.STALE_VERSION;
  }
  if (code === 'PERMISSION_DENIED' || /fora do dom[ií]nio|n[ãa]o autorizad|permiss[ãa]o negada/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.PERMISSION_DENIED;
  }
  if (code === 'SECURITY_CHALLENGE' || /captcha|2fa|two-factor|challenge|verifique que voc[êe]|login necess[áa]rio|sess[ãa]o expirada/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.AUTH_REQUIRED;
  }
  if (/commit.*incert|awaiting_verification|efeito.*incert|reconciliar/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.COMMIT_UNCERTAIN;
  }
  if (/identidade.*diverg|identity_mismatch|an[úu]ncio errado|href.*diverg/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.IDENTITY_MISMATCH;
  }
  if (/target closed|browser.*closed|browser.*crash|crashed|context.*closed/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.BROWSER_CRASH;
  }
  if (/modelo.*indispon|model_unavailable|ollama.*indispon|benchmark_failed/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.MODEL_UNAVAILABLE;
  }
  if (/sdk.*indispon|depend[êe]ncia.*inv[áa]lid|dependency_unhealthy|circuit.*open/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.DEPENDENCY_UNHEALTHY;
  }
  if (/429|rate.?limit|quota|too many requests|flood/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.QUOTA;
  }
  if (/err_name_not_resolved|enotfound|dns|timeout|econnreset|econnrefused|network|fetch failed|err_connection/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.NETWORK_TRANSIENT;
  }
  if (/formul[áa]rio.*n[ãa]o suportado|unsupported_form|etapa desconhecida/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.UNSUPPORTED_FORM;
  }
  if (/selector|locator|element not found|n[ãa]o localizado|mapeamento ausente/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.LOCATOR_CHANGED;
  }
  if (/obrigat[óo]ri|ausente|faltando|input_missing/.test(msg)) {
    return NORMATIVE_FAILURE_CLASSES.INPUT_MISSING;
  }
  return NORMATIVE_FAILURE_CLASSES.DEPENDENCY_UNHEALTHY;
}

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

/**
 * Contrato normativo CapabilityDescriptor (docs/CONTRATOS_E_ARQUITETURA.md §3).
 */
export function createCapabilityDescriptor({
  id,
  sdkVersion = 'builtin',
  operations = [],
  modes = ['observe'],
  dependencyGroup = 'core',
  requirements = {},
  health = 'unknown',
  qualificationScope = 'lab',
  testedAt = null,
} = {}) {
  if (!id || typeof id !== 'string' || !/^[a-z0-9._-]{1,64}$/i.test(id)) {
    throw new Error('CapabilityDescriptor.id inválido.');
  }
  const normalizedModes = Array.isArray(modes) ? modes.filter((m) => CAPABILITY_MODES.includes(m)) : [];
  if (!normalizedModes.length) {
    throw new Error(`CapabilityDescriptor(${id}) exige ao menos um mode válido.`);
  }
  const validHealth = ['healthy', 'degraded', 'unhealthy', 'unavailable', 'unknown'];
  if (!validHealth.includes(health)) {
    throw new Error(`CapabilityDescriptor(${id}) health inválido: ${health}`);
  }
  const validScopes = ['lab', 'fixture', 'commercial', 'disabled'];
  if (!validScopes.includes(qualificationScope)) {
    throw new Error(`CapabilityDescriptor(${id}) qualificationScope inválido: ${qualificationScope}`);
  }
  return Object.freeze({
    id,
    sdkVersion: String(sdkVersion || 'builtin'),
    operations: Object.freeze([...new Set(Array.isArray(operations) ? operations.map(String) : [])]),
    modes: Object.freeze([...new Set(normalizedModes)]),
    dependencyGroup: String(dependencyGroup || 'core'),
    requirements: Object.freeze({ ...(requirements && typeof requirements === 'object' ? requirements : {}) }),
    health,
    qualificationScope,
    testedAt: testedAt || null,
  });
}

/**
 * Contrato normativo TaskContext (docs/CONTRATOS_E_ARQUITETURA.md §3).
 */
export function createTaskContext({
  operationId = uid(),
  resourceId,
  resourceVersion = 1,
  platform,
  accountRef = null,
  sessionRef = null,
  objective = '',
  allowedActions = ['observe'],
  deadline = Date.now() + 15_000,
  budget = { maxCalls: 4, maxDurationMs: 15_000 },
  cancellation = null,
} = {}) {
  if (!resourceId) throw new Error('TaskContext.resourceId é obrigatório.');
  if (!platform) throw new Error('TaskContext.platform é obrigatório.');
  return Object.freeze({
    operationId: String(operationId),
    resourceId: String(resourceId),
    resourceVersion: Number.isSafeInteger(resourceVersion) && resourceVersion >= 1 ? resourceVersion : 1,
    platform: String(platform),
    accountRef: accountRef ? String(accountRef) : null,
    sessionRef: sessionRef ? String(sessionRef) : null,
    objective: String(objective || '').slice(0, 240),
    allowedActions: Object.freeze([...new Set(Array.isArray(allowedActions) ? allowedActions.map(String) : ['observe'])]),
    deadline: Number.isFinite(Number(deadline)) ? Number(deadline) : Date.now() + 15_000,
    budget: Object.freeze({
      maxCalls: Number.isSafeInteger(budget?.maxCalls) && budget.maxCalls > 0 ? budget.maxCalls : 4,
      maxDurationMs: Number.isFinite(Number(budget?.maxDurationMs)) && Number(budget.maxDurationMs) > 0 ? Number(budget.maxDurationMs) : 15_000,
    }),
    cancellation: cancellation || null,
  });
}

/**
 * Contrato normativo Observation (docs/CONTRATOS_E_ARQUITETURA.md §3).
 */
export function createObservation({
  id = uid(),
  producer,
  snapshotId,
  capturedAt = now(),
  targetKind,
  semanticRole,
  candidateRef,
  confidenceEvidence = {},
  limitations = [],
} = {}) {
  if (!producer || typeof producer !== 'string') throw new Error('Observation.producer é obrigatório.');
  if (!snapshotId || typeof snapshotId !== 'string') throw new Error('Observation.snapshotId é obrigatório.');
  if (!targetKind || typeof targetKind !== 'string') throw new Error('Observation.targetKind é obrigatório.');
  if (!semanticRole || typeof semanticRole !== 'string') throw new Error('Observation.semanticRole é obrigatório.');
  if (!candidateRef || typeof candidateRef !== 'string') throw new Error('Observation.candidateRef é obrigatório.');
  return Object.freeze({
    id: String(id),
    producer,
    snapshotId,
    capturedAt,
    targetKind,
    semanticRole,
    candidateRef,
    confidenceEvidence: Object.freeze(redactSecrets(confidenceEvidence && typeof confidenceEvidence === 'object' ? confidenceEvidence : {})),
    limitations: Object.freeze(Array.isArray(limitations) ? limitations.map(String) : []),
  });
}

/**
 * Contrato normativo Proposal (docs/CONTRATOS_E_ARQUITETURA.md §3).
 */
export function createProposal({
  id = uid(),
  observationIds = [],
  snapshotId,
  preconditions = [],
  typedSteps = [],
  expectedEffect = '',
  verificationPlan = {},
  costEstimate = { latencyMs: 0, inferenceCalls: 0 },
} = {}) {
  if (!snapshotId || typeof snapshotId !== 'string') throw new Error('Proposal.snapshotId é obrigatório.');
  if (!Array.isArray(typedSteps) || typedSteps.length === 0) throw new Error('Proposal.typedSteps exige ao menos uma etapa.');
  return Object.freeze({
    id: String(id),
    observationIds: Object.freeze(Array.isArray(observationIds) ? observationIds.map(String) : []),
    snapshotId,
    preconditions: Object.freeze(Array.isArray(preconditions) ? preconditions.map(String) : []),
    typedSteps: Object.freeze(typedSteps.map((s) => Object.freeze({ ...s }))),
    expectedEffect: String(expectedEffect || ''),
    verificationPlan: Object.freeze({ ...(verificationPlan && typeof verificationPlan === 'object' ? verificationPlan : {}) }),
    costEstimate: Object.freeze({
      latencyMs: Number.isFinite(Number(costEstimate?.latencyMs)) ? Number(costEstimate.latencyMs) : 0,
      inferenceCalls: Number.isSafeInteger(costEstimate?.inferenceCalls) ? costEstimate.inferenceCalls : 0,
    }),
  });
}

/**
 * Contrato normativo ExecutionReceipt (docs/CONTRATOS_E_ARQUITETURA.md §3).
 */
export function createExecutionReceipt({
  operationId,
  attemptId = uid(),
  executor,
  outcome,
  commitState = 'pre_commit',
  evidenceRefs = [],
  errorClass = null,
} = {}) {
  if (!operationId) throw new Error('ExecutionReceipt.operationId é obrigatório.');
  if (!executor) throw new Error('ExecutionReceipt.executor é obrigatório.');
  const validOutcomes = ['succeeded', 'failed', 'uncertain', 'blocked', 'cancelled'];
  if (!validOutcomes.includes(outcome)) throw new Error(`ExecutionReceipt.outcome inválido: ${outcome}`);
  const validCommitStates = ['pre_commit', 'commit_started', 'verified', 'uncertain', 'rolled_back'];
  if (!validCommitStates.includes(commitState)) throw new Error(`ExecutionReceipt.commitState inválido: ${commitState}`);
  return Object.freeze({
    operationId: String(operationId),
    attemptId: String(attemptId),
    executor: String(executor),
    outcome,
    commitState,
    evidenceRefs: Object.freeze(Array.isArray(evidenceRefs) ? evidenceRefs.map(String) : []),
    errorClass: errorClass ? String(errorClass) : null,
    recordedAt: now(),
  });
}

/**
 * Valida se um objeto implementa o contrato Executor (total ou parcial por modo).
 */
export function validateExecutorContract(executor) {
  if (!executor || typeof executor !== 'object') {
    return { valid: false, missing: ['executor'], modes: [] };
  }
  const requiredBase = ['probe', 'describe', 'cancel', 'dispose'];
  const missing = requiredBase.filter((fn) => typeof executor[fn] !== 'function');
  const modes = [];
  if (typeof executor.observe === 'function') modes.push('observe');
  if (typeof executor.propose === 'function') modes.push('plan');
  if (typeof executor.execute === 'function') modes.push('execute');
  if (typeof executor.verify === 'function') modes.push('verify');
  if (!modes.length) missing.push('observe|propose|execute|verify');
  return { valid: missing.length === 0, missing, modes };
}

/**
 * Envelope de evento de domínio normativo (docs/CONTRATOS_E_ARQUITETURA.md §2).
 */
export function createDomainEvent({
  eventId = uid(),
  type,
  schemaVersion = 1,
  causationId = null,
  correlationId = null,
  resourceId,
  resourceVersion = 1,
  occurredAt = now(),
  payload = {},
} = {}) {
  if (!DOMAIN_EVENT_TYPES.includes(type)) {
    throw new Error(`Tipo de evento de domínio inválido: ${type}`);
  }
  if (!resourceId) throw new Error('DomainEvent.resourceId é obrigatório.');
  return Object.freeze({
    eventId: String(eventId),
    type,
    schemaVersion: Number.isSafeInteger(schemaVersion) && schemaVersion >= 1 ? schemaVersion : 1,
    causationId: causationId ? String(causationId) : null,
    correlationId: correlationId ? String(correlationId) : null,
    resourceId: String(resourceId),
    resourceVersion: Number.isSafeInteger(resourceVersion) && resourceVersion >= 1 ? resourceVersion : 1,
    occurredAt,
    payload: Object.freeze(redactSecrets(payload && typeof payload === 'object' ? payload : {})),
  });
}
