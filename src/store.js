import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { now, uid, safeJsonParse } from './utils.js';
import { validateProduct } from './policy.js';
import { getPlatform } from './platforms/registry.js';

const schema = `
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS products (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
 price_cents INTEGER NOT NULL, photos TEXT NOT NULL, condition TEXT NOT NULL,
 location TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS listings (
 id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id),
 platform TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL,
 external_url TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 UNIQUE(product_id,platform)
);
CREATE TABLE IF NOT EXISTS jobs (
 id TEXT PRIMARY KEY, product_id TEXT REFERENCES products(id),
 platform TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
 idempotency_key TEXT UNIQUE NOT NULL, payload TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS skills (
 id TEXT PRIMARY KEY, platform TEXT NOT NULL, operation TEXT NOT NULL,
 version INTEGER NOT NULL, status TEXT NOT NULL, steps TEXT NOT NULL,
 notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS teach_runs (
 id TEXT PRIMARY KEY, platform TEXT NOT NULL, operation TEXT NOT NULL,
 status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]',
 skill_id TEXT, started_at TEXT NOT NULL, finished_at TEXT
);
CREATE TABLE IF NOT EXISTS audit (
 id TEXT PRIMARY KEY, action TEXT NOT NULL, details TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

function inflateProduct(row) {
  return row ? { id: row.id, title: row.title, description: row.description,
    priceCents: row.price_cents, price: row.price_cents / 100,
    photos: safeJsonParse(row.photos, []), condition: row.condition,
    location: row.location, createdAt: row.created_at } : null;
}
function inflateJob(row) {
  return row ? { id: row.id, productId: row.product_id, platform: row.platform,
    kind: row.kind, status: row.status, attempts: row.attempts,
    error: row.error, payload: safeJsonParse(row.payload), createdAt: row.created_at,
    updatedAt: row.updated_at } : null;
}
function inflateSkill(row) {
  return row ? { id: row.id, platform: row.platform, operation: row.operation,
    version: row.version, status: row.status, steps: safeJsonParse(row.steps, []),
    notes: row.notes, createdAt: row.created_at } : null;
}

export class Store {
  constructor(dataDir, { memory = false } = {}) {
    if (!memory) fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(memory ? ':memory:' : path.join(dataDir, 'desapega.sqlite'));
    this.db.exec(schema);
  }
  close() { this.db.close(); }
  audit(action, details = {}) {
    this.db.prepare('INSERT INTO audit VALUES (?,?,?,?)').run(uid(), action, JSON.stringify(details), now());
  }
  listAudit(limit = 50) {
    return this.db.prepare('SELECT * FROM audit ORDER BY created_at DESC LIMIT ?').all(Math.min(250, Math.max(1, limit)))
      .map(r => ({ id: r.id, action: r.action, details: safeJsonParse(r.details), createdAt: r.created_at }));
  }
  addProduct(input) {
    const result = validateProduct(input);
    if (!result.ok) throw new Error(result.errors.join(' '));
    const p = result.value, id = uid(), date = now();
    this.db.prepare('INSERT INTO products VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id,p.title,p.description,p.priceCents,JSON.stringify(p.photos),p.condition,p.location,date,date);
    this.audit('product.created',{ productId: id });
    return this.getProduct(id);
  }
  getProduct(id) { return inflateProduct(this.db.prepare('SELECT * FROM products WHERE id = ?').get(id)); }
  listProducts() { return this.db.prepare('SELECT * FROM products ORDER BY created_at DESC').all().map(inflateProduct); }
  addPrepareJob(productId, platform) {
    getPlatform(platform);
    if (platform === 'lab') throw new Error('Use OLX ou Facebook na preparação de anúncios.');
    if (!this.getProduct(productId)) throw new Error('Produto não encontrado.');
    const key = `prepare:${productId}:${platform}`, date=now(), id=uid();
    this.db.prepare(`INSERT OR IGNORE INTO jobs
      (id,product_id,platform,kind,status,idempotency_key,payload,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id,productId,platform,'prepare-listing','queued',key,'{}',date,date);
    const row=this.db.prepare('SELECT * FROM jobs WHERE idempotency_key=?').get(key);
    this.audit('job.prepare.requested',{ jobId: row.id, platform, productId });
    return inflateJob(row);
  }
  listJobs() { return this.db.prepare('SELECT * FROM jobs ORDER BY created_at DESC').all().map(inflateJob); }
  getJob(id) { return inflateJob(this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id)); }
  claimNextJob() {
    const row = this.db.prepare("SELECT id FROM jobs WHERE status='queued' ORDER BY created_at ASC LIMIT 1").get();
    if (!row) return null;
    const date = now();
    const updated = this.db.prepare("UPDATE jobs SET status='running',attempts=attempts+1,updated_at=? WHERE id=? AND status='queued'").run(date,row.id);
    return updated.changes ? this.getJob(row.id) : null;
  }
  setJobStatus(id, status, error = null) {
    const allowed = ['queued','running','prepared','failed','needs_teaching','needs_attention'];
    if (!allowed.includes(status)) throw new Error('Estado de tarefa inválido');
    this.db.prepare('UPDATE jobs SET status=?,error=?,updated_at=? WHERE id=?').run(status,error,now(),id);
    this.audit('job.status',{ jobId:id,status,error });
    return this.getJob(id);
  }
  saveListingDraft(productId, platform, data) {
    const date=now();
    const existing = this.db.prepare('SELECT id FROM listings WHERE product_id=? AND platform=?').get(productId,platform);
    if (existing) {
      this.db.prepare('UPDATE listings SET data=?,updated_at=? WHERE id=?').run(JSON.stringify(data),date,existing.id);
      return this.getListing(existing.id);
    }
    const id=uid();
    this.db.prepare('INSERT INTO listings VALUES (?,?,?,?,?,?,?,?)')
      .run(id,productId,platform,'draft',JSON.stringify(data),null,date,date);
    this.audit('listing.draft.created',{listingId:id,productId,platform});
    return this.getListing(id);
  }
  getListing(id) {
    const r = this.db.prepare('SELECT * FROM listings WHERE id=?').get(id);
    return r && {id:r.id,productId:r.product_id,platform:r.platform,status:r.status,
      data:safeJsonParse(r.data), externalUrl:r.external_url,updatedAt:r.updated_at};
  }
  listListings() {
    return this.db.prepare('SELECT * FROM listings ORDER BY created_at DESC').all().map(r => this.getListing(r.id));
  }
  createTeachRun(platform,operation) {
    getPlatform(platform);
    if (!['publish','messages','edit','close'].includes(operation)) throw new Error('Operação de ensino inválida');
    const id=uid();
    this.db.prepare('INSERT INTO teach_runs (id,platform,operation,status,steps,started_at) VALUES (?,?,?,?,?,?)')
      .run(id,platform,operation,'recording','[]',now());
    this.audit('teaching.started',{runId:id,platform,operation});
    return this.getTeachRun(id);
  }
  getTeachRun(id) {
    const r=this.db.prepare('SELECT * FROM teach_runs WHERE id=?').get(id);
    return r && {id:r.id,platform:r.platform,operation:r.operation,status:r.status,
      steps:safeJsonParse(r.steps,[]),skillId:r.skill_id,startedAt:r.started_at,finishedAt:r.finished_at};
  }
  finishTeachRun(runId, steps) {
    const run = this.getTeachRun(runId);
    if (!run || run.status!=='recording') throw new Error('Gravação inexistente ou finalizada');
    const skillId=uid(), date=now();
    const row=this.db.prepare('SELECT MAX(version) AS version FROM skills WHERE platform=? AND operation=?')
      .get(run.platform,run.operation);
    this.db.prepare('INSERT INTO skills VALUES (?,?,?,?,?,?,?,?,?)')
      .run(skillId,run.platform,run.operation,(row.version ?? 0)+1,'draft',JSON.stringify(steps),
      'Revisar seletores e parâmetros antes de utilizar.',date,date);
    this.db.prepare("UPDATE teach_runs SET status='complete',steps=?,skill_id=?,finished_at=? WHERE id=?")
      .run(JSON.stringify(steps),skillId,date,runId);
    this.audit('teaching.completed',{runId,skillId,steps:steps.length});
    return this.getSkill(skillId);
  }
  getSkill(id) { return inflateSkill(this.db.prepare('SELECT * FROM skills WHERE id=?').get(id)); }
  listSkills() { return this.db.prepare('SELECT * FROM skills ORDER BY created_at DESC').all().map(inflateSkill); }
  reviewSkill(id) {
    const skill=this.getSkill(id);
    if (!skill) throw new Error('Habilidade não encontrada');
    if (!skill.steps.length) throw new Error('Habilidade vazia não pode ser aprovada');
    this.db.prepare("UPDATE skills SET status='reviewed',updated_at=? WHERE id=?").run(now(),id);
    this.audit('skill.reviewed',{skillId:id});
    return this.getSkill(id);
  }
}
