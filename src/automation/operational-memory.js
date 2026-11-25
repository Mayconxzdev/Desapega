import { redactSecrets } from '../security.js';
import { now, uid } from '../utils.js';

/**
 * 8 domínios segregados de memória operacional (docs/DESAPEGA.md §7, ilustracoes/15-memoria.svg).
 */
export const MEMORY_DOMAINS = Object.freeze({
  semantic: Object.freeze({ ttlMs: 30 * 86_400_000, maxEntries: 256, transferable: true }),
  procedural: Object.freeze({ ttlMs: 30 * 86_400_000, maxEntries: 128, transferable: true }),
  episodic: Object.freeze({ ttlMs: 14 * 86_400_000, maxEntries: 256, transferable: false }),
  visual: Object.freeze({ ttlMs: 14 * 86_400_000, maxEntries: 128, transferable: true }),
  recovery: Object.freeze({ ttlMs: 30 * 86_400_000, maxEntries: 256, transferable: true }),
  performance: Object.freeze({ ttlMs: 14 * 86_400_000, maxEntries: 256, transferable: false }),
  commercial: Object.freeze({ ttlMs: 90 * 86_400_000, maxEntries: 512, transferable: false }),
  configuration: Object.freeze({ ttlMs: 90 * 86_400_000, maxEntries: 128, transferable: false }),
});

const LEAK_PATTERNS = [
  /bearer\s+[a-z0-9._-]{10,}/i,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /(?:set-cookie|cookie\s*:|session_token|access_token|refresh_token|authorization\s*:)/i,
  /(?:minpricecents|min_price|limite\s+privado|pre[çc]o\s+m[ií]nimo)/i,
  /(?:<script\b|javascript:|eval\s*\(|new\s+Function\s*\()/i,
  /data:image\/[a-z+]+;base64,[a-z0-9+/=]{128,}/i,
];

const PRIVATE_BUYER_PATTERNS = [
  /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/, // CPF
  /\b(?:\+?55\s?)?\(?\d{2}\)?\s?9\d{4}-?\d{4}\b/, // telefone BR
  /(?:rua|avenida|av\.|travessa)\s+[^,]{3,40},\s*\d+/i, // endereço residencial
];

function assertSafeMemoryPayload(domain, payload) {
  const serialized = JSON.stringify(payload ?? {});
  if (serialized.length > 16_384) {
    throw Object.assign(new Error(`Payload excede limite seguro de memória (${domain}).`), {
      code: 'MEMORY_PAYLOAD_TOO_LARGE',
    });
  }
  for (const rx of LEAK_PATTERNS) {
    if (rx.test(serialized)) {
      throw Object.assign(new Error(`Memória (${domain}) rejeitou dado sensível, segredo ou payload executável.`), {
        code: 'MEMORY_PRIVACY_VIOLATION',
      });
    }
  }
  if (MEMORY_DOMAINS[domain].transferable) {
    for (const rx of PRIVATE_BUYER_PATTERNS) {
      if (rx.test(serialized)) {
        throw Object.assign(new Error(`Memória transferível (${domain}) rejeitou dado pessoal privado.`), {
          code: 'MEMORY_PRIVACY_VIOLATION',
        });
      }
    }
  }
}

/**
 * Shared Operational Memory (docs/DESAPEGA.md §7, docs/CONTRATOS_E_ARQUITETURA.md §5).
 *
 * Segrega conhecimento reutilizável de dados comerciais, aplica TTL e limites por domínio,
 * bloqueia vazamento de credenciais/mínimo privado/PII/código executável e persiste via SQLite.
 */
export class SharedOperationalMemory {
  constructor({ store = null, clock = Date.now } = {}) {
    this.store = store;
    this.clock = clock;
    this._ephemeral = new Map();
  }

  _storageKey(domain) {
    return `automation.operational-memory.${domain}.v1`;
  }

  _assertDomain(domain) {
    if (!Object.hasOwn(MEMORY_DOMAINS, domain)) {
      throw new Error(`Domínio de memória inválido: ${domain}`);
    }
    return MEMORY_DOMAINS[domain];
  }

  _readRaw(domain) {
    const cfg = this._assertDomain(domain);
    const raw = this.store
      ? this.store.getSetting(this._storageKey(domain), [])
      : (this._ephemeral.get(domain) ?? []);
    if (!Array.isArray(raw)) return [];
    const cutoff = this.clock() - cfg.ttlMs;
    return raw
      .filter((row) => row && typeof row.key === 'string' && Number.isFinite(row.updatedAtMs) && row.updatedAtMs >= cutoff && row.updatedAtMs <= this.clock() + 60_000)
      .slice(-cfg.maxEntries);
  }

  _writeRaw(domain, rows) {
    const cfg = this._assertDomain(domain);
    const bounded = rows.slice(-cfg.maxEntries);
    if (this.store) {
      this.store.setSetting(this._storageKey(domain), bounded);
    } else {
      this._ephemeral.set(domain, bounded);
    }
  }

  _update(domain, fn) {
    const run = () => {
      const current = this._readRaw(domain);
      const next = fn(current);
      this._writeRaw(domain, next);
      return next;
    };
    if (this.store && typeof this.store.transaction === 'function') {
      return this.store.transaction(run);
    }
    return run();
  }

  put(domain, key, data, { platform = null, productId = null, tags = [] } = {}) {
    this._assertDomain(domain);
    if (!key || typeof key !== 'string' || key.length > 160) {
      throw new Error('Chave de memória inválida.');
    }
    if (domain === 'commercial' && !productId) {
      throw new Error('Memória comercial exige productId explícito para segregação.');
    }
    if (domain !== 'commercial' && productId && MEMORY_DOMAINS[domain].transferable) {
      throw Object.assign(new Error(`Memória transferível (${domain}) não deve ser vinculada a productId específico.`), {
        code: 'MEMORY_SEGREGATION_VIOLATION',
      });
    }
    const cleanData = redactSecrets(data && typeof data === 'object' ? data : { value: data });
    assertSafeMemoryPayload(domain, cleanData);

    let saved = null;
    this._update(domain, (rows) => {
      const existing = rows.find((r) => r.key === key && (domain !== 'commercial' || r.productId === productId));
      const entry = {
        id: existing?.id ?? uid(),
        domain,
        key,
        platform: platform ? String(platform) : null,
        productId: domain === 'commercial' ? String(productId) : null,
        revision: (existing?.revision ?? 0) + 1,
        tags: Array.isArray(tags) ? [...new Set(tags.map(String))].slice(0, 12) : [],
        data: cleanData,
        updatedAt: now(),
        updatedAtMs: this.clock(),
      };
      saved = entry;
      return [...rows.filter((r) => r.id !== entry.id), entry];
    });
    return saved;
  }

  get(domain, key, { productId = null } = {}) {
    this._assertDomain(domain);
    const rows = this._readRaw(domain);
    return rows.find((r) => r.key === key && (domain !== 'commercial' || r.productId === productId)) ?? null;
  }

  list(domain, { platform = null, productId = null } = {}) {
    this._assertDomain(domain);
    return this._readRaw(domain).filter((r) => {
      if (platform && r.platform !== platform) return false;
      if (domain === 'commercial' && productId && r.productId !== productId) return false;
      return true;
    });
  }

  purgeExpired() {
    const summary = {};
    for (const domain of Object.keys(MEMORY_DOMAINS)) {
      const rows = this._readRaw(domain);
      this._writeRaw(domain, rows);
      summary[domain] = rows.length;
    }
    return summary;
  }

  status() {
    const counts = {};
    for (const domain of Object.keys(MEMORY_DOMAINS)) {
      counts[domain] = this._readRaw(domain).length;
    }
    return { domains: counts };
  }
}
