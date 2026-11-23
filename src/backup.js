import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAppPaths } from './config.js';
import { redactSecrets } from './security.js';
import { now, uid } from './utils.js';

const BACKUP_FORMAT = 'desapega-backup-v1';

/**
 * Calcula o hash SHA-256 hexadecimal de uma string ou Buffer.
 */
export function computeSha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Lê arquivos da pasta uploads/ (se existir) para inclusão no backup.
 */
function readUploadsForBackup(uploadsDir) {
  if (!uploadsDir || !fs.existsSync(uploadsDir)) return [];
  const entries = [];
  for (const name of fs.readdirSync(uploadsDir)) {
    const full = path.join(uploadsDir, name);
    const stat = fs.statSync(full);
    if (stat.isFile()) {
      const content = fs.readFileSync(full);
      entries.push({
        name,
        sizeBytes: stat.size,
        sha256: computeSha256(content),
        base64: content.toString('base64'),
      });
    }
  }
  return entries;
}

/**
 * Cria um backup íntegro (bundle JSON com manifesto e checksum SHA-256) do banco,
 * skills e uploads. Nunca exporta cookies/sessões brutas ou segredos em texto claro.
 */
export function createBackup({ store, dataDir, outputDir = null, fileName = null } = {}) {
  if (!store) throw new Error('Store é obrigatório para criar backup.');
  const paths = dataDir ? getAppPaths(dataDir) : null;
  const targetDir = path.resolve(outputDir || paths?.backupsDir || './data/backups');
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });

  // Exporta apenas tabelas não-sensíveis (exclui accounts.encrypted_session e whatsapp_auth).
  const settings = store.listSettings();
  const safeSettings = {};
  for (const [k, v] of Object.entries(settings)) {
    if (/secret|token|key|password|cookie|session|auth/i.test(k)) continue;
    safeSettings[k] = redactSecrets(v);
  }

  const dataPayload = {
    products: store.db.prepare('SELECT * FROM products').all(),
    listings: store.db.prepare('SELECT * FROM listings').all(),
    jobs: store.db.prepare('SELECT * FROM jobs').all(),
    skills: store.db.prepare('SELECT * FROM skills').all(),
    teach_runs: store.db.prepare('SELECT * FROM teach_runs').all(),
    conversations: store.db.prepare('SELECT * FROM conversations').all(),
    messages: store.db.prepare('SELECT * FROM messages').all(),
    approvals: store.db.prepare('SELECT * FROM approvals').all(),
    evidence: store.db.prepare('SELECT * FROM evidence').all(),
    settings: safeSettings,
    uploads: readUploadsForBackup(paths?.uploadsDir),
  };

  const payloadJson = JSON.stringify(dataPayload);
  const payloadSha256 = computeSha256(payloadJson);

  const bundle = {
    format: BACKUP_FORMAT,
    createdAt: now(),
    backupId: uid(),
    includesSessions: false,
    schemaVersion: store.getSchemaVersion(),
    payloadSha256,
    counts: {
      products: dataPayload.products.length,
      listings: dataPayload.listings.length,
      skills: dataPayload.skills.length,
      conversations: dataPayload.conversations.length,
      messages: dataPayload.messages.length,
      uploads: dataPayload.uploads.length,
    },
    payload: dataPayload,
  };

  const serialized = JSON.stringify(bundle, null, 2);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(targetDir, fileName || `desapega-backup-${stamp}.json`);
  fs.writeFileSync(outPath, serialized, { mode: 0o600 });

  const fileSha256 = computeSha256(fs.readFileSync(outPath));
  const sizeBytes = fs.statSync(outPath).size;

  const record = store.recordBackup({
    filePath: outPath,
    sha256: fileSha256,
    sizeBytes,
    includesSessions: false,
  });

  return {
    ...record,
    payloadSha256,
    counts: bundle.counts,
  };
}

/**
 * Verifica a integridade SHA-256 de um arquivo de backup antes da restauração.
 */
export function verifyBackupFile(filePath, expectedFileSha256 = null) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo de backup não encontrado: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath);
  const actualFileSha256 = computeSha256(raw);
  if (expectedFileSha256 && actualFileSha256 !== expectedFileSha256) {
    throw new Error('Falha de integridade: SHA-256 do arquivo de backup não confere.');
  }

  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new Error('Arquivo de backup inválido ou corrompido (JSON malformado).');
  }

  if (parsed?.format !== BACKUP_FORMAT || !parsed?.payload || !parsed?.payloadSha256) {
    throw new Error('Formato de backup não reconhecido.');
  }

  const computedPayloadSha256 = computeSha256(JSON.stringify(parsed.payload));
  if (computedPayloadSha256 !== parsed.payloadSha256) {
    throw new Error('Falha de integridade: checksum SHA-256 interno do backup foi adulterado.');
  }

  return { bundle: parsed, fileSha256: actualFileSha256 };
}

/**
 * Restaura um backup verificado por SHA-256 para o banco SQLite e uploads.
 * Faz validação completa antes de sobrescrever qualquer dado existente.
 */
export function restoreBackup(filePath, { store, dataDir = null, expectedSha256 = null } = {}) {
  if (!store) throw new Error('Store é obrigatório para restaurar backup.');
  const { bundle, fileSha256 } = verifyBackupFile(filePath, expectedSha256);
  const p = bundle.payload;

  store.transaction(() => {
    // Limpa na ordem reversa de foreign keys.
    store.db.exec(`
      DELETE FROM evidence;
      DELETE FROM approvals;
      DELETE FROM messages;
      DELETE FROM conversations;
      DELETE FROM jobs;
      DELETE FROM listings;
      DELETE FROM products;
      DELETE FROM teach_runs;
      DELETE FROM skills;
    `);

    const insertProduct = store.db.prepare(
      'INSERT INTO products (id, title, description, price_cents, photos, condition, location, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.products || []) {
      insertProduct.run(r.id, r.title, r.description, r.price_cents, r.photos, r.condition, r.location, r.created_at, r.updated_at);
    }

    const insertListing = store.db.prepare(
      'INSERT INTO listings (id, product_id, platform, status, data, external_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.listings || []) {
      insertListing.run(r.id, r.product_id, r.platform, r.status, r.data, r.external_url, r.created_at, r.updated_at);
    }

    const insertJob = store.db.prepare(
      'INSERT INTO jobs (id, product_id, platform, kind, status, idempotency_key, payload, attempts, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.jobs || []) {
      insertJob.run(r.id, r.product_id, r.platform, r.kind, r.status, r.idempotency_key, r.payload, r.attempts, r.error, r.created_at, r.updated_at);
    }

    const insertSkill = store.db.prepare(
      'INSERT INTO skills (id, platform, operation, version, status, steps, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.skills || []) {
      insertSkill.run(r.id, r.platform, r.operation, r.version, r.status, r.steps, r.notes, r.created_at, r.updated_at);
    }

    const insertTeach = store.db.prepare(
      'INSERT INTO teach_runs (id, platform, operation, status, steps, skill_id, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.teach_runs || []) {
      insertTeach.run(r.id, r.platform, r.operation, r.status, r.steps, r.skill_id, r.started_at, r.finished_at);
    }

    const insertConv = store.db.prepare(
      'INSERT INTO conversations (id, platform, external_id, product_id, listing_id, buyer_name, buyer_handle, status, last_message_at, unread_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.conversations || []) {
      insertConv.run(r.id, r.platform, r.external_id, r.product_id, r.listing_id, r.buyer_name, r.buyer_handle, r.status, r.last_message_at, r.unread_count, r.created_at, r.updated_at);
    }

    const insertMsg = store.db.prepare(
      'INSERT INTO messages (id, conversation_id, external_id, direction, sender, body, media_json, is_offer, offer_amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.messages || []) {
      insertMsg.run(r.id, r.conversation_id, r.external_id, r.direction, r.sender, r.body, r.media_json, r.is_offer, r.offer_amount, r.status, r.created_at);
    }

    const insertApp = store.db.prepare(
      'INSERT INTO approvals (id, type, product_id, conversation_id, listing_id, summary, payload_json, status, requested_via, decision_note, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.approvals || []) {
      insertApp.run(r.id, r.type, r.product_id, r.conversation_id, r.listing_id, r.summary, r.payload_json, r.status, r.requested_via, r.decision_note, r.created_at, r.resolved_at);
    }

    const insertEv = store.db.prepare(
      'INSERT INTO evidence (id, entity_type, entity_id, action, status, details_json, screenshot_path, trace_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.evidence || []) {
      insertEv.run(r.id, r.entity_type, r.entity_id, r.action, r.status, r.details_json, r.screenshot_path, r.trace_path, r.created_at);
    }

    if (p.settings && typeof p.settings === 'object') {
      for (const [k, v] of Object.entries(p.settings)) {
        store.setSetting(k, v);
      }
    }
  });

  // Restaura arquivos de upload verificando SHA-256 de cada arquivo e bloqueando path traversal.
  const paths = dataDir ? getAppPaths(dataDir) : store.dataDir ? getAppPaths(store.dataDir) : null;
  let restoredUploads = 0;
  if (paths?.uploadsDir && Array.isArray(p.uploads)) {
    fs.mkdirSync(paths.uploadsDir, { recursive: true, mode: 0o700 });
    for (const file of p.uploads) {
      const safeName = path.basename(String(file.name || ''));
      if (!safeName || safeName !== file.name) continue;
      const buf = Buffer.from(file.base64, 'base64');
      if (file.sha256 && computeSha256(buf) !== file.sha256) {
        throw new Error(`Upload corrompido no backup: ${safeName}`);
      }
      fs.writeFileSync(path.join(paths.uploadsDir, safeName), buf, { mode: 0o600 });
      restoredUploads += 1;
    }
  }

  store.audit('backup.restored', { filePath, fileSha256, restoredUploads });
  return {
    restored: true,
    fileSha256,
    counts: bundle.counts,
    restoredUploads,
  };
}
