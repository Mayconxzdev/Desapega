import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getAppPaths } from './config.js';
import { redactSecrets } from './security.js';
import { now, uid } from './utils.js';
import {portableSettings,assertNoExternalRollback,restorePortableSettings} from './backup-settings.js';

const BACKUP_FORMAT = 'desapega-backup-v1';
const MEDIA_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const MAX_MEDIA = 5 * 1024 * 1024;


function checkMedia(name, bytes) {
  if (!MEDIA_NAME.test(name)) throw Error('Nome de upload inválido.');
  if (!bytes.length || bytes.length > MAX_MEDIA) throw Error('Tamanho de upload inválido.');
  const ext = path.extname(name);
  const valid = ext === '.jpg' ? bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))
    : ext === '.png' ? bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
    : bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
  if (!valid) throw Error('Formato de imagem inválido no backup.');
}

function statIfExists(file) {
  try { return fs.lstatSync(file); } catch (error) { if(error.code==='ENOENT') return null; throw error; }
}
function assertMediaDirectory(dir) {
  const stat = statIfExists(dir);
  if(stat && (!stat.isDirectory() || stat.isSymbolicLink())) throw Error('Diretório de uploads inseguro.');
}
function readMedia(file) {
  const stat=fs.lstatSync(file);
  if(!stat.isFile() || stat.isSymbolicLink() || stat.size>MAX_MEDIA) throw Error('Arquivo de upload inseguro.');
  const bytes=fs.readFileSync(file);
  checkMedia(path.basename(file),bytes);
  return bytes;
}
function validateMediaEntries(entries) {
  if(!Array.isArray(entries)) throw Error('Lista de uploads inválida.');
  const seen=new Set();
  return entries.map(entry=>{
    if(!entry || typeof entry.name!=='string' || !MEDIA_NAME.test(entry.name)) throw Error('Nome de upload inválido.');
    if(seen.has(entry.name)) throw Error('Upload duplicado no backup.');
    seen.add(entry.name);
    if(typeof entry.base64!=='string' || entry.base64.length>Math.ceil(MAX_MEDIA/3)*4) throw Error('Upload corrompido.');
    const bytes=Buffer.from(entry.base64,'base64');
    if(bytes.toString('base64')!==entry.base64 || entry.sizeBytes!==bytes.length || computeSha256(bytes)!==entry.sha256) throw Error('Upload corrompido: integridade inválida.');
    checkMedia(entry.name,bytes);
    return {name:entry.name,bytes,sha256:entry.sha256};
  });
}

// Publish fully written immutable media before SQLite commits, never clobber a
// different existing file. A crash may leave an unreferenced file, not a partial image.
function installMedia(dir, entries, created) {
  if(!entries.length) return;
  if(!dir) throw Error('Destino de uploads não configurado.');
  assertMediaDirectory(dir);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  assertMediaDirectory(dir);
  for(const entry of entries){
    const target=path.join(dir,entry.name);
    if(statIfExists(target)){
      let digest;
      try{digest=computeSha256(readMedia(target));}catch{throw Error('Conflito com upload existente inválido.');}
      if(digest!==entry.sha256) throw Error('Conflito com upload existente.');
      continue;
    }
    const temp=path.join(dir,'.restore-'+uid());
    let fd, ownsTemp=false;
    try{
      fd=fs.openSync(temp,'wx',0o600);ownsTemp=true;
      fs.writeFileSync(fd,entry.bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
      fs.linkSync(temp,target);
      created.push({target,sha256:entry.sha256});
    }finally{
      if(fd!==undefined) fs.closeSync(fd);
      if(ownsTemp) fs.rmSync(temp,{force:true});
    }
  }
}
function rollbackMedia(created){
  for(const {target,sha256} of created.reverse()){
    try{ if(statIfExists(target) && computeSha256(readMedia(target))===sha256) fs.unlinkSync(target); }catch{}
  }
}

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
  assertMediaDirectory(uploadsDir);
  const entries = [];
  for (const name of fs.readdirSync(uploadsDir)) {
    // Only application-owned media IDs are exportable; interrupted staging
    // files and unrelated entries are not media records.
    if(!MEDIA_NAME.test(name)) continue;
    const content = readMedia(path.join(uploadsDir,name));
    entries.push({name,sizeBytes:content.length,sha256:computeSha256(content),base64:content.toString('base64')});
  }
  return entries;
}

/**
 * Cria um backup íntegro (bundle JSON com manifesto e checksum SHA-256) do banco,
 * skills e uploads. Nunca exporta cookies/sessões brutas ou segredos em texto claro.
 */
export function createBackup({ store, dataDir, outputDir = null, fileName = null } = {}) {
  if (!store) throw new Error('Store é obrigatório para criar backup.');
  const paths = (dataDir || store.dataDir) ? getAppPaths(dataDir || store.dataDir) : null;
  const targetDir = path.resolve(outputDir || paths?.backupsDir || './data/backups');
  fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });

  // Exporta apenas tabelas não-sensíveis (exclui accounts.encrypted_session e whatsapp_auth).
  const dataPayload = store.transaction(() => {
    const products=store.db.prepare('SELECT * FROM products').all();
    const listings=store.db.prepare('SELECT * FROM listings').all();
    const jobs=store.db.prepare('SELECT * FROM jobs').all().map(({lease_token,lease_expires_at,...job})=>job);
    const safeSettings=portableSettings(store.listSettings(),{products,listings,jobs});
    return {
    products,listings,jobs,
    job_dependencies: store.db.prepare('SELECT * FROM job_dependencies').all(),
    outbox: store.db.prepare("SELECT * FROM outbox WHERE idempotency_key NOT LIKE 'sale-signal:%'").all(),
    skills: store.db.prepare('SELECT * FROM skills').all(),
    teach_runs: store.db.prepare('SELECT * FROM teach_runs').all(),
    conversations: store.db.prepare('SELECT * FROM conversations').all(),
    messages: store.db.prepare('SELECT * FROM messages').all(),
    approvals: store.db.prepare('SELECT * FROM approvals').all(),
    evidence: store.db.prepare('SELECT * FROM evidence').all(),
    settings: safeSettings,
    uploads: readUploadsForBackup(paths?.uploadsDir),
    };
  });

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
  const entries=validateMediaEntries(p.uploads??[]);
  const incoming=portableSettings(p.settings,p);
  const paths=(dataDir||store.dataDir)?getAppPaths(dataDir||store.dataDir):null;
  const created=[];
  try{
  store.transaction(() => {
    if(store.db.prepare("SELECT 1 FROM jobs WHERE status='running' OR (status='awaiting_verification' AND lease_token IS NOT NULL) LIMIT 1").get()||store.db.prepare("SELECT 1 FROM outbox WHERE status='sending' LIMIT 1").get())throw Error('Restauração bloqueada: há operações ativas em execução.');
    assertNoExternalRollback(store,p,incoming);
    // Retain dedup history from the destination, including deliveries after the snapshot.
    // Old pending notifications may describe data that is about to be replaced.
    store.db.prepare("UPDATE outbox SET status='failed',last_error=? WHERE status='pending'").run('Restauração: entrega antiga não será repetida sem revisão.');
    // Limpa na ordem reversa de foreign keys.
    store.db.exec(`
      DELETE FROM evidence;
      DELETE FROM approvals;
      DELETE FROM messages;
      DELETE FROM conversations;
      DELETE FROM job_dependencies;
      DELETE FROM jobs;
      DELETE FROM listings;
      DELETE FROM products;
      DELETE FROM teach_runs;
      DELETE FROM skills;
    `);

    const insertProduct = store.db.prepare(
      'INSERT INTO products (id, title, description, price_cents, photos, condition, location, metadata_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.products || []) {
      const metadata=JSON.parse(r.metadata_json??'{}');
      if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw Error('Metadados de produto inválidos no backup.');
      const safeMetadata=Object.fromEntries(Object.entries(metadata).filter(([key])=>['brand','model','storage','batteryHealth','minPriceCents','city','neighborhood','category'].includes(key)));
      insertProduct.run(r.id, r.title, r.description, r.price_cents, r.photos, r.condition, r.location,JSON.stringify(safeMetadata), r.created_at, r.updated_at);
    }

    const insertListing = store.db.prepare(
      'INSERT INTO listings (id, product_id, platform, status, data, external_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.listings || []) {
      insertListing.run(r.id, r.product_id, r.platform, r.status, r.data, r.external_url, r.created_at, r.updated_at);
    }

    const insertJob = store.db.prepare(
      'INSERT INTO jobs (id, product_id, platform, kind, status, idempotency_key, payload, attempts, error, created_at, updated_at,next_attempt_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.jobs || []) {
      let status=r.status,error=r.error;
      const active=['queued','running','awaiting_verification'].includes(status);
      if(active&&['publish-listing','reply-buyer','update-listing','edit-listing'].includes(r.kind)){
        status='awaiting_verification';error='Backup restaurado: reconciliar efeito externo antes de repetir.';
      }else if(['queued','running','prepared'].includes(status)&&r.kind==='prepare-listing'&&JSON.parse(r.payload??'{}').publishRequested===true){
        status='needs_attention';error='Backup restaurado: revisar intenção antiga de publicação.';
      }else if(status==='running'){status='queued';error='Tarefa local recuperada de backup.';}
      insertJob.run(r.id, r.product_id, r.platform, r.kind,status, r.idempotency_key, r.payload, r.attempts,error, r.created_at, r.updated_at,status==='queued'&&Number.isSafeInteger(r.next_attempt_at)&&r.next_attempt_at>0?r.next_attempt_at:0);
    }
    const edges=p.job_dependencies??[];
    if(!Array.isArray(edges))throw Error('Grafo de dependências inválido.');
    const parents=new Map(),jobs=new Map((p.jobs??[]).map(j=>[j.id,j]));
    for(const edge of edges){
      const child=jobs.get(edge.job_id),parent=jobs.get(edge.depends_on_job_id);
      if(!child||!parent||child.product_id!==parent.product_id||!['prepared','completed','published'].includes(edge.required_status))throw Error('Dependência inválida no backup.');
      if(!parents.has(child.id))parents.set(child.id,[]);
      const list=parents.get(child.id);if(list.includes(parent.id)||list.length>=16)throw Error('Dependência duplicada ou limite excedido.');list.push(parent.id);
    }
    // Kahn: validate the graph before persisting edges; no recursion on untrusted backup data.
    const pending=new Map([...jobs.keys()].map(id=>[id,parents.get(id)?.length??0])),children=new Map();
    for(const [id,ids] of parents)for(const parent of ids){if(!children.has(parent))children.set(parent,[]);children.get(parent).push(id);}
    const ready=[...pending].filter(([,n])=>n===0).map(([id])=>id);let visited=0;
    for(let i=0;i<ready.length;i++){visited++;for(const child of children.get(ready[i])??[]){const n=pending.get(child)-1;pending.set(child,n);if(n===0)ready.push(child);}}
    if(visited!==jobs.size)throw Error('Grafo de dependências cíclico.');
    const insertEdge=store.db.prepare('INSERT INTO job_dependencies(job_id,depends_on_job_id,required_status) VALUES (?,?,?)');
    for(const edge of edges)insertEdge.run(edge.job_id,edge.depends_on_job_id,edge.required_status);
    const insertOutbox=store.db.prepare('INSERT OR IGNORE INTO outbox (id,topic,target,payload_json,status,attempts,idempotency_key,last_error,created_at,sent_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for(const r of p.outbox??[]){
      if(r.idempotency_key?.startsWith('sale-signal:'))continue;
      // A historical snapshot cannot prove a pending delivery did not happen later.
      const terminal=['sent','failed','cancelled'].includes(r.status);
      insertOutbox.run(r.id,r.topic,r.target,JSON.stringify(redactSecrets(JSON.parse(r.payload_json??'{}'))),terminal?r.status:'failed',r.attempts,r.idempotency_key,terminal?r.last_error:'Backup restaurado: entrega antiga não será repetida sem revisão.',r.created_at,r.sent_at);
    }

    const insertSkill = store.db.prepare(
      'INSERT INTO skills (id, platform, operation, version, status, steps, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.skills || []) {
      insertSkill.run(r.id, r.platform, r.operation, r.version, 'draft', JSON.stringify(redactSecrets(JSON.parse(r.steps??'[]'))), redactSecrets(r.notes??''), r.created_at, r.updated_at);
    }

    const insertTeach = store.db.prepare(
      'INSERT INTO teach_runs (id, platform, operation, status, steps, skill_id, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.teach_runs || []) {
      insertTeach.run(r.id, r.platform, r.operation, r.status==='recording'?'cancelled':r.status, JSON.stringify(redactSecrets(JSON.parse(r.steps??'[]'))), r.skill_id, r.started_at, r.finished_at);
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
      const pending=r.status==='pending';
      insertApp.run(r.id, r.type, r.product_id, r.conversation_id, r.listing_id, r.summary, r.payload_json, pending?'expired':r.status, r.requested_via, pending?'Restauração: confirme novamente a decisão comercial.':r.decision_note, r.created_at, pending?now():r.resolved_at);
    }

    const insertEv = store.db.prepare(
      'INSERT INTO evidence (id, entity_type, entity_id, action, status, details_json, screenshot_path, trace_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const r of p.evidence || []) {
      insertEv.run(r.id, r.entity_type, r.entity_id, r.action, r.status, r.details_json, null, null, r.created_at);
    }

    restorePortableSettings(store,incoming);
    installMedia(paths?.uploadsDir,entries,created);
  });
  }catch(error){rollbackMedia(created);throw error;}

  const restoredUploads=entries.length;
  store.audit('backup.restored', { filePath, fileSha256, restoredUploads });
  return {
    restored: true,
    fileSha256,
    counts: bundle.counts,
    restoredUploads,
    requiresRevalidation:true,
    workerPaused:true,
    publicationHeld:true,
  };
}
