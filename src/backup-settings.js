// Portable domain state is deliberately separate from machine authority.
import {renderConfirmedFact} from './sales/fact-runtime.js';
const ID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const RECEIPT=/^sales\.receipt\.[a-f0-9]{64}$/;
const PRODUCT_PREFIXES=['sales.confirmed-sold.','sales.sale-record.','sales.facts.','sales.publication-hold.'];
const LISTING_PREFIXES=['sales.availability.','sales.edit.'];
const FACTS=['invoice','charger','warranty','battery','storage','condition'];
const validRecord=v=>v&&typeof v==='object'&&!Array.isArray(v);
const validRevision=v=>Number.isSafeInteger(v)&&v>0;
const validId=v=>typeof v==='string'&&ID.test(v);
function scopedKey(key,prefixes){
 for(const prefix of prefixes)if(key.startsWith(prefix)&&validId(key.slice(prefix.length)))return [prefix,key.slice(prefix.length)];
 return null;
}
function validReceipt(value){return validRecord(value)&&typeof value.action==='string'&&/^[a-z_]{1,80}$/.test(value.action)&&Number.isSafeInteger(value.at)&&value.at>=0;}
export function isPortableDomainSetting(key){return RECEIPT.test(key)||Boolean(scopedKey(key,PRODUCT_PREFIXES)||scopedKey(key,LISTING_PREFIXES));}
export function portableSettings(settings,{products=[],listings=[],jobs=[]}={}){
 const out=Object.create(null),pids=new Set(products.map(p=>p.id)),lids=new Map(listings.map(l=>[l.id,l])),jids=new Map(jobs.map(j=>[j.id,j]));
 for(const [key,v] of Object.entries(settings??{})){
  if(RECEIPT.test(key)&&validReceipt(v)){out[key]={action:v.action,at:v.at};continue;}
  const product=scopedKey(key,PRODUCT_PREFIXES);
  if(product&&pids.has(product[1])){
   const [prefix]=product;
   if(prefix==='sales.confirmed-sold.'||prefix==='sales.publication-hold.'){if(v===true)out[key]=true;}
   else if(prefix==='sales.sale-record.'&&validRecord(v)&&[null,'olx','facebook','lab'].includes(v.soldPlatform)&&typeof v.confirmedAt==='string'&&Number.isFinite(Date.parse(v.confirmedAt))){
    const previousListings=Array.isArray(v.previousListings)?v.previousListings.filter(entry=>validRecord(entry)&&lids.get(entry.id)?.product_id===product[1]&&
      ['draft','prepared','published','paused','sold','error'].includes(entry.status)&&[null,'active','paused','sold'].includes(entry.availability))
      .map(({id,status,availability})=>({id,status,availability})):null;
    out[key]={soldPlatform:v.soldPlatform,confirmedAt:v.confirmedAt,...(previousListings?{previousListings}:{}),...(validId(v.saleSignalId)?{saleSignalId:v.saleSignalId}:{})};
   }
   else if(prefix==='sales.facts.'&&validRecord(v)){
    const facts={};for(const name of FACTS){const f=v[name];if(validRecord(f)&&validRevision(f.revision)&&renderConfirmedFact(name,f.value))facts[name]={value:f.value,revision:f.revision};}
    out[key]=facts;
   }
   continue;
  }
  const listing=scopedKey(key,LISTING_PREFIXES);
  if(!listing||!lids.has(listing[1])||!validRecord(v)||!validRevision(v.revision))continue;
  const [prefix,id]=listing,job=v.jobId===null?null:jids.get(v.jobId);
  let payload=null;try{if(job)payload=JSON.parse(job.payload);}catch{}
  if(v.jobId!==null&&(!job||job.product_id!==lids.get(id).product_id||job.platform!==lids.get(id).platform||payload?.listingId!==id||payload?.revision!==v.revision))continue;
  if(prefix==='sales.availability.'&&['active','paused','sold'].includes(v.availability)&&(!job||job.kind==='update-listing'&&payload.availability===v.availability)){
   out[key]={availability:v.availability,revision:v.revision,jobId:v.jobId,reason:'restored'};
  }else if(prefix==='sales.edit.'&&validRecord(v.patch)&&Object.keys(v.patch).length>0&&Object.entries(v.patch).every(([k,x])=>k==='priceCents'?Number.isSafeInteger(x)&&x>0&&x<=100000000:k==='title'?typeof x==='string'&&x.length>=5&&x.length<=90:k==='description'?typeof x==='string'&&x.length>0&&x.length<=6000:false)&&(!job||job.kind==='edit-listing'&&JSON.stringify(payload.patch)===JSON.stringify(v.patch))){
   out[key]={revision:v.revision,patch:{...v.patch},jobId:v.jobId};
  }
 }
 return out;
}

const EXTERNAL_KINDS=['publish-listing','reply-buyer','edit-listing','update-listing'];
function equalFields(a,b,keys){return Boolean(b)&&keys.every(k=>a[k]===b[k]);}
// A restore is not an undo operation on a marketplace. Reject overwriting
// newer local records of effects instead of silently resurrecting old work.
export function assertNoExternalRollback(store,p,incoming){
 const before=store.listSettings();
 for(const [key,value] of Object.entries(before)){
  if(key.startsWith('sales.confirmed-sold.')&&value===true&&incoming[key]!==true)throw Error('Backup antigo: venda confirmada no destino não pode ser revertida.');
  if(key.startsWith('sales.sale-record.')&&value&&(!incoming[key]||incoming[key].soldPlatform!==value.soldPlatform||incoming[key].confirmedAt!==value.confirmedAt))throw Error('Backup antigo: registro de venda divergente.');
 }
 const listings=new Map((p.listings??[]).map(r=>[r.id,r]));
 for(const row of store.db.prepare("SELECT * FROM listings WHERE platform != 'lab' AND external_url IS NOT NULL AND external_url != ''").all()){
  if(!equalFields(row,listings.get(row.id),['id','product_id','platform','status','external_url','data']))throw Error('Backup antigo: anúncio externo no destino diverge. Reconcilie antes de restaurar.');
 }
 const jobs=new Map((p.jobs??[]).map(r=>[r.id,r]));
 const evidence=new Map((p.evidence??[]).map(r=>[r.id,r]));
 const committed=store.db.prepare("SELECT * FROM evidence WHERE entity_type='job' AND action='commit-started'").all();
 const committedIds=new Set(committed.map(r=>r.entity_id));
 for(const row of store.db.prepare("SELECT * FROM jobs WHERE platform != 'lab'").all()){
  if(!EXTERNAL_KINDS.includes(row.kind)||(!committedIds.has(row.id)&&!['awaiting_verification','completed','published'].includes(row.status)))continue;
  if(!equalFields(row,jobs.get(row.id),['id','product_id','platform','kind','status','attempts','idempotency_key','payload']))throw Error('Backup antigo: efeito externo pendente ou registrado no destino diverge.');
 }
 for(const row of committed)if(!equalFields(row,evidence.get(row.id),['id','entity_id','action','details_json','created_at']))throw Error('Backup antigo: diário de commit divergente.');
}
export function restorePortableSettings(store,incoming){
 for(const [key] of Object.entries(store.listSettings())){
  // Seller receipts are monotonic dedup history. Never discard newer receipts.
  if((isPortableDomainSetting(key)&&!RECEIPT.test(key))||key.startsWith('sales.intake.')||key.startsWith('sales.facts.waiting.'))store.deleteSetting(key);
 }
 for(const [key,value] of Object.entries(incoming)){
  if(RECEIPT.test(key)&&validReceipt(store.getSetting(key,null))&&store.getSetting(key).at>=value.at)continue;
  store.setSetting(key,value);
 }
 // Restore is an exceptional recovery: never import authority/health proofs.
 store.deleteSetting('homologation.platforms');
 store.deleteSetting('homologated_operations');
 store.setSetting('setup_completed',false);
 store.setSetting('worker.paused',true);
 store.setSetting('sales.publication-hold',true);
 store.db.prepare("UPDATE accounts SET status='session_unverified', capabilities_json='{}', last_checked_at=NULL, updated_at=? WHERE platform IN ('olx','facebook') AND status='connected'").run(new Date().toISOString());
}
