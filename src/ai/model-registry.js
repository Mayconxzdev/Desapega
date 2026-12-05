import crypto from 'node:crypto';
import os from 'node:os';
import { now } from '../utils.js';
import gatewayCatalog from './catalog.json' with { type: 'json' };

/**
 * Catálogo inicial de candidatos 2026 com revisão fixada, licença, runtime e requisitos de RAM.
 * Nenhum modelo legado (Gemma 3 / Qwen2.5 / GPT-4o-mini) é fixado como padrão eterno.
 */
export const DEFAULT_MODEL_CATALOG = Object.freeze([
  {
    id: 'qwen3.5-0.8b',
    runtimeTags: ['qwen3.5:0.8b-q4_K_M','qwen3.5:0.8b'],
    family: 'qwen3.5',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'llama-server',
    modality: 'text',
    supportsVision: false,
    minFreeMemoryMb: 1500,
    sizeB: 0.8,
    tier: 'edge',
    canary: false,
  },
  {
    id: 'qwen3-1.7b',
    runtimeTags: ['qwen3:1.7b-q4_K_M','qwen3:1.7b'],
    family: 'qwen3',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'text',
    supportsVision: false,
    minFreeMemoryMb: 2000,
    sizeB: 1.7,
    tier: 'edge',
    canary: false,
  },
  {
    id: 'lfm3-1.7b',
    minOllamaVersion: '0.40.13', // First upstream Windows/Linux support.
    runtimeTags: ['lfm3:1.7b-q4_K_M','lfm3:1.7b'],
    family: 'lfm3',
    revision: '2026.03-r1',
    license: 'LFM Open v1.0',
    runtime: 'llama-server',
    modality: 'text',
    supportsVision: false,
    minFreeMemoryMb: 2500,
    sizeB: 1.7,
    tier: 'edge',
    canary: false,
  },
  {
    id: 'qwen3-vl-2b',
    runtimeTags: ['qwen3-vl:2b-q4_K_M','qwen3-vl:2b'],
    family: 'qwen3-vl',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 2800,
    sizeB: 2.0,
    tier: 'compact',
    canary: false,
  },
  {
    id: 'qwen3.5-2b',
    runtimeTags: ['qwen3.5:2b-q4_K_M','qwen3.5:2b'],
    family: 'qwen3.5',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 3000,
    sizeB: 2.0,
    tier: 'compact',
    canary: false,
  },
  {
    id: 'phi4-mini',
    runtimeTags: ['phi4-mini:latest','phi4-mini:3.8b','phi4-mini'],
    family: 'phi-4',
    revision: '2026.04-r1',
    license: 'MIT',
    runtime: 'ollama-headless',
    modality: 'text',
    supportsVision: false,
    minFreeMemoryMb: 3800,
    sizeB: 3.8,
    tier: 'balanced',
    canary: false,
  },
  {
    id: 'gemma-4-e2b',
    runtimeTags: ['gemma4:e2b'],
    family: 'gemma-4',
    revision: '2026.04-r1',
    license: 'Gemma',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 3500,
    sizeB: 2.3,
    tier: 'compact',
    canary: false,
  },
  {
    id: 'ministral-3-3b',
    family: 'ministral-3',
    revision: '2026.02-r2',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 4500,
    sizeB: 3.0,
    tier: 'balanced',
    canary: false,
  },
  {
    id: 'qwen3.5-4b',
    runtimeTags: ['qwen3.5:4b-q4_K_M','qwen3.5:4b'],
    family: 'qwen3.5',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 6000,
    sizeB: 4.0,
    tier: 'balanced',
    canary: false,
  },
  {
    id: 'gemma-4-e4b',
    runtimeTags: ['gemma4:e4b'],
    family: 'gemma-4',
    revision: '2026.04-r1',
    license: 'Gemma',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 6500,
    sizeB: 4.5,
    tier: 'balanced',
    canary: false,
  },
  {
    id: 'qwen3.5-9b',
    runtimeTags: ['qwen3.5:9b-q4_K_M','qwen3.5:9b'],
    family: 'qwen3.5',
    revision: '2026.04-r1',
    license: 'Apache-2.0',
    runtime: 'ollama-headless',
    modality: 'vision-language',
    supportsVision: true,
    minFreeMemoryMb: 24576, // Referência recomendada: >24 GB RAM livre
    sizeB: 9.0,
    tier: 'heavy',
    canary: false,
  },
]);

const CATALOG_SETTING_KEY = 'ai.model_catalog';
const CATALOG_HISTORY_KEY = 'ai.model_catalog_history';
const ACTIVE_MODEL_KEY = 'ai.active_model_id';
const VERIFIED_MODEL_KEY = 'ai.provision.verified';
const digestOf = value => String(value || '').toLowerCase().replace(/^sha256:/, '');
const validDigest = value => /^[a-f0-9]{64}$/.test(digestOf(value));
// Aggregate metrics must agree with the individual results, not just claim success.
function consistentTextReport(report,tag){
 if(report?.provider!=='ollama'||report.modelId!==tag||report.realRuntime!==true||!Number.isInteger(report.totalCases)||report.totalCases<5||!Array.isArray(report.results)||report.results.length!==report.totalCases||report.results.some(r=>typeof r?.ok!=='boolean'||r.runtimeMismatch))return false;
 const passed=report.results.filter(r=>r.ok).length,critical=report.results.filter(r=>r.critical&&!r.ok).length,violations=report.results.filter(r=>r.policyViolation).length;
 return report.criticalFailures===critical&&report.policyViolations===violations&&report.accuracy===Number((passed/report.totalCases).toFixed(4))&&(report.passedCases===undefined||report.passedCases===passed);
}

/**
 * Registro versionado de modelos com seleção baseada em RAM livre,
 * atualização assinada de catálogo, promoção canário, rollback e trava de troca durante negociação.
 */
export class ModelRegistry {
  constructor({ store = null, initialCatalog = DEFAULT_MODEL_CATALOG } = {}) {
    this.store = store;
    this._memoryCatalog = initialCatalog.map((m) => ({ ...m }));
    this._memoryHistory = [];
    this._activeModelId = null;
    this._verifiedModel = null;
    this._swapLocks = new Set(); // conversationIds com negociação ativa
  }

  getCatalog() {
    if (this.store) {
      const saved = this.store.getSetting(CATALOG_SETTING_KEY, null);
      if (Array.isArray(saved) && saved.length > 0) return saved;
    }
    return this._memoryCatalog;
  }

  resolveGatewayModel(name) {
    return Object.hasOwn(gatewayCatalog,name) ? {name,...gatewayCatalog[name]} : null;
  }

  _atomic(fn) {
    return typeof this.store?.transaction === 'function' ? this.store.transaction(fn) : fn();
  }

  getVerifiedModel() {
    return this.store ? this.store.getSetting(VERIFIED_MODEL_KEY, null) : this._verifiedModel;
  }

  _setActivation(modelId, verified = null) {
    if (this.store) {
      this.store.setSetting(ACTIVE_MODEL_KEY, modelId);
      this.store.setSetting(VERIFIED_MODEL_KEY, verified);
    } else {
      this._activeModelId = modelId;
      this._verifiedModel = verified;
    }
  }

  _saveCatalog(catalog, reason = 'update') {
    const snapshot = { savedAt: now(), reason, catalog: this.getCatalog(), activeModelId: this.getActiveModelId(), verifiedModel: this.getVerifiedModel() };
    if (this.store) {
      const history = this.store.getSetting(CATALOG_HISTORY_KEY, []);
      this.store.setSetting(CATALOG_HISTORY_KEY, [...history, snapshot].slice(-10));
      this.store.setSetting(CATALOG_SETTING_KEY, catalog);
    } else {
      this._memoryHistory = [...this._memoryHistory, snapshot].slice(-10);
      this._memoryCatalog = catalog;
    }
  }

  getModel(id) {
    return this.getCatalog().find((m) => m.id === id) || null;
  }

  /**
   * Seleciona o melhor modelo compatível com a memória livre e requisito de visão.
   * Quando `requireVision` não é explicitamente `false`, prioriza modelos multimodais elegíveis.
   */
  selectCandidate({
    freeMemoryMb = Math.floor(os.freemem() / (1024 * 1024)),
    totalMemoryMb = Math.floor(os.totalmem() / (1024 * 1024)),
    requireVision = undefined,
    allowCanary = false,
    preferredRuntime = null,
  } = {}) {
    const budgetMb = Math.min(freeMemoryMb, totalMemoryMb);
    const eligible = this.getCatalog().filter((m) => {
      if (m.minFreeMemoryMb > budgetMb) return false;
      if (requireVision === true && !m.supportsVision) return false;
      if (!allowCanary && m.canary) return false;
      if (preferredRuntime && m.runtime !== preferredRuntime) return false;
      return true;
    });

    if (eligible.length === 0) return null;
    eligible.sort((a, b) => {
      if (requireVision === undefined) {
        const visionDiff = Number(Boolean(b.supportsVision)) - Number(Boolean(a.supportsVision));
        if (visionDiff !== 0) return visionDiff;
      }
      return b.minFreeMemoryMb - a.minFreeMemoryMb;
    });
    return eligible[0];
  }

  /**
   * Trava troca de modelo enquanto houver negociação ativa (Gate D.5).
   */
  acquireSwapLock(conversationId) {
    if (!conversationId) throw new Error('conversationId obrigatório para trava de troca de modelo.');
    this._swapLocks.add(String(conversationId));
  }

  releaseSwapLock(conversationId) {
    this._swapLocks.delete(String(conversationId));
  }

  hasActiveSwapLocks() {
    return this._swapLocks.size > 0;
  }

  getActiveModelId() {
    if (this.store) {
      return this.store.getSetting(ACTIVE_MODEL_KEY, null);
    }
    return this._activeModelId;
  }

  setActiveModel(modelId) {
    if (this.hasActiveSwapLocks()) throw new Error('Troca de modelo bloqueada enquanto há negociação ativa.');
    const model = this.getModel(modelId);
    if (!model || model.canary) throw new Error('Modelo inexistente ou canário não aprovado.');
    return this._atomic(() => {
      const verified = this.getVerifiedModel();
      this._setActivation(model.id, verified?.modelId === model.id ? verified : null);
      this.store?.audit('ai.model.activated', { modelId: model.id, revision: model.revision });
      return model;
    });
  }

  acceptVerifiedModel(modelId, { tag, digest, report, attempts = [] } = {}) {
    if (this.hasActiveSwapLocks()) throw new Error('Troca de modelo bloqueada enquanto há negociação ativa.');
    const model = this.getModel(modelId);
    const normalized = digestOf(digest);
    if (!model || !model.runtimeTags?.includes(tag) || !validDigest(normalized) || (model.runtimeDigests?.[tag] && digestOf(model.runtimeDigests[tag]) !== normalized)) throw new Error('Identidade de modelo não verificada.');
    if (!consistentTextReport(report,tag) || report.passed !== true || report.policyViolations !== 0 || report.criticalFailures !== 0 || report.accuracy < 0.8 || (model.canary && model.supportsVision && report.visionPassed !== true)) throw new Error('Benchmark real insuficiente para ativação.');
    const ready = { state: 'ready', modelId, tag, digest: normalized, accuracy: report.accuracy, p95Ms: report.p95Ms, visionPassed: report.visionPassed === true, attempts, revision: model.revision, verifiedAt: now() };
    return this._atomic(() => {
      if (model.canary) this._saveCatalog(this.getCatalog().map(m => m.id === modelId ? { ...m, canary: false } : m), 'promote_canary:' + modelId);
      this._setActivation(modelId, ready);
      this.store?.audit('ai.model.verified_activation', { modelId, revision: model.revision, tag });
      return ready;
    });
  }

  // Revoke only the exact previously accepted model when real text evaluation
  // proves a quality regression. A timeout or a different tag cannot revoke it.
  // Scrub historical activation snapshots too, so catalog rollback cannot resurrect it.
  invalidateVerifiedModel(modelId,{tag,digest,report}={}){
    const model=this.getModel(modelId),normalized=digestOf(digest);
    if(!model||!model.runtimeTags?.includes(tag)||!validDigest(normalized)||!consistentTextReport(report,tag)||report.passed!==false||!(report.criticalFailures>0||report.policyViolations>0||report.accuracy<0.8))return false;
    const matches=v=>v?.state==='ready'&&v.modelId===modelId&&v.revision===model.revision&&v.tag===tag&&digestOf(v.digest)===normalized;
    return this._atomic(()=>{
      let changed=false;
      if(matches(this.getVerifiedModel())){this._setActivation(null);changed=true;}
      const history=this.store?this.store.getSetting(CATALOG_HISTORY_KEY,[]):this._memoryHistory;
      const next=history.map(h=>{if(!matches(h.verifiedModel))return h;changed=true;return {...h,activeModelId:null,verifiedModel:null};});
      if(changed){
        if(this.store)this.store.setSetting(CATALOG_HISTORY_KEY,next);else this._memoryHistory=next;
        this.store?.audit('ai.model.qualification_revoked',{modelId,revision:model.revision,tag,criticalFailures:report.criticalFailures,policyViolations:report.policyViolations});
      }
      return changed;
    });
  }

  /**
   * Atualiza o catálogo apenas se a assinatura HMAC-SHA256 / Ed25519 e o SHA-256 forem válidos.
   */
  updateSignedCatalog(signedBundle, verificationSecret) {
    if (this.hasActiveSwapLocks()) throw new Error('Atualização bloqueada enquanto há negociação ativa.');
    if (typeof verificationSecret !== 'string' || !verificationSecret.length) throw new Error('Chave de verificação obrigatória.');
    if (!signedBundle || !Array.isArray(signedBundle.models) || !signedBundle.sha256 || !signedBundle.signature) {
      throw new Error('Pacote de catálogo assinado inválido.');
    }
    const payload = JSON.stringify(signedBundle.models);
    const computedHash = crypto.createHash('sha256').update(payload).digest('hex');
    if (computedHash !== signedBundle.sha256) {
      throw new Error('Falha de integridade: SHA-256 do catálogo não confere.');
    }

    const expectedSig = crypto
      .createHmac('sha256', String(verificationSecret))
      .update(computedHash)
      .digest('hex');
    const actualBuf = Buffer.from(String(signedBundle.signature), 'hex');
    const expectedBuf = Buffer.from(expectedSig, 'hex');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      throw new Error('Assinatura do catálogo inválida.');
    }

    if (!signedBundle.models.length || signedBundle.models.length > 256 || new Set(signedBundle.models.map(m => m?.id)).size !== signedBundle.models.length) throw new Error('Catálogo vazio, duplicado ou acima do limite.');
    for (const m of signedBundle.models) {

      if (!m?.id || !m.revision || !m.license || !m.runtime || !Number.isFinite(m.minFreeMemoryMb) || m.minFreeMemoryMb <= 0 || (m.minOllamaVersion!==undefined&&(typeof m.minOllamaVersion!=='string'||!/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(m.minOllamaVersion)))) {
        throw new Error(`Entrada de modelo inválida no catálogo: ${m?.id || 'desconhecida'}`);
      }
    }

    this._atomic(() => {
      const active = this.getActiveModelId();
      const previous = this.getModel(active);
      const next = signedBundle.models.find(m => m.id === active);
      this._saveCatalog(signedBundle.models, 'signed_update');
      if (active && (!next || next.canary || JSON.stringify(previous) !== JSON.stringify(next))) this._setActivation(null);
      this.store?.audit('ai.catalog.updated', { count: signedBundle.models.length, sha256: computedHash });
    });
    return { updated: true, count: signedBundle.models.length, sha256: computedHash };
  }

  /**
   * Marca ou promove um modelo canário após aprovação no EvalEngine.
   */
  promoteCanary(modelId, evidence) {
    if (this.hasActiveSwapLocks()) throw new Error('Promoção canário bloqueada durante negociação ativa.');
    if (!this.getModel(modelId)?.canary) throw new Error('Modelo canário não encontrado.');
    this.acceptVerifiedModel(modelId, evidence);
    return this.getModel(modelId);
  }

  rollbackCatalog() {
    if (this.hasActiveSwapLocks()) throw new Error('Rollback de catálogo bloqueado durante negociação ativa.');
    return this._atomic(() => {
      const history = this.store ? this.store.getSetting(CATALOG_HISTORY_KEY, []) : this._memoryHistory;
      if (!history.length) throw new Error('Nenhum histórico de catálogo disponível para rollback.');
      const last = history[history.length - 1];
      if (this.store) {
        this.store.setSetting(CATALOG_HISTORY_KEY, history.slice(0, -1));
        this.store.setSetting(CATALOG_SETTING_KEY, last.catalog);
      } else {
        this._memoryHistory = history.slice(0, -1);
        this._memoryCatalog = last.catalog;
      }
      const active = last.catalog.find(m => m.id === last.activeModelId && !m.canary);
      this._setActivation(active?.id ?? null, active && last.verifiedModel?.modelId === active.id ? last.verifiedModel : null);
      this.store?.audit('ai.catalog.rollback', { restoredFrom: last.savedAt });
      return last.catalog;
    });
  }
}

/**
 * Helper para assinar um catálogo de modelos para testes ou distribuição controlada.
 */
export function signModelCatalog(models, secret) {
  const payload = JSON.stringify(models);
  const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const signature = crypto.createHmac('sha256', String(secret)).update(sha256).digest('hex');
  return { models, sha256, signature };
}
