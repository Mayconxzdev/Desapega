import crypto from 'node:crypto';
import os from 'node:os';
import { now } from '../utils.js';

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
    id: 'lfm3-1.7b',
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
    minFreeMemoryMb: 24576, // >24 GB RAM obrigatório
    sizeB: 9.0,
    tier: 'heavy',
    canary: false,
  },
]);

const CATALOG_SETTING_KEY = 'ai.model_catalog';
const CATALOG_HISTORY_KEY = 'ai.model_catalog_history';
const ACTIVE_MODEL_KEY = 'ai.active_model_id';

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
    this._swapLocks = new Set(); // conversationIds com negociação ativa
  }

  getCatalog() {
    if (this.store) {
      const saved = this.store.getSetting(CATALOG_SETTING_KEY, null);
      if (Array.isArray(saved) && saved.length > 0) return saved;
    }
    return this._memoryCatalog;
  }

  _saveCatalog(catalog, reason = 'update') {
    const prev = this.getCatalog();
    if (this.store) {
      const history = this.store.getSetting(CATALOG_HISTORY_KEY, []);
      history.push({ savedAt: now(), reason, catalog: prev });
      this.store.setSetting(CATALOG_HISTORY_KEY, history.slice(-10));
      this.store.setSetting(CATALOG_SETTING_KEY, catalog);
    } else {
      this._memoryHistory.push({ savedAt: now(), reason, catalog: prev });
      this._memoryCatalog = catalog;
    }
  }

  getModel(id) {
    return this.getCatalog().find((m) => m.id === id) || null;
  }

  /**
   * Seleciona o melhor modelo compatível com a memória livre e requisito de visão.
   */
  selectCandidate({
    freeMemoryMb = Math.floor(os.freemem() / (1024 * 1024)),
    totalMemoryMb = Math.floor(os.totalmem() / (1024 * 1024)),
    requireVision = false,
    allowCanary = false,
    preferredRuntime = null,
  } = {}) {
    const budgetMb = Math.min(freeMemoryMb, totalMemoryMb);
    const eligible = this.getCatalog().filter((m) => {
      if (m.minFreeMemoryMb > budgetMb) return false;
      if (requireVision && !m.supportsVision) return false;
      if (!allowCanary && m.canary) return false;
      if (preferredRuntime && m.runtime !== preferredRuntime) return false;
      return true;
    });

    if (eligible.length === 0) return null;
    eligible.sort((a, b) => b.minFreeMemoryMb - a.minFreeMemoryMb);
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

  setActiveModel(modelId, { force = false } = {}) {
    if (!force && this.hasActiveSwapLocks()) {
      throw new Error('Troca de modelo bloqueada enquanto há negociação ativa.');
    }
    const model = this.getModel(modelId);
    if (!model) throw new Error(`Modelo não encontrado no catálogo: ${modelId}`);
    if (this.store) {
      this.store.setSetting(ACTIVE_MODEL_KEY, model.id);
      this.store.audit('ai.model.activated', { modelId: model.id, revision: model.revision });
    } else {
      this._activeModelId = model.id;
    }
    return model;
  }

  /**
   * Atualiza o catálogo apenas se a assinatura HMAC-SHA256 / Ed25519 e o SHA-256 forem válidos.
   */
  updateSignedCatalog(signedBundle, verificationSecret) {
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

    for (const m of signedBundle.models) {
      if (!m.id || !m.revision || !m.license || !m.runtime || typeof m.minFreeMemoryMb !== 'number') {
        throw new Error(`Entrada de modelo inválida no catálogo: ${m?.id || 'desconhecida'}`);
      }
    }

    this._saveCatalog(signedBundle.models, 'signed_update');
    this.store?.audit('ai.catalog.updated', { count: signedBundle.models.length, sha256: computedHash });
    return { updated: true, count: signedBundle.models.length, sha256: computedHash };
  }

  /**
   * Marca ou promove um modelo canário após aprovação no EvalEngine.
   */
  promoteCanary(modelId) {
    if (this.hasActiveSwapLocks()) {
      throw new Error('Promoção canário bloqueada durante negociação ativa.');
    }
    const catalog = this.getCatalog().map((m) => (m.id === modelId ? { ...m, canary: false } : m));
    if (!catalog.some((m) => m.id === modelId)) {
      throw new Error(`Modelo canário não encontrado: ${modelId}`);
    }
    this._saveCatalog(catalog, `promote_canary:${modelId}`);
    return this.setActiveModel(modelId);
  }

  rollbackCatalog() {
    if (this.hasActiveSwapLocks()) {
      throw new Error('Rollback de catálogo bloqueado durante negociação ativa.');
    }
    if (this.store) {
      const history = this.store.getSetting(CATALOG_HISTORY_KEY, []);
      if (history.length === 0) throw new Error('Nenhum histórico de catálogo disponível para rollback.');
      const last = history.pop();
      this.store.setSetting(CATALOG_HISTORY_KEY, history);
      this.store.setSetting(CATALOG_SETTING_KEY, last.catalog);
      this.store.audit('ai.catalog.rollback', { restoredFrom: last.savedAt });
      return last.catalog;
    }
    if (this._memoryHistory.length === 0) {
      throw new Error('Nenhum histórico de catálogo disponível para rollback.');
    }
    const last = this._memoryHistory.pop();
    this._memoryCatalog = last.catalog;
    return this._memoryCatalog;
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
