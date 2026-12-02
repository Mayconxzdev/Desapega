import { now } from '../utils.js';

export const EXTERNAL_RESTRICTION_ERRORS = new Set([
  'auth_required',
  'permission_denied',
  'captcha_or_waf',
  'rate_limited',
  'external_restriction',
]);

export const POST_COMMIT_UNCERTAIN_ERRORS = new Set([
  'commit_uncertain',
  'awaiting_verification',
]);


const READ_OPERATIONS = new Set(['readInbox', 'verify']);
const TERMINAL_STATUSES = new Set(['assisted_required','needs_attention','blocked','blocked_external','needs_human_approval','not_implemented','permission_denied']);
const RESTRICTIONS = new Set([...EXTERNAL_RESTRICTION_ERRORS, 'auth_challenge','session_expired','not_logged_in','identity_provider_rejected','permission_scope_mismatch']);
const RETRYABLE_TECHNICAL = new Set(['dependency_unhealthy','browser_crash','network','network_error','profile_locked','extension_offline','selector_changed','timeout','transport_unavailable','dns_error','unavailable']);
const safeCode = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) ? value.toLowerCase() : '';
function failureCode(value) {
  const code = safeCode(value?.errorClass || value?.reasonCode || value?.code || value?.reason);
  if (RESTRICTIONS.has(code) || POST_COMMIT_UNCERTAIN_ERRORS.has(code)) return code;
  const text = String(value?.message || value?.reason || '').slice(0,500);
  if (/captcha|cloudflare|turnstile|arkose|checkpoint|\b2fa\b|\bmfa\b|\bwaf\b|\b403\b|\b429\b|verifica(?:ç|c)[ãa]o de seguran[çc]a/i.test(text)) return 'external_restriction';
  if (/target closed|browser.*closed|browser.*crash|chromium.*crash/i.test(text)) return 'browser_crash';
  if (/net::ERR_(?:NAME_NOT_RESOLVED|CONNECTION_RESET|CONNECTION_REFUSED|INTERNET_DISCONNECTED|ADDRESS_UNREACHABLE)|\b(?:ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED)\b/i.test(text)) return 'network_error';
  return code || 'unknown_failure';
}
function assessResult(result, validateResult) {
  const code = failureCode(result);
  const status = safeCode(result?.status);
  if (POST_COMMIT_UNCERTAIN_ERRORS.has(code) || POST_COMMIT_UNCERTAIN_ERRORS.has(status)) return {kind:'uncertain',code:'commit_uncertain'};
  if (result?.blocked === true || result?.externalRestriction === true || RESTRICTIONS.has(code) || status==='blocked_external') return {kind:'restricted',code:RESTRICTIONS.has(code)?code:'external_restriction'};
  if (TERMINAL_STATUSES.has(status)) return {kind:'terminal',code:status};
  if (result == null || result?.ok === false || result?.verified === false || (validateResult && !validateResult(result))) return {kind:'technical',code};
  return {kind:'success'};
}

/**
 * Mapa normativo de transportes independentes por operação e plataforma.
 * Cada entrada declara explicitamente seu `dependencyGroup` para impedir
 * falsa redundância (dois wrappers do mesmo `chromium-cdp` nunca contam
 * como failover independente entre si).
 */
export const DEFAULT_TRANSPORT_CHAIN = Object.freeze([
  {
    id: 'playwright-browser',
    dependencyGroup: 'chromium-cdp',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability', 'uploadPhotos'],
    description: 'Automação determinística e semântica via Playwright/CDP em perfil isolado',
  },
  {
    id: 'webextension-companion',
    dependencyGroup: 'browser-extension-native',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['publish', 'editListing', 'readInbox', 'sendMessage', 'updateAvailability'],
    description: 'Extensão WebExtension própria (Chrome/Edge/Firefox MV3) + Native Messaging',
  },
  {
    id: 'olx-official-api',
    dependencyGroup: 'olx-official-http',
    platforms: ['olx'],
    operations: ['publish', 'editListing', 'updateAvailability'],
    description: 'Cliente HTTP oficial OLX OAuth (quando credenciais oficiais configuradas)',
  },
  {
    id: 'windows-uia-desktop',
    dependencyGroup: 'windows-uia',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['uploadPhotos'],
    description: 'Automação nativa Windows UI Automation (FlaUI 5.0 / Win32 UIA)',
  },
  {
    id: 'mobile-companion-relay',
    dependencyGroup: 'mobile-companion',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['readInbox', 'sendMessage'],
    description: 'Relay de eventos e notificações móveis (WhatsApp/Telegram/Android Companion)',
  },
  {
    id: 'email-notification-intake',
    dependencyGroup: 'email-intake',
    platforms: ['olx', 'facebook', 'lab'],
    operations: ['readInbox', 'verify'],
    description: 'Ingestor passivo de e-mails de notificação OLX/Facebook para evidência e gatilho de inbox',
  },
]);

/**
 * Orquestrador de Failover Multi-Transporte com Independência Real.
 *
 * - Seleciona automaticamente transportes saudáveis de grupos de dependência distintos.
 * - Em falha técnica, avança para o próximo transporte independente sem expor
 *   detalhes técnicos ao vendedor.
 * - Em restrição externa (CAPTCHA/2FA/WAF/auth_required), interrompe a plataforma
 *   afetada preservando o estado, sem tentar burlar a restrição e sem afetar outras plataformas.
 * - Em estado incerto pós-commit (`commit_uncertain`), bloqueia retry cego e exige reconciliação.
 */
export class TransportFailoverOrchestrator {
  constructor({
    capabilityRegistry = null,
    eventHub = null,
    transports = DEFAULT_TRANSPORT_CHAIN,
    clock = Date.now,
  } = {}) {
    this.capabilityRegistry = capabilityRegistry;
    this.eventHub = eventHub;
    this.transports = [...transports];
    this.clock = clock;
    this.executors = new Map();
    this.history = [];
  }

  registerExecutor(transportId, fn) {
    if (typeof fn !== 'function') {
      throw new Error(`Executor para transporte '${transportId}' deve ser uma função.`);
    }
    this.executors.set(transportId, fn);
  }

  /**
   * Retorna os transportes elegíveis para (platform, operation), garantindo no máximo
   * um representante por `dependencyGroup` na cadeia de failover independente.
   */
  planIndependentChain({ platform, operation, excludeGroups = [] } = {}) {
    const excluded = new Set(excludeGroups);
    const seenGroups = new Set();
    const chain = [];

    for (const t of this.transports) {
      if (!t.platforms.includes(platform)) continue;
      if (!t.operations.includes(operation)) continue;
      if (excluded.has(t.dependencyGroup)) continue;
      if (seenGroups.has(t.dependencyGroup)) continue;

      if (this.capabilityRegistry && !this.capabilityRegistry.isGroupHealthy(t.dependencyGroup)) {
        continue;
      }

      const cap = this.capabilityRegistry?.get(t.id);
      if (cap && (cap.health === 'unavailable' || cap.health === 'unhealthy')) {
        continue;
      }

      seenGroups.add(t.dependencyGroup);
      chain.push(t);
    }

    return chain;
  }

  /**
   * Executa uma operação comercial percorrendo automaticamente transportes
   * de grupos de dependência independentes em caso de falha técnica.
   */
  async executeWithFailover({
    platform, operation, context = {}, executors = null,
    excludeGroups = [], onlyProvided = false, commitStarted = () => false,
    validateResult = null, strictPreCommit = false,
  } = {}) {
    const chain = this.planIndependentChain({ platform, operation, excludeGroups });
    const attempted = [];
    const failedGroups = new Set();
    const readOnly = READ_OPERATIONS.has(operation);
    const committed = () => {
      try { return commitStarted() === true; } catch { return true; }
    };
    const finish = (record, result, error) => {
      const output = {...record, platform, operation, attempted, at: now()};
      // Diagnostics must not retain buyer content, listing fields, URLs or exception text.
      this._pushHistory(output);
      return {...output, ...(result === undefined ? {} : {result}), ...(error ? {error} : {})};
    };
    const emit = (eventType, transport, errorClass) => {
      try { this.eventHub?.ingest({source:'worker',eventType,platform,payload:{operation,transportId:transport.id,errorClass}}); } catch {}
    };
    let lastResult, lastError;
    for (const transport of chain) {
      if (failedGroups.has(transport.dependencyGroup)) continue;
      const fn = executors?.[transport.id] || (!onlyProvided ? this.executors.get(transport.id) : null);
      if (typeof fn !== 'function') continue;
      if (!readOnly && committed()) return finish({ok:false,status:'awaiting_verification',requiresReconciliation:true,errorClass:'commit_uncertain'});
      const startedAt = this.clock();
      let result, error, assessment;
      try {
        result = await fn({platform,operation,transport,context});
        assessment = assessResult(result,validateResult);
      } catch (err) {
        error = err;
        const code = failureCode(err);
        assessment = {kind: POST_COMMIT_UNCERTAIN_ERRORS.has(code) ? 'uncertain' : RESTRICTIONS.has(code) ? 'restricted' : 'technical',code};
      }
      const latencyMs = Math.max(0,this.clock()-startedAt);
      const success = assessment.kind === 'success';
      const pending = !readOnly && assessment.kind==='uncertain' && result?.transportAccepted===true && committed();
      attempted.push({transportId:transport.id,dependencyGroup:transport.dependencyGroup,ok:success,latencyMs,...(pending?{accepted:true}:success?{}:{errorClass:assessment.code})});
      // Accepted asynchronous imports are transport acknowledgements, never proof of publication.
      if(!pending)this.capabilityRegistry?.recordOutcome(transport.id,{ok:success,latencyMs,...(success?{}:{errorClass:assessment.code})});
      if(pending)return finish({ok:false,status:'awaiting_verification',requiresReconciliation:true,transportAccepted:true,selectedTransport:transport.id,selectedGroup:transport.dependencyGroup,failoverUsed:attempted.length>1},result);
      if (success) return finish({ok:true,selectedTransport:transport.id,selectedGroup:transport.dependencyGroup,failoverUsed:attempted.length>1},result);
      lastResult=result; lastError=error;
      if (assessment.kind === 'uncertain' || (!readOnly && committed())) {
        emit('EffectUncertain',transport,'commit_uncertain');
        return finish({ok:false,status:'awaiting_verification',requiresReconciliation:true,errorClass:'commit_uncertain'},result,error);
      }
      if (assessment.kind === 'restricted') {
        emit('ExternalRestrictionDetected',transport,assessment.code);
        return finish({ok:false,status:'blocked_external',externalRestriction:true,preserveState:true,errorClass:assessment.code},result,error);
      }
      if (assessment.kind === 'terminal' || (!readOnly && strictPreCommit && !RETRYABLE_TECHNICAL.has(assessment.code))) {
        return finish({ok:false,status:'assisted_required',preserveState:true,errorClass:assessment.code},result,error);
      }
      failedGroups.add(transport.dependencyGroup);
    }
    return finish({ok:false,status:'all_transports_exhausted'},lastResult,lastError);
  }

  _pushHistory(entry) {
    this.history.push(entry);
    if (this.history.length > 50) this.history.shift();
  }

  independenceMatrix() {
    const byGroup = new Map();
    for (const t of this.transports) {
      const cap = this.capabilityRegistry?.get(t.id);
      const groupHealthy = this.capabilityRegistry ? this.capabilityRegistry.isGroupHealthy(t.dependencyGroup) : true;
      byGroup.set(t.dependencyGroup, {
        dependencyGroup: t.dependencyGroup,
        transportId: t.id,
        platforms: t.platforms,
        operations: t.operations,
        description: t.description,
        health: cap?.health ?? 'registered',
        qualificationScope: cap?.qualificationScope ?? 'lab',
        groupHealthy,
      });
    }
    return {
      independentGroupCount: byGroup.size,
      groups: [...byGroup.values()],
      recentFailovers: this.history.slice(-15),
    };
  }
}
