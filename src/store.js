import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { applyV7Migration } from './core/migration-v7.js';
import { applyV8Migration } from './core/migration-v8.js';
import { now, uid, safeJsonParse } from './utils.js';
import { validateProduct } from './policy.js';
import { getPlatform } from './platforms/registry.js';
import { encryptSecret, decryptSecret, redactSecrets } from './security.js';
import { createOperation, createCapability, createDomainEvent, OPERATION_STATUSES } from './contracts.js';

const CURRENT_SCHEMA_VERSION = 8;
const EXTERNAL_JOB_KINDS=new Set(['publish-listing','reply-buyer','update-listing','edit-listing']);
function validLeaseTime(at,ms){return Number.isSafeInteger(at)&&at>=0&&Number.isSafeInteger(ms)&&ms>=1000&&ms<=600000&&Number.isSafeInteger(at+ms);}
const READY_DEPENDENCIES="NOT EXISTS (SELECT 1 FROM job_dependencies d LEFT JOIN jobs parent ON parent.id=d.depends_on_job_id WHERE d.job_id=jobs.id AND (parent.id IS NULL OR parent.status<>d.required_status))";
function schedulerPriority(row,at){
 if(at-Date.parse(row.created_at)>=300000)return -1;
 if(row.kind==='update-listing'&&safeJsonParse(row.payload,{})?.availability==='sold')return 0;
 return ({'reply-buyer':1,'update-listing':2,'edit-listing':3,'publish-listing':4,'prepare-listing':5,'sync-inbox':6})[row.kind]??7;
}

const baseSchema = `
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  photos TEXT NOT NULL,
  condition TEXT NOT NULL,
  location TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  platform TEXT NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL,
  external_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(product_id, platform)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  product_id TEXT REFERENCES products(id),
  platform TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skills (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  operation TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  steps TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teach_runs (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  steps TEXT NOT NULL DEFAULT '[]',
  skill_id TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

const v2Schema = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  account_label TEXT NOT NULL DEFAULT '',
  encrypted_session TEXT,
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  last_checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  external_id TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  listing_id TEXT REFERENCES listings(id),
  buyer_name TEXT NOT NULL DEFAULT '',
  buyer_handle TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  last_message_at TEXT,
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(platform, external_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  direction TEXT NOT NULL,
  sender TEXT NOT NULL,
  body TEXT NOT NULL,
  media_json TEXT NOT NULL DEFAULT '[]',
  is_offer INTEGER NOT NULL DEFAULT 0,
  offer_amount INTEGER,
  status TEXT NOT NULL DEFAULT 'received',
  created_at TEXT NOT NULL,
  UNIQUE(conversation_id, external_id)
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  product_id TEXT REFERENCES products(id),
  conversation_id TEXT REFERENCES conversations(id),
  listing_id TEXT REFERENCES listings(id),
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  requested_via TEXT NOT NULL DEFAULT 'ui',
  decision_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE IF NOT EXISTS evidence (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  screenshot_path TEXT,
  trace_path TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS whatsapp_auth (
  key TEXT PRIMARY KEY,
  encrypted_value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backups (
  id TEXT PRIMARY KEY,
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  includes_sessions INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`;

const v3Schema = `
CREATE TABLE IF NOT EXISTS operations (
  id TEXT PRIMARY KEY,
  business_key TEXT UNIQUE NOT NULL,
  intent TEXT NOT NULL,
  platform TEXT NOT NULL,
  account_id TEXT,
  product_id TEXT REFERENCES products(id),
  preconditions_json TEXT NOT NULL DEFAULT '[]',
  risk TEXT NOT NULL DEFAULT 'medium',
  capability_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  attempt INTEGER NOT NULL DEFAULT 0,
  deadline_at TEXT,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS capabilities (
  platform TEXT NOT NULL,
  action TEXT NOT NULL,
  available INTEGER NOT NULL DEFAULT 0,
  technically_verified INTEGER NOT NULL DEFAULT 0,
  permitted INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  interface_fingerprint TEXT,
  procedure_version INTEGER NOT NULL DEFAULT 1,
  blocked_reason TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (platform, action)
);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  target TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  idempotency_key TEXT UNIQUE NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
`;

function inflateProduct(row) {
  if (!row) return null;
  const meta = safeJsonParse(row.metadata_json, {});
  return {
    ...(meta && typeof meta === 'object' ? meta : {}),
    id: row.id,
    title: row.title,
    description: row.description,
    priceCents: row.price_cents,
    price: row.price_cents / 100,
    photos: safeJsonParse(row.photos, []),
    condition: row.condition,
    location: row.location,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function inflateJob(row) {
  return row
    ? {
        id: row.id,
        productId: row.product_id,
        platform: row.platform,
        kind: row.kind,
        status: row.status,
        idempotencyKey: row.idempotency_key,
        attempts: row.attempts,
        nextAttemptAt: row.next_attempt_at ?? 0,
        leaseToken: row.lease_token??null,
        leaseExpiresAt: row.lease_expires_at??0,
        error: row.error,
        payload: safeJsonParse(row.payload, {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateSkill(row) {
  return row
    ? {
        id: row.id,
        platform: row.platform,
        operation: row.operation,
        version: row.version,
        status: row.status,
        steps: safeJsonParse(row.steps, []),
        notes: row.notes,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateListing(row) {
  return row
    ? {
        id: row.id,
        productId: row.product_id,
        platform: row.platform,
        status: row.status,
        data: safeJsonParse(row.data, {}),
        externalUrl: row.external_url,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateAccount(row) {
  return row
    ? {
        id: row.id,
        platform: row.platform,
        status: row.status,
        accountLabel: row.account_label,
        hasSession: Boolean(row.encrypted_session),
        capabilities: safeJsonParse(row.capabilities_json, {}),
        lastCheckedAt: row.last_checked_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateConversation(row) {
  return row
    ? {
        id: row.id,
        platform: row.platform,
        externalId: row.external_id,
        productId: row.product_id,
        listingId: row.listing_id,
        buyerName: row.buyer_name,
        buyerHandle: row.buyer_handle,
        status: row.status,
        lastMessageAt: row.last_message_at,
        unreadCount: row.unread_count,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateMessage(row) {
  return row
    ? {
        id: row.id,
        conversationId: row.conversation_id,
        externalId: row.external_id,
        direction: row.direction,
        sender: row.sender,
        body: row.body,
        media: safeJsonParse(row.media_json, []),
        isOffer: Boolean(row.is_offer),
        offerAmount: row.offer_amount,
        status: row.status,
        createdAt: row.created_at,
      }
    : null;
}

function inflateApproval(row) {
  return row
    ? {
        id: row.id,
        type: row.type,
        productId: row.product_id,
        conversationId: row.conversation_id,
        listingId: row.listing_id,
        summary: row.summary,
        payload: safeJsonParse(row.payload_json, {}),
        status: row.status,
        requestedVia: row.requested_via,
        decisionNote: row.decision_note,
        createdAt: row.created_at,
        resolvedAt: row.resolved_at,
      }
    : null;
}

function inflateEvidence(row) {
  return row
    ? {
        id: row.id,
        entityType: row.entity_type,
        entityId: row.entity_id,
        action: row.action,
        status: row.status,
        details: safeJsonParse(row.details_json, {}),
        screenshotPath: row.screenshot_path,
        tracePath: row.trace_path,
        createdAt: row.created_at,
      }
    : null;
}

function inflateBackup(row) {
  return row
    ? {
        id: row.id,
        filePath: row.file_path,
        sha256: row.sha256,
        sizeBytes: row.size_bytes,
        includesSessions: Boolean(row.includes_sessions),
        createdAt: row.created_at,
      }
    : null;
}

function inflateOperation(row) {
  return row
    ? {
        id: row.id,
        businessKey: row.business_key,
        intent: row.intent,
        platform: row.platform,
        accountId: row.account_id,
        productId: row.product_id,
        preconditions: safeJsonParse(row.preconditions_json, []),
        risk: row.risk,
        capability: safeJsonParse(row.capability_json, {}),
        status: row.status,
        attempt: row.attempt,
        deadlineAt: row.deadline_at,
        evidenceRefs: safeJsonParse(row.evidence_refs_json, []),
        version: row.version,
        lastError: row.last_error,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateCapability(row) {
  return row
    ? {
        platform: row.platform,
        action: row.action,
        available: Boolean(row.available),
        technicallyVerified: Boolean(row.technically_verified),
        permitted: Boolean(row.permitted),
        lastCheckedAt: row.last_checked_at,
        interfaceFingerprint: row.interface_fingerprint,
        procedureVersion: row.procedure_version,
        blockedReason: row.blocked_reason,
        updatedAt: row.updated_at,
      }
    : null;
}

function inflateOutbox(row) {
  return row
    ? {
        id: row.id,
        topic: row.topic,
        target: row.target,
        payload: safeJsonParse(row.payload_json, {}),
        status: row.status,
        attempts: row.attempts,
        idempotencyKey: row.idempotency_key,
        lastError: row.last_error,
        createdAt: row.created_at,
        sentAt: row.sent_at,
      }
    : null;
}

function decodeSettingRow(row) {
  if (!row) return null;
  const { value, value_type: valueType } = row;
  if (valueType === 'string') return String(value);
  if (valueType === 'boolean') return value === 'true' || value === '1';
  if (valueType === 'number') return Number(value);
  if (valueType === 'null') return null;
  if (valueType === 'json') return safeJsonParse(value, null);

  // Migração conservadora para linhas legadas sem value_type:
  // Nunca converte dígitos puros (ex: telefone '5511999999999') em number!
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (typeof value === 'string' && (value.startsWith('{') || value.startsWith('[') || value.startsWith('"'))) {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

/**
 * Repositório SQLite local-first para o Desapega Hybrid.
 * Mantém compatibilidade total com os métodos originais e adiciona suporte a
 * contas, conversas, mensagens, aprovações, evidências, WhatsApp auth e backups.
 */
export class Store {
  constructor(dataDir, { memory = false } = {}) {
    this.memory = memory;
    this.dataDir = memory ? null : path.resolve(dataDir);
    this.dbPath = memory ? ':memory:' : path.join(this.dataDir, 'desapega.sqlite');
    this._txDepth = 0;

    if (!memory) fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(this.dbPath);
    try { this._runMigrations(); } catch (error) { this.db.close(); throw error; }
  }

  _runMigrations() {
    this.db.exec(baseSchema);
    const applied = new Set(
      this.db
        .prepare('SELECT version FROM schema_migrations')
        .all()
        .map((r) => r.version),
    );

    if (!applied.has(1)) {
      this.db
        .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(1, 'base_schema', now());
    }

    if (!applied.has(2)) {
      this.transaction(() => {
        this.db.exec(v2Schema);
        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(2, 'accounts_inbox_approvals_evidence_backups', now());
      });
    } else {
      // Garante tabelas em bancos já marcados com v2
      this.db.exec(v2Schema);
    }

    const settingsCols = this.db.prepare('PRAGMA table_info(settings)').all();
    const hasValueType = settingsCols.some((c) => c.name === 'value_type');
    const productCols = this.db.prepare('PRAGMA table_info(products)').all();
    const hasMetadataJson = productCols.some((c) => c.name === 'metadata_json');
    if (!hasMetadataJson) {
      this.db.exec("ALTER TABLE products ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}'");
    }
    if (!applied.has(3)) {
      this.transaction(() => {
        if (!hasValueType) {
          this.db.exec('ALTER TABLE settings ADD COLUMN value_type TEXT');
        }
        this.db.exec(v3Schema);
        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(3, 'typed_settings_operations_capabilities_outbox', now());
      });
    } else {
      if (!hasValueType) {
        this.db.exec('ALTER TABLE settings ADD COLUMN value_type TEXT');
      }
      this.db.exec(v3Schema);
    }
    // Check inside the transaction so concurrent openers cannot race ALTER.
    this.transaction(() => {
      const cols=this.db.prepare('PRAGMA table_info(jobs)').all();
      if(!cols.some(c=>c.name==='next_attempt_at'))this.db.exec('ALTER TABLE jobs ADD COLUMN next_attempt_at INTEGER NOT NULL DEFAULT 0');
      this.db.exec('CREATE INDEX IF NOT EXISTS jobs_ready_idx ON jobs(status,next_attempt_at,created_at)');
      this.db.prepare('INSERT OR IGNORE INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)').run(4,'durable_retry_deadline',now());
      this.db.exec(`CREATE TABLE IF NOT EXISTS job_dependencies (
        job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
        depends_on_job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE RESTRICT,
        required_status TEXT NOT NULL CHECK(required_status IN ('prepared','completed','published')),
        PRIMARY KEY(job_id,depends_on_job_id),CHECK(job_id<>depends_on_job_id)
      ); CREATE INDEX IF NOT EXISTS job_dependencies_parent_idx ON job_dependencies(depends_on_job_id);`);
      this.db.prepare('INSERT OR IGNORE INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)').run(5,'immutable_job_dependencies',now());
      if(!cols.some(c=>c.name==='lease_token'))this.db.exec('ALTER TABLE jobs ADD COLUMN lease_token TEXT');
      if(!cols.some(c=>c.name==='lease_expires_at'))this.db.exec('ALTER TABLE jobs ADD COLUMN lease_expires_at INTEGER NOT NULL DEFAULT 0');
      this.db.prepare('INSERT OR IGNORE INTO schema_migrations (version,name,applied_at) VALUES (?,?,?)').run(6,'job_attempt_leases',now());
    });
    applyV7Migration(this, { backupExisting: applied.has(6) && !applied.has(7) });
    applyV8Migration(this, { backupExisting: applied.has(1) });
  }

  /**
   * Retorna a versão atual do schema aplicado.
   */
  getSchemaVersion() {
    const row = this.db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get();
    return row?.version ?? CURRENT_SCHEMA_VERSION;
  }

  close() {
    this.db.close();
  }

  /**
   * Executa uma função dentro de uma transação SQLite (suporta aninhamento via SAVEPOINT).
   */
  transaction(fn) {
    const isOuter = this._txDepth === 0;
    const spName = `sp_${this._txDepth}`;
    this._txDepth += 1;

    if (isOuter) {
      this.db.exec('BEGIN IMMEDIATE');
    } else {
      this.db.exec(`SAVEPOINT ${spName}`);
    }

    try {
      const result = fn();
      if (isOuter) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
      return result;
    } catch (err) {
      try {
        if (isOuter) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          this.db.exec(`RELEASE SAVEPOINT ${spName}`);
        }
      } catch {
        // Ignora erro secundário de rollback.
      }
      throw err;
    } finally {
      this._txDepth -= 1;
    }
  }

  // ==================== AUDITORIA ====================

  audit(action, details = {}) {
    const sanitized = redactSecrets(details);
    this.db
      .prepare('INSERT INTO audit (id, action, details, created_at) VALUES (?, ?, ?, ?)')
      .run(uid(), action, JSON.stringify(sanitized ?? {}), now());
  }

  listAudit(limit = 50) {
    return this.db
      .prepare('SELECT * FROM audit ORDER BY created_at DESC LIMIT ?')
      .all(Math.min(250, Math.max(1, limit)))
      .map((r) => ({ id: r.id, action: r.action, details: safeJsonParse(r.details), createdAt: r.created_at }));
  }

  // ==================== CONFIGURAÇÕES (SETTINGS) ====================

  setSetting(key, value) {
    let serialized;
    let valueType;
    if (value === null || value === undefined) {
      serialized = 'null';
      valueType = 'null';
    } else if (typeof value === 'string') {
      serialized = value;
      valueType = 'string';
    } else if (typeof value === 'boolean') {
      serialized = value ? 'true' : 'false';
      valueType = 'boolean';
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      serialized = String(value);
      valueType = 'number';
    } else {
      serialized = JSON.stringify(value);
      valueType = 'json';
    }

    this.db
      .prepare(
        'INSERT INTO settings (key, value, value_type) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, value_type=excluded.value_type',
      )
      .run(String(key), serialized, valueType);
    return this.getSetting(key);
  }

  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value, value_type FROM settings WHERE key = ?').get(String(key));
    if (!row) return fallback;
    return decodeSettingRow(row);
  }

  deleteSetting(key) {
    const res = this.db.prepare('DELETE FROM settings WHERE key = ?').run(String(key));
    return res.changes > 0;
  }

  listSettings() {
    const out = {};
    for (const row of this.db.prepare('SELECT key, value, value_type FROM settings ORDER BY key ASC').all()) {
      out[row.key] = decodeSettingRow(row);
    }
    return out;
  }

  // ==================== PRODUTOS ====================

  addProduct(input) {
    const result = validateProduct(input);
    if (!result.ok) throw new Error(result.errors.join(' '));
    const p = result.value;
    const id = uid();
    const date = now();
    const meta = {};
    for (const k of ['brand', 'model', 'storage', 'batteryHealth', 'minPriceCents', 'city', 'neighborhood','category']) {
      if (p[k] !== undefined) meta[k] = p[k];
    }
    this.db
      .prepare(
        'INSERT INTO products (id, title, description, price_cents, photos, condition, location, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, p.title, p.description, p.priceCents, JSON.stringify(p.photos), p.condition, p.location, JSON.stringify(meta), date, date);
    this.audit('product.created', { productId: id });
    return this.getProduct(id);
  }

  updateProductPrice(id,priceCents){
    if(!Number.isSafeInteger(priceCents)||priceCents<=0||priceCents>100000000||!this.getProduct(id))throw Error('Produto ou preço inválido.');
    this.db.prepare('UPDATE products SET price_cents=?,updated_at=? WHERE id=?').run(priceCents,now(),id);
    this.audit('product.price.updated',{productId:id,priceCents});return this.getProduct(id);
  }

  getProduct(id) {
    return inflateProduct(this.db.prepare('SELECT * FROM products WHERE id = ?').get(id));
  }

  listProducts() {
    return this.db.prepare('SELECT * FROM products ORDER BY created_at DESC').all().map(inflateProduct);
  }

  // ==================== FILA DE TAREFAS (JOBS) ====================

  addPrepareJob(productId, platform, {publishRequested=false}={}) {
    getPlatform(platform);
    if (platform === 'lab') throw new Error('Use OLX ou Facebook na preparação de anúncios.');
    if (!this.getProduct(productId)) throw new Error('Produto não encontrado.');
    const key = `prepare:${productId}:${platform}`;
    return this.addJob({
      productId,
      platform,
      kind: 'prepare-listing',
      idempotencyKey: key,
      payload: {publishRequested:publishRequested===true},
    });
  }

  addJob({ productId = null, platform, kind, idempotencyKey = null, payload = {}, dependencies = undefined }) {
    return this.transaction(()=>this._insertJob({productId,platform,kind,idempotencyKey,payload,dependencies}));
  }

  getJobDependencies(id){
    return this.db.prepare('SELECT d.depends_on_job_id AS jobId,d.required_status AS requiredStatus,j.status AS status FROM job_dependencies d JOIN jobs j ON j.id=d.depends_on_job_id WHERE d.job_id=? ORDER BY d.depends_on_job_id').all(id).map(r=>({...r}));
  }

  _insertJob({productId,platform,kind,idempotencyKey,payload,dependencies}){
    getPlatform(platform);
    const allowedKinds = ['prepare-listing', 'publish-listing', 'sync-inbox', 'reply-buyer', 'update-listing', 'edit-listing'];
    if (!allowedKinds.includes(kind)) {
      throw new Error(`Tipo de tarefa inválido: ${kind}`);
    }
    if (productId && !this.getProduct(productId)) {
      throw new Error('Produto não encontrado.');
    }
    const key = idempotencyKey || `${kind}:${productId || 'none'}:${platform}:${uid()}`;
    const deps=dependencies??[];
    if(!Array.isArray(deps)||deps.length>16||new Set(deps.map(d=>d?.jobId)).size!==deps.length)throw Error('Dependências inválidas.');
    for(const d of deps){const parent=this.getJob(d?.jobId??'');if(!parent||parent.productId!==productId||!['prepared','completed','published'].includes(d.requiredStatus))throw Error('Dependência ausente, inválida ou de outro produto.');}
    const date = now();
    const id = uid();
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO jobs
        (id, product_id, platform, kind, status, idempotency_key, payload, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, productId, platform, kind, 'queued', key, JSON.stringify(payload ?? {}), date, date);

    const row = this.db.prepare('SELECT * FROM jobs WHERE idempotency_key = ?').get(key);
    if (res.changes > 0) {
      const insert=this.db.prepare('INSERT INTO job_dependencies(job_id,depends_on_job_id,required_status) VALUES (?,?,?)');
      for(const d of deps)insert.run(row.id,d.jobId,d.requiredStatus);
      this.audit(`job.${kind}.requested`, { jobId: row.id, platform, productId, dependencies:deps });
    }else if(dependencies!==undefined){
      if(row.product_id!==productId||row.platform!==platform||row.kind!==kind)throw Error('Dependências imutáveis: chave pertence a outra tarefa.');
      const existing=this.getJobDependencies(row.id).map(({jobId,requiredStatus})=>({jobId,requiredStatus}));
      const wanted=deps.map(({jobId,requiredStatus})=>({jobId,requiredStatus})).sort((a,b)=>a.jobId.localeCompare(b.jobId));
      if(JSON.stringify(existing)!==JSON.stringify(wanted))throw Error('Dependências imutáveis: chave de idempotência já utilizada.');
    }
    return inflateJob(row);
  }

  listJobs({ status = null, kind = null, platform = null } = {}) {
    const clauses = [];
    const params = [];
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    if (kind) {
      clauses.push('kind = ?');
      params.push(kind);
    }
    if (platform) {
      clauses.push('platform = ?');
      params.push(platform);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.prepare(`SELECT * FROM jobs ${where} ORDER BY created_at DESC`).all(...params).map(inflateJob);
  }

  getJob(id) {
    return inflateJob(this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id));
  }

  getJobByIdempotencyKey(key) {
    return inflateJob(this.db.prepare('SELECT * FROM jobs WHERE idempotency_key = ?').get(key));
  }

  claimNextJob({ kinds = null, eligible = null, excludeRunningPlatforms = false, at = Date.now(), prioritize = false, leaseAt=Date.now(),leaseMs=120000 } = {}) {
    if(!Number.isSafeInteger(at)||at<0||!validLeaseTime(leaseAt,leaseMs))throw Error('Invalid scheduler or lease timestamp');
    return this.transaction(() => {
      let row;
      if (typeof eligible === 'function'||excludeRunningPlatforms||prioritize) {
        const rows=this.db.prepare("SELECT * FROM jobs WHERE status = 'queued' AND next_attempt_at <= ? AND "+READY_DEPENDENCIES+(excludeRunningPlatforms?" AND NOT EXISTS (SELECT 1 FROM jobs AS active WHERE (active.status = 'running' OR (active.status='awaiting_verification' AND active.lease_token IS NOT NULL)) AND active.platform = jobs.platform)":"")+" ORDER BY created_at ASC, id ASC").all(at);
        if(prioritize)rows.sort((a,b)=>schedulerPriority(a,at)-schedulerPriority(b,at));
        row=rows.find(r=>(!kinds?.length||kinds.includes(r.kind))&&(typeof eligible!=='function'||eligible(inflateJob(r))));
      } else if (Array.isArray(kinds) && kinds.length > 0) {
        const placeholders = kinds.map(() => '?').join(',');
        row = this.db
          .prepare(`SELECT id FROM jobs WHERE status = 'queued' AND next_attempt_at <= ? AND ${READY_DEPENDENCIES} AND kind IN (${placeholders}) ORDER BY created_at ASC LIMIT 1`)
          .get(at,...kinds);
      } else {
        row = this.db.prepare("SELECT id FROM jobs WHERE status = 'queued' AND next_attempt_at <= ? AND "+READY_DEPENDENCIES+" ORDER BY created_at ASC LIMIT 1").get(at);
      }
      if (!row) return null;
      const date = now();
      const updated = this.db
        .prepare("UPDATE jobs SET status = 'running', attempts = attempts + 1, next_attempt_at = 0, lease_token=?,lease_expires_at=?,updated_at = ? WHERE id = ? AND status = 'queued'")
        .run(uid(),leaseAt+leaseMs,date,row.id);
      return updated.changes ? this.getJob(row.id) : null;
    });
  }

  // A reconciliation is a read-only observation but owns the same platform session.
  // Do not reclaim merely because a deadline expired: the old browser may still be live.
  claimReconciliation(job,{at=Date.now(),leaseMs=120000}={}){
    if(!validLeaseTime(at,leaseMs))throw Error('Invalid reconciliation lease');
    return this.transaction(()=>{
      const current=this.getJob(job?.id??'');
      if(!current||current.status!=='awaiting_verification'||current.attempts!==job.attempts||current.leaseToken||current.platform!==job.platform)return null;
      if(this.db.prepare("SELECT 1 FROM jobs WHERE platform=? AND (status='running' OR (status='awaiting_verification' AND lease_token IS NOT NULL)) LIMIT 1").get(current.platform))return null;
      this.db.prepare('UPDATE jobs SET lease_token=?,lease_expires_at=? WHERE id=?').run(uid(),at+leaseMs,current.id);
      return this.getJob(current.id);
    });
  }
  reconciliationCurrent(job,{at=Date.now()}={}){
    const current=this.getJob(job?.id??'');
    return Boolean(current&&current.status==='awaiting_verification'&&job?.leaseToken&&current.leaseToken===job.leaseToken&&current.attempts===job.attempts&&current.platform===job.platform&&current.kind===job.kind&&current.productId===job.productId&&current.leaseExpiresAt>at);
  }
  renewReconciliation(job,{at=Date.now(),leaseMs=120000}={}){
    if(!validLeaseTime(at,leaseMs))throw Error('Invalid reconciliation renewal');
    return this.transaction(()=>{if(!this.reconciliationCurrent(job,{at}))return false;this.db.prepare('UPDATE jobs SET lease_expires_at=MAX(lease_expires_at,?) WHERE id=?').run(at+leaseMs,job.id);return true;});
  }
  releaseReconciliation(job){
    return this.transaction(()=>Boolean(job?.leaseToken&&this.db.prepare("UPDATE jobs SET lease_token=NULL,lease_expires_at=0 WHERE id=? AND status='awaiting_verification' AND lease_token=?").run(job.id,job.leaseToken).changes));
  }

  // A lease gates effects, not permission to launch a second browser while its owner may still run.
  _sameClaim(current,job){return Boolean(current&&current.status==='running'&&job?.leaseToken&&current.leaseToken===job.leaseToken&&current.attempts===job.attempts&&current.kind===job.kind&&current.platform===job.platform&&current.productId===job.productId);}
  assertJobLease(job,{at=Date.now()}={}){
    const current=this.getJob(job?.id??'');
    if(!this._sameClaim(current,job)||!Number.isSafeInteger(at)||current.leaseExpiresAt<=at)throw Error('Lease da tentativa expirado ou obsoleto.');
    return current;
  }
  renewJobLease(job,{at=Date.now(),leaseMs=120000}={}){
    if(!validLeaseTime(at,leaseMs))throw Error('Invalid lease renewal');
    return this.transaction(()=>{const current=this.getJob(job?.id??'');if(!this._sameClaim(current,job)||current.leaseExpiresAt<=at)return false;
      this.db.prepare('UPDATE jobs SET lease_expires_at=? WHERE id=?').run(Math.max(current.leaseExpiresAt,at+leaseMs),job.id);return true;});
  }
  setClaimedJobStatus(job,status,error=null){return this.transaction(()=>{this.assertJobLease(job);return this.setJobStatus(job.id,status,error);});}
  // Call only after this owner has stopped/returned; expiry alone must not release a live browser.
  abandonExpiredJob(job,{at=Date.now(),maxAttempts=5}={}){
    return this.transaction(()=>{const current=this.getJob(job?.id??'');if(!this._sameClaim(current,job)||!Number.isSafeInteger(at)||current.leaseExpiresAt>at)return null;
      return this.setJobStatus(job.id,EXTERNAL_JOB_KINDS.has(current.kind)?'awaiting_verification':current.attempts>=maxAttempts?'failed':'queued','Lease expirado após retorno do executor; reconciliar efeitos externos.');});
  }

  // Only read/local jobs can be rescheduled here. External effects require reconciliation.
  scheduleJobRetry(job, at, error = null) {
    if(!Number.isSafeInteger(at)||at<=0||!['prepare-listing','sync-inbox'].includes(job?.kind))throw Error('Invalid retry schedule');
    return this.transaction(()=>{
      this.assertJobLease(job);
      this.db.prepare("UPDATE jobs SET status='queued',next_attempt_at=?,lease_token=NULL,lease_expires_at=0,error=?,updated_at=? WHERE id=?").run(at,error,now(),job.id);
      this.audit('job.retry_scheduled',{jobId:job.id,attempt:job.attempts,nextAttemptAt:at});
      return this.getJob(job.id);
    });
  }

  setJobStatus(id, status, error = null) {
    const allowed = ['queued', 'running', 'prepared', 'completed', 'published', 'awaiting_verification', 'failed', 'needs_teaching', 'needs_attention', 'cancelled'];
    if (!allowed.includes(status)) throw new Error('Estado de tarefa inválido');
    return this.transaction(() => {
      const previous = status === 'awaiting_verification' ? this.getJob(id) : null;
      this.db.prepare('UPDATE jobs SET status = ?, next_attempt_at = 0, lease_token=CASE WHEN ?=\'running\' THEN lease_token ELSE NULL END,lease_expires_at=CASE WHEN ?=\'running\' THEN lease_expires_at ELSE 0 END,error = ?, updated_at = ? WHERE id = ?').run(status,status,status,error,now(),id);
      const uncertain = previous && previous.status !== status && EXTERNAL_JOB_KINDS.has(previous.kind) && previous.attempts > 0;
      this.audit('job.status', { jobId: id, status, error, ...(uncertain ? { attempt: previous.attempts } : {}) });
      return this.getJob(id);
    });
  }

  /**
   * Recupera tarefas que ficaram em estado 'running' após queda abrupta do processo.
   */
  recoverInterruptedJobs({ maxAttempts = 5 } = {}) {
    return this.transaction(() => {
      // Only called once the exclusive process lock has been acquired.
      this.db.exec("UPDATE jobs SET lease_token=NULL,lease_expires_at=0 WHERE status='awaiting_verification' AND lease_token IS NOT NULL");
      const stuck = this.db.prepare("SELECT * FROM jobs WHERE status = 'running'").all();
      const recovered = [];
      for (const job of stuck) {
        const externalMutation = ['publish-listing', 'reply-buyer', 'update-listing','edit-listing'].includes(job.kind);
        const nextStatus = externalMutation ? 'awaiting_verification' : job.attempts >= maxAttempts ? 'failed' : 'queued';
        const errorMsg =
          nextStatus === 'failed'
            ? 'Limite máximo de tentativas excedido após interrupção.'
            : externalMutation ? 'Operação interrompida: aguarda confirmação externa antes de repetir.' : 'Tarefa recuperada automaticamente após reinício.';
        const result = this.setJobStatus(job.id, nextStatus, errorMsg);
        this.audit('job.recovered', { jobId: job.id, nextStatus, attempts: job.attempts });
        recovered.push(result);
      }
      return recovered;
    });
  }

  // ==================== ANÚNCIOS (LISTINGS) ====================

  saveListingDraft(productId, platform, data) {
    const date = now();
    const existing = this.db
      .prepare('SELECT id FROM listings WHERE product_id = ? AND platform = ?')
      .get(productId, platform);
    if (existing) {
      this.db.prepare('UPDATE listings SET data = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(data), date, existing.id);
      return this.getListing(existing.id);
    }
    const id = uid();
    this.db
      .prepare('INSERT INTO listings VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, productId, platform, 'draft', JSON.stringify(data), null, date, date);
    this.audit('listing.draft.created', { listingId: id, productId, platform });
    return this.getListing(id);
  }

  getListing(id) {
    return inflateListing(this.db.prepare('SELECT * FROM listings WHERE id = ?').get(id));
  }

  getListingByProductAndPlatform(productId, platform) {
    return inflateListing(
      this.db.prepare('SELECT * FROM listings WHERE product_id = ? AND platform = ?').get(productId, platform),
    );
  }

  listListings({ platform = null, status = null } = {}) {
    const clauses = [];
    const params = [];
    if (platform) {
      clauses.push('platform = ?');
      params.push(platform);
    }
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.prepare(`SELECT * FROM listings ${where} ORDER BY created_at DESC`).all(...params).map(inflateListing);
  }

  updateListingStatus(id, status, externalUrl = undefined) {
    const allowed = ['draft', 'prepared', 'published', 'paused', 'sold', 'error'];
    if (!allowed.includes(status)) throw new Error(`Status de anúncio inválido: ${status}`);
    const date = now();
    if (externalUrl !== undefined) {
      this.db
        .prepare('UPDATE listings SET status = ?, external_url = ?, updated_at = ? WHERE id = ?')
        .run(status, externalUrl, date, id);
    } else {
      this.db.prepare('UPDATE listings SET status = ?, updated_at = ? WHERE id = ?').run(status, date, id);
    }
    this.audit('listing.status', { listingId: id, status, externalUrl });
    return this.getListing(id);
  }

  // ==================== ENSINO E HABILIDADES (TEACH & SKILLS) ====================

  createTeachRun(platform, operation) {
    getPlatform(platform);
    if (!['publish', 'messages', 'edit', 'close'].includes(operation)) {
      throw new Error('Operação de ensino inválida');
    }
    const id = uid();
    this.db
      .prepare('INSERT INTO teach_runs (id, platform, operation, status, steps, started_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, platform, operation, 'recording', '[]', now());
    this.audit('teaching.started', { runId: id, platform, operation });
    return this.getTeachRun(id);
  }

  getTeachRun(id) {
    const r = this.db.prepare('SELECT * FROM teach_runs WHERE id = ?').get(id);
    return (
      r && {
        id: r.id,
        platform: r.platform,
        operation: r.operation,
        status: r.status,
        steps: safeJsonParse(r.steps, []),
        skillId: r.skill_id,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
      }
    );
  }

  finishTeachRun(runId, steps) {
    const run = this.getTeachRun(runId);
    if (!run || run.status !== 'recording') throw new Error('Gravação inexistente ou finalizada');
    const skillId = uid();
    const date = now();
    const row = this.db
      .prepare('SELECT MAX(version) AS version FROM skills WHERE platform = ? AND operation = ?')
      .get(run.platform, run.operation);
    this.db
      .prepare('INSERT INTO skills VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(
        skillId,
        run.platform,
        run.operation,
        (row.version ?? 0) + 1,
        'draft',
        JSON.stringify(steps),
        'Revisar seletores e parâmetros antes de utilizar.',
        date,
        date,
      );
    this.db
      .prepare("UPDATE teach_runs SET status = 'complete', steps = ?, skill_id = ?, finished_at = ? WHERE id = ?")
      .run(JSON.stringify(steps), skillId, date, runId);
    this.audit('teaching.completed', { runId, skillId, steps: steps.length });
    return this.getSkill(skillId);
  }

  getSkill(id) {
    return inflateSkill(this.db.prepare('SELECT * FROM skills WHERE id = ?').get(id));
  }

  listSkills({ platform = null, operation = null } = {}) {
    const clauses = [];
    const params = [];
    if (platform) {
      clauses.push('platform = ?');
      params.push(platform);
    }
    if (operation) {
      clauses.push('operation = ?');
      params.push(operation);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.prepare(`SELECT * FROM skills ${where} ORDER BY created_at DESC`).all(...params).map(inflateSkill);
  }

  reviewSkill(id) {
    const skill = this.getSkill(id);
    if (!skill) throw new Error('Habilidade não encontrada');
    if (!skill.steps.length) throw new Error('Habilidade vazia não pode ser aprovada');
    this.db.prepare("UPDATE skills SET status = 'reviewed', updated_at = ? WHERE id = ?").run(now(), id);
    this.audit('skill.reviewed', { skillId: id });
    return this.getSkill(id);
  }

  rollbackSkill(id) {
    const target = this.getSkill(id);
    if (!target) throw new Error('Habilidade não encontrada');
    return this.transaction(() => {
      const prev = this.db
        .prepare(
          'SELECT * FROM skills WHERE platform = ? AND operation = ? AND version < ? ORDER BY version DESC LIMIT 1',
        )
        .get(target.platform, target.operation, target.version);
      if (!prev) throw new Error('Não há versão anterior disponível para rollback.');
      this.db.prepare("UPDATE skills SET status = 'deprecated', updated_at = ? WHERE id = ?").run(now(), target.id);
      this.db.prepare("UPDATE skills SET status = 'reviewed', updated_at = ? WHERE id = ?").run(now(), prev.id);
      this.audit('skill.rollback', { fromSkillId: target.id, toSkillId: prev.id });
      return this.getSkill(prev.id);
    });
  }

  // ==================== CONTAS DE PLATAFORMA (ACCOUNTS) ====================

  upsertAccount({ platform, status = 'disconnected', accountLabel, session, capabilities = {}, lastCheckedAt = null }) {
    getPlatform(platform);
    const date = now();
    const existing = this.db.prepare('SELECT * FROM accounts WHERE platform = ?').get(platform);
    const encryptedSession =
      session === undefined
        ? existing?.encrypted_session ?? null
        : session === null
          ? null
          : encryptSecret(typeof session === 'string' ? session : JSON.stringify(session), { dataDir: this.dataDir });

    if (existing) {
      this.db
        .prepare(
          `UPDATE accounts
           SET status = ?, account_label = ?, encrypted_session = ?, capabilities_json = ?, last_checked_at = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          status,
          accountLabel ?? existing.account_label,
          encryptedSession,
          JSON.stringify(capabilities ?? {}),
          lastCheckedAt ?? existing.last_checked_at,
          date,
          existing.id,
        );
      this.audit('account.updated', { platform, status });
      return this.getAccount(platform);
    }

    const id = uid();
    this.db
      .prepare(
        `INSERT INTO accounts (id, platform, status, account_label, encrypted_session, capabilities_json, last_checked_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, platform, status, accountLabel ?? '', encryptedSession, JSON.stringify(capabilities ?? {}), lastCheckedAt, date, date);
    this.audit('account.created', { platform, status });
    return this.getAccount(platform);
  }

  getAccount(platform) {
    return inflateAccount(this.db.prepare('SELECT * FROM accounts WHERE platform = ?').get(platform));
  }

  getAccountSession(platform) {
    const row = this.db.prepare('SELECT encrypted_session FROM accounts WHERE platform = ?').get(platform);
    if (!row?.encrypted_session) return null;
    const raw = decryptSecret(row.encrypted_session, { dataDir: this.dataDir });
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  listAccounts() {
    return this.db.prepare('SELECT * FROM accounts ORDER BY platform ASC').all().map(inflateAccount);
  }

  deleteAccount(platform) {
    const res = this.db.prepare('DELETE FROM accounts WHERE platform = ?').run(platform);
    if (res.changes > 0) this.audit('account.deleted', { platform });
    return res.changes > 0;
  }

  // ==================== CONVERSAS E MENSAGENS (INBOX) ====================

  upsertConversation({
    platform,
    externalId,
    productId = null,
    listingId = null,
    buyerName = '',
    buyerHandle = '',
    status = 'open',
    lastMessageAt = null,
    unreadCount = 0,
  }) {
    getPlatform(platform);
    const date = now();
    const existing = this.db
      .prepare('SELECT * FROM conversations WHERE platform = ? AND external_id = ?')
      .get(platform, externalId);

    if (existing) {
      this.db
        .prepare(
          `UPDATE conversations
           SET product_id = COALESCE(?, product_id),
               listing_id = COALESCE(?, listing_id),
               buyer_name = CASE WHEN ? <> '' THEN ? ELSE buyer_name END,
               buyer_handle = CASE WHEN ? <> '' THEN ? ELSE buyer_handle END,
               status = ?,
               last_message_at = COALESCE(?, last_message_at),
               unread_count = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(
          productId,
          listingId,
          buyerName,
          buyerName,
          buyerHandle,
          buyerHandle,
          status,
          lastMessageAt,
          unreadCount,
          date,
          existing.id,
        );
      return this.getConversation(existing.id);
    }

    const id = uid();
    this.db
      .prepare(
        `INSERT INTO conversations
        (id, platform, external_id, product_id, listing_id, buyer_name, buyer_handle, status, last_message_at, unread_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, platform, externalId, productId, listingId, buyerName, buyerHandle, status, lastMessageAt ?? date, unreadCount, date, date);
    return this.getConversation(id);
  }

  getConversation(id) {
    return inflateConversation(this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id));
  }

  listConversations({ platform = null, status = null } = {}) {
    const clauses = [];
    const params = [];
    if (platform) {
      clauses.push('platform = ?');
      params.push(platform);
    }
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db
      .prepare(`SELECT * FROM conversations ${where} ORDER BY COALESCE(last_message_at, updated_at) DESC`)
      .all(...params)
      .map(inflateConversation);
  }

  addMessage({
    conversationId,
    externalId,
    direction,
    sender,
    body,
    media = [],
    isOffer = false,
    offerAmount = null,
    status = 'received',
    createdAt = null,
  }) {
    const conv = this.getConversation(conversationId);
    if (!conv) throw new Error('Conversa não encontrada.');
    const date = createdAt || now();
    const id = uid();

    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO messages
        (id, conversation_id, external_id, direction, sender, body, media_json, is_offer, offer_amount, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        conversationId,
        externalId,
        direction,
        sender,
        body,
        JSON.stringify(media ?? []),
        isOffer ? 1 : 0,
        offerAmount,
        status,
        date,
      );

    if (res.changes > 0) {
      const incrementUnread = direction === 'inbound' ? 1 : 0;
      this.db
        .prepare(
          'UPDATE conversations SET last_message_at = ?, unread_count = unread_count + ?, updated_at = ? WHERE id = ?',
        )
        .run(date, incrementUnread, now(), conversationId);
    }

    const row = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? AND external_id = ?')
      .get(conversationId, externalId);
    return { message: inflateMessage(row), inserted: res.changes > 0 };
  }

  setMessageDelivery(id,status){
    if(!['queued','sent','needs_attention','awaiting_verification','cancelled'].includes(status))throw Error('Estado de mensagem inválido.');
    this.db.prepare("UPDATE messages SET status=? WHERE id=? AND direction='outbound'").run(status,id);
  }

  listMessages(conversationId, limit = 100) {
    return this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(conversationId, Math.min(500, Math.max(1, limit)))
      .reverse().map(inflateMessage);
  }

  // ==================== APROVAÇÕES HUMANAS (APPROVALS) ====================

  createApproval({
    type,
    productId = null,
    conversationId = null,
    listingId = null,
    summary,
    payload = {},
    requestedVia = 'ui',
  }) {
    const id = uid();
    const date = now();
    this.db
      .prepare(
        `INSERT INTO approvals
        (id, type, product_id, conversation_id, listing_id, summary, payload_json, status, requested_via, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(id, type, productId, conversationId, listingId, summary, JSON.stringify(payload ?? {}), requestedVia, date);
    this.audit('approval.requested', { approvalId: id, type, requestedVia });
    return this.getApproval(id);
  }

  getApproval(id) {
    return inflateApproval(this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id));
  }

  listApprovals({ status = null } = {}) {
    if (status) {
      return this.db
        .prepare('SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC')
        .all(status)
        .map(inflateApproval);
    }
    return this.db.prepare('SELECT * FROM approvals ORDER BY created_at DESC').all().map(inflateApproval);
  }

  resolveApproval(id, { status, decisionNote = null }) {
    if (!['approved', 'rejected', 'expired'].includes(status)) {
      throw new Error('Status de aprovação inválido.');
    }
    return this.transaction(()=>{
      const existing = this.getApproval(id);
      if (!existing) throw new Error('Solicitação de aprovação não encontrada.');
      if (existing.status !== 'pending') throw new Error('Solicitação já foi resolvida.');
      const isOffer=existing.type==='closing'||existing.type==='discount';
      const notice=isOffer?this.getOutboxByIdempotencyKey('approval:'+id):null;
      if(notice?.status==='sending')throw Error('Notificação da proposta em envio; aguarde a confirmação antes de decidir.');
      if(notice?.status==='pending')this.cancelOutbox(notice.id,'Proposta resolvida antes da entrega.');
      this.db
        .prepare('UPDATE approvals SET status = ?, decision_note = ?, resolved_at = ? WHERE id = ?')
        .run(status, decisionNote, now(), id);
      this.audit('approval.resolved', { approvalId: id, status });
      return this.getApproval(id);
    });
  }

  // ==================== EVIDÊNCIAS (EVIDENCE) ====================

  // Resume only when all attempts ended in a local preflight rejection. No
  // external commit, legacy ambiguity, manually overridden job or browser
  // restriction can be turned into another publication by this recovery path.
  resumePreflightBlockedPublication(id){
    return this.transaction(()=>{
      const job=this.getJob(id);
      if(!job||job.kind!=='publish-listing'||job.status!=='needs_attention'||
        !['olx','facebook'].includes(job.platform)||!job.productId||
        job.idempotencyKey!=='publish-intent:'+job.productId+':'+job.platform||
        job.payload?.approved!==true||!Number.isSafeInteger(job.attempts)||job.attempts<1)return null;
      if(this.db.prepare("SELECT 1 AS found FROM jobs WHERE product_id=? AND platform=? AND kind='publish-listing' AND id<>? AND status<>'cancelled' LIMIT 1").get(job.productId,job.platform,id))return null;
      const evidence=this.db.prepare("SELECT action,status,details_json FROM evidence WHERE entity_type='job' AND entity_id=?").all(id);
      if(evidence.some(e=>e.action==='commit-started'||e.action==='publish-assisted-required'||e.action==='publish-listing'))return null;
      const attempts=new Set();
      for(const e of evidence){
        if(e.action!=='publish-blocked'||e.status!=='needs_attention')continue;
        let d;try{d=JSON.parse(e.details_json);}catch{return null;}
        if(d?.preflight===true&&d.platform===job.platform&&Number.isSafeInteger(d.attempt)&&d.attempt>=1&&d.attempt<=job.attempts)attempts.add(d.attempt);
      }
      if(attempts.size!==job.attempts)return null;
      const result=this.setJobStatus(id,'queued','Requisitos de publicação restabelecidos; intenção original retomada.');
      this.recordEvidence({entityType:'job',entityId:id,action:'publish-preflight-resumed',status:'queued',details:{platform:job.platform,attempt:job.attempts}});
      return result;
    });
  }

  // Both the current attempt and its unexpired lease gate external commit.
  getJobCommit(job){
    if(!job?.id||!Number.isSafeInteger(job.attempts)||job.attempts<1)return null;
    return inflateEvidence(this.db.prepare("SELECT * FROM evidence WHERE entity_type='job' AND entity_id=? AND action='commit-started' AND json_extract(details_json,'$.attempt')=? ORDER BY created_at DESC LIMIT 1").get(job.id,job.attempts));
  }
  beginJobCommit(job,details={}){
    return this.transaction(()=>{
      const current=this.assertJobLease(job);
      if(!EXTERNAL_JOB_KINDS.has(current.kind))throw Error('Tentativa externa obsoleta ou inválida.');
      if(this.getJobCommit(current))throw Error('Commit desta tentativa já registrado; reconciliar antes de repetir.');
      return this.recordEvidence({entityType:'job',entityId:current.id,action:'commit-started',status:'awaiting_verification',details:{...details,platform:current.platform,attempt:current.attempts}});
    });
  }

  recordEvidence({ entityType, entityId, action, status, details = {}, screenshotPath = null, tracePath = null }) {
    const id = uid();
    const date = now();
    const cleanDetails = redactSecrets(details ?? {});
    this.db
      .prepare(
        `INSERT INTO evidence (id, entity_type, entity_id, action, status, details_json, screenshot_path, trace_path, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, entityType, entityId, action, status, JSON.stringify(cleanDetails), screenshotPath, tracePath, date);
    return this.getEvidence(id);
  }

  getEvidence(id) {
    return inflateEvidence(this.db.prepare('SELECT * FROM evidence WHERE id = ?').get(id));
  }

  listEvidence({ entityType = null, entityId = null, limit = 50 } = {}) {
    const clauses = [];
    const params = [];
    if (entityType) {
      clauses.push('entity_type = ?');
      params.push(entityType);
    }
    if (entityId) {
      clauses.push('entity_id = ?');
      params.push(entityId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(Math.min(250, Math.max(1, limit)));
    return this.db
      .prepare(`SELECT * FROM evidence ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params)
      .map(inflateEvidence);
  }

  // ==================== WHATSAPP AUTH (BAILEYS + DPAPI) ====================

  setWhatsappAuth(key, value) {
    const encrypted = encryptSecret(typeof value === 'string' ? value : JSON.stringify(value), { dataDir: this.dataDir });
    this.db
      .prepare(
        'INSERT INTO whatsapp_auth (key, encrypted_value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET encrypted_value = excluded.encrypted_value, updated_at = excluded.updated_at',
      )
      .run(String(key), encrypted, now());
  }

  getWhatsappAuth(key) {
    const row = this.db.prepare('SELECT encrypted_value FROM whatsapp_auth WHERE key = ?').get(String(key));
    if (!row) return null;
    const raw = decryptSecret(row.encrypted_value, { dataDir: this.dataDir });
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  deleteWhatsappAuth(key) {
    const res = this.db.prepare('DELETE FROM whatsapp_auth WHERE key = ?').run(String(key));
    return res.changes > 0;
  }

  clearWhatsappAuth() {
    this.db.prepare('DELETE FROM whatsapp_auth').run();
  }

  // ==================== BACKUPS ====================

  recordBackup({ filePath, sha256, sizeBytes, includesSessions = false }) {
    const id = uid();
    const date = now();
    this.db
      .prepare('INSERT INTO backups (id, file_path, sha256, size_bytes, includes_sessions, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, filePath, sha256, sizeBytes, includesSessions ? 1 : 0, date);
    this.audit('backup.created', { backupId: id, sha256, sizeBytes, includesSessions });
    return inflateBackup(this.db.prepare('SELECT * FROM backups WHERE id = ?').get(id));
  }

  listBackups() {
    return this.db.prepare('SELECT * FROM backups ORDER BY created_at DESC').all().map(inflateBackup);
  }

  // ==================== OPERATIONS (GATE C.1) ====================

  upsertOperation(input) {
    const op = createOperation(input);
    const existing = this.db.prepare('SELECT * FROM operations WHERE business_key = ?').get(op.businessKey);
    if (existing) {
      this.db
        .prepare(
          `UPDATE operations
           SET status = ?, attempt = ?, deadline_at = COALESCE(?, deadline_at),
               evidence_refs_json = ?, capability_json = ?, version = version + 1, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          op.status,
          op.attempt,
          op.deadlineAt,
          JSON.stringify(op.evidenceRefs),
          JSON.stringify(op.capability),
          now(),
          existing.id,
        );
      return this.getOperation(existing.id);
    }

    this.db
      .prepare(
        `INSERT INTO operations
        (id, business_key, intent, platform, account_id, product_id, preconditions_json, risk, capability_json, status, attempt, deadline_at, evidence_refs_json, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        op.id,
        op.businessKey,
        op.intent,
        op.platform,
        op.accountId,
        op.productId,
        JSON.stringify(op.preconditions),
        op.risk,
        JSON.stringify(op.capability),
        op.status,
        op.attempt,
        op.deadlineAt,
        JSON.stringify(op.evidenceRefs),
        op.version,
        op.createdAt,
        op.updatedAt,
      );
    return this.getOperation(op.id);
  }

  getOperation(id) {
    return inflateOperation(this.db.prepare('SELECT * FROM operations WHERE id = ?').get(id));
  }

  getOperationByBusinessKey(businessKey) {
    return inflateOperation(this.db.prepare('SELECT * FROM operations WHERE business_key = ?').get(businessKey));
  }

  listOperations({ platform = null, status = null } = {}) {
    const clauses = [];
    const params = [];
    if (platform) {
      clauses.push('platform = ?');
      params.push(platform);
    }
    if (status) {
      clauses.push('status = ?');
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    return this.db.prepare(`SELECT * FROM operations ${where} ORDER BY created_at DESC`).all(...params).map(inflateOperation);
  }

  updateOperationStatus(id, status, { lastError = null, evidenceRef = null, incrementAttempt = false } = {}) {
    if (!OPERATION_STATUSES.includes(status)) {
      throw new Error(`Status de Operation inválido: ${status}`);
    }
    const existing = this.getOperation(id);
    if (!existing) throw new Error('Operação não encontrada.');
    const refs = evidenceRef ? [...existing.evidenceRefs, evidenceRef] : existing.evidenceRefs;
    const nextAttempt = incrementAttempt ? existing.attempt + 1 : existing.attempt;
    this.db
      .prepare(
        `UPDATE operations
         SET status = ?, attempt = ?, last_error = ?, evidence_refs_json = ?, version = version + 1, updated_at = ?
         WHERE id = ?`,
      )
      .run(status, nextAttempt, lastError, JSON.stringify(refs), now(), id);
    return this.getOperation(id);
  }

  // ==================== CAPABILITIES (GATE C.1) ====================

  upsertCapability(input) {
    const cap = createCapability(input);
    this.db
      .prepare(
        `INSERT INTO capabilities
        (platform, action, available, technically_verified, permitted, last_checked_at, interface_fingerprint, procedure_version, blocked_reason, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(platform, action) DO UPDATE SET
          available=excluded.available,
          technically_verified=excluded.technically_verified,
          permitted=excluded.permitted,
          last_checked_at=excluded.last_checked_at,
          interface_fingerprint=excluded.interface_fingerprint,
          procedure_version=excluded.procedure_version,
          blocked_reason=excluded.blocked_reason,
          updated_at=excluded.updated_at`,
      )
      .run(
        cap.platform,
        cap.action,
        cap.available ? 1 : 0,
        cap.technicallyVerified ? 1 : 0,
        cap.permitted ? 1 : 0,
        cap.lastCheckedAt,
        cap.interfaceFingerprint,
        cap.procedureVersion,
        cap.blockedReason,
        now(),
      );
    return this.getCapability(cap.platform, cap.action);
  }

  getCapability(platform, action) {
    return inflateCapability(
      this.db.prepare('SELECT * FROM capabilities WHERE platform = ? AND action = ?').get(platform, action),
    );
  }

  listCapabilities({ platform = null } = {}) {
    if (platform) {
      return this.db
        .prepare('SELECT * FROM capabilities WHERE platform = ? ORDER BY action ASC')
        .all(platform)
        .map(inflateCapability);
    }
    return this.db.prepare('SELECT * FROM capabilities ORDER BY platform ASC, action ASC').all().map(inflateCapability);
  }

  // ==================== OUTBOX (GATE C.4) ====================

  enqueueOutbox({ topic, target, payload = {}, idempotencyKey = null }) {
    const id = uid();
    const key = idempotencyKey || `${topic}:${target}:${uid()}`;
    const date = now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO outbox
        (id, topic, target, payload_json, status, attempts, idempotency_key, created_at)
        VALUES (?, ?, ?, ?, 'pending', 0, ?, ?)`,
      )
      .run(id, topic, target, JSON.stringify(redactSecrets(payload)), key, date);
    return inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE idempotency_key = ?').get(key));
  }

  getOutboxByIdempotencyKey(key) {
    return inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE idempotency_key = ?').get(String(key)));
  }

  cancelOutbox(id,reason,{claimed=false}={}) {
    const expected=claimed?'sending':'pending';
    const result=this.db.prepare('UPDATE outbox SET status = ?, last_error = ? WHERE id = ? AND status = ?')
      .run('cancelled',String(reason||'Cancelado.'),id,expected);
    if(result.changes)this.audit('outbox.cancelled',{outboxId:id,reason:String(reason||'Cancelado.'),claimed});
    return inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE id = ?').get(id));
  }

  claimPendingOutbox(limit = 10, topic = null) {
    return this.transaction(() => {
      const rows = this.db
        .prepare("SELECT id FROM outbox WHERE status = 'pending' AND (? IS NULL OR topic = ?) ORDER BY created_at ASC LIMIT ?")
        .all(topic,topic,limit);
      const claimed = [];
      for (const r of rows) {
        const res = this.db
          .prepare("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'pending'")
          .run(r.id);
        if (res.changes > 0) {
          claimed.push(inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE id = ?').get(r.id)));
        }
      }
      return claimed;
    });
  }

  markOutboxSent(id) {
    this.db.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, last_error = NULL WHERE id = ?").run(now(), id);
    return inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE id = ?').get(id));
  }

  markOutboxFailed(id, error, { retryable = true } = {}) {
    const nextStatus = retryable ? 'pending' : 'failed';
    this.db.prepare('UPDATE outbox SET status = ?, last_error = ? WHERE id = ?').run(nextStatus, String(error), id);
    return inflateOutbox(this.db.prepare('SELECT * FROM outbox WHERE id = ?').get(id));
  }

  listOutbox({ status = null } = {}) {
    if (status) {
      return this.db.prepare('SELECT * FROM outbox WHERE status = ? ORDER BY created_at DESC').all(status).map(inflateOutbox);
    }
    return this.db.prepare('SELECT * FROM outbox ORDER BY created_at DESC').all().map(inflateOutbox);
  }

  /**
   * Emite um evento de domínio tipado no padrão Transactional Outbox
   * (docs/CONTRATOS_E_ARQUITETURA.md §2), gravando auditoria e outbox na mesma transação.
   */
  emitDomainEvent(eventInput, { outboxTarget = null, idempotencyKey = null } = {}) {
    const event = createDomainEvent(eventInput);
    return this.transaction(() => {
      this.audit(`event.${event.type}`, {
        eventId: event.eventId,
        schemaVersion: event.schemaVersion,
        causationId: event.causationId,
        correlationId: event.correlationId,
        resourceId: event.resourceId,
        resourceVersion: event.resourceVersion,
        payload: event.payload,
      });
      let outboxEntry = null;
      if (outboxTarget) {
        outboxEntry = this.enqueueOutbox({
          topic: `domain.${event.type}`,
          target: String(outboxTarget),
          payload: event,
          idempotencyKey: idempotencyKey || `event:${event.type}:${event.resourceId}:${event.resourceVersion}:${event.eventId}`,
        });
      }
      return { event, outbox: outboxEntry };
    });
  }
}
