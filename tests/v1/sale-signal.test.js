import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { assessSaleSignal, SaleSignalRuntime } from '../../src/sales/sale-signal.js';
import { parsePixReceipt } from '../../src/sales/proof-ocr.js';
import { Store } from '../../src/store.js';
import { NotificationRuntime } from '../../src/sales/notification-runtime.js';
import { createBackup, restoreBackup, verifyBackupFile } from '../../src/backup.js';

const completeBuyer = { closing: true, amountMatches: true, receipt: true, pickup: true };
const settled = { ...completeBuyer, settlementVerified: true };
const cases = [
  ['sem sinais', {}, {}, 0, 'observing'],
  ['intenção isolada', { closing: true }, {}, 35, 'observing'],
  ['valor isolado', { amountMatches: true }, {}, 20, 'observing'],
  ['comprovante isolado', { receipt: true }, {}, 20, 'observing'],
  ['retirada e silêncio', { pickup: true, silence: true }, {}, 20, 'observing'],
  ['intenção e retirada chegam a 50%', { closing: true, pickup: true }, {}, 50, 'RESERVED'],
  ['silêncio sozinho não confirma', { closing: true, amountMatches: true, pickup: true, silence: true }, { level: 'A4' }, 75, 'RESERVED'],
  ['sinais do comprador com imagem sem liquidação confirmada', completeBuyer, { level: 'A4' }, 90, 'RESERVED'],
  ['há liquidação mas a operação está em A3', settled, { level: 'A3' }, 90, 'RESERVED'],
  ['A4 e liquidação com 80% exatos', { closing: true, amountMatches: true, receipt: true, silence: true, settlementVerified: true }, { level: 'A4' }, 80, 'confirm'],
  ['valor alto sem comprovante solicita decisão', { closing: true, amountMatches: true, pickup: true, seller: true }, { level: 'A4', highValue: true }, 100, 'RESERVED'],
  ['comprovante coerente, vendedor e A4', { ...completeBuyer, seller: true }, { level: 'A4', highValue: true }, 120, 'confirm'],
];

for (const [name, signal, policy, score, action] of cases) {
  test(name, () => assert.deepEqual(assessSaleSignal(signal, policy), { score, action }));
}

function fixture(t) {
  const store=new Store(null,{memory:true});t.after(()=>store.close());
  const product=store.addProduct({title:'iPhone 13',price:1900,minPrice:1750});
  const olx=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:190000});
  const facebook=store.saveListingDraft(product.id,'facebook',{title:product.title,priceCents:190000});
  store.updateListingStatus(olx.id,'published','https://www.olx.com.br/d/fixture-123456789');
  store.updateListingStatus(facebook.id,'published','https://www.facebook.com/marketplace/item/123456789');
  const conversation=store.upsertConversation({productId:product.id,listingId:olx.id,platform:'olx',externalId:'fixture-thread'});
  const quote=store.addJob({productId:product.id,platform:'olx',kind:'reply-buyer',idempotencyKey:'quote',payload:{conversationId:conversation.id,negotiationQuoteCents:184000}});
  store.setJobStatus(quote.id,'completed');
  let level='A4',now=Date.now();
  const notifications=new NotificationRuntime({store,whatsapp:null});
  const runtime=new SaleSignalRuntime({store,notifications,level:()=>level,clock:()=>now});
  const observe=text=>runtime.observeBuyer({conversation,text});
  return {store,product,olx,facebook,conversation,runtime,observe,setLevel:v=>level=v,advance:ms=>now+=ms};
}

test('sinais do comprador e OCR solicitam uma pergunta e preservam os dois anúncios', t=>{
  const f=fixture(t);
  const first=f.observe('Fecho por R$ 1.840 e vou buscar às 15h.');
  assert.equal(first.score,70);
  assert.equal(first.state,'RESERVED');
  const next=f.runtime.attachReceipt(first.id,{amountCents:184000});
  assert.equal(next.score,90);assert.equal(next.state,'RESERVED');
  f.advance(6*60*60*1000);f.runtime.tick();f.runtime.tick();
  assert.equal(f.runtime.get(first.id).score,95);
  assert.equal(f.store.listOutbox().filter(n=>n.idempotencyKey==='sale-signal:'+first.id).length,1);
  assert.equal(f.store.getSetting('sales.confirmed-sold.'+f.product.id,false),false);
  assert.ok(f.store.listListings().every(l=>l.status==='published'));
  assert.equal(f.store.listJobs({kind:'update-listing'}).length,0);
  assert.equal(f.runtime.answer('❌ #'+first.id.slice(0,8)).action,'sale_signal_dismissed');
  assert.equal(f.store.getOutboxByIdempotencyKey('sale-signal:'+first.id).status,'cancelled');
});

test('A4 com evidência do vendedor fecha e reabre por intenção idempotente', t=>{
  const f=fixture(t);
  const signal=f.observe('Fecho por R$ 1.840.');
  assert.equal(signal.state,'RESERVED');
  const sold=f.runtime.sellerAttested(signal.id);
  assert.equal(sold.state,'confirmed');
  assert.equal(f.store.getSetting('sales.confirmed-sold.'+f.product.id,false),true);
  assert.deepEqual(f.store.listJobs({kind:'update-listing'}).map(job=>job.payload.availability).sort(),['paused','sold']);
  const reopened=f.runtime.reopen(signal.id,'fixture-reopen');
  assert.equal(reopened.listings.length,2);
  assert.equal(f.runtime.reopen(signal.id,'fixture-reopen').duplicate,true);
  assert.equal(f.runtime.get(signal.id).state,'reopened');
  assert.equal(f.store.getSetting('sales.confirmed-sold.'+f.product.id,false),false);
  const active=f.store.listJobs({kind:'update-listing',status:'queued'});
  assert.equal(active.length,2);assert.ok(active.every(job=>job.payload.availability==='active'));
});

test('reabrir recusa efeito incerto e preserva a operação original', t=>{
  const f=fixture(t);
  const signal=f.observe('Fecho por R$ 1.840.');
  f.runtime.sellerAttested(signal.id);
  const job=f.store.listJobs({kind:'update-listing'})[0];
  f.store.setJobStatus(job.id,'awaiting_verification');
  assert.equal(f.runtime.reopen(signal.id,'retry-only-after-verify').reason,'external_effect_unresolved');
  assert.equal(f.runtime.get(signal.id).state,'confirmed');
  assert.equal(f.store.getJob(job.id).status,'awaiting_verification');
});

test('mudança de valor invalida a pergunta anterior e o código não fecha a nova proposta',t=>{
 const f=fixture(t);
 const first=f.observe('Fecho por R$ 1.840 e vou buscar às 15h.');
 const second=f.observe('Fecho por R$ 1.850 e vou buscar às 15h.');
 assert.notEqual(second.id,first.id);
 assert.equal(f.runtime.get(first.id).state,'dismissed');
 assert.equal(f.runtime.answer('✅ #'+first.id.slice(0,8)).ok,false);
 assert.equal(f.store.getSetting('sales.confirmed-sold.'+f.product.id,false),false);
});

test('reabertura respeita anúncio pausado antes da venda',t=>{
 const f=fixture(t);
 f.store.updateListingStatus(f.facebook.id,'paused','https://www.facebook.com/marketplace/item/123456789');
 const signal=f.observe('Fecho por R$ 1.840.');
 f.runtime.sellerAttested(signal.id);
 const result=f.runtime.reopen(signal.id,'reopen-previous-states');
 assert.equal(result.listings.find(l=>l.id===f.facebook.id).requestedStatus,'paused');
 assert.equal(f.store.listJobs({kind:'update-listing',platform:'facebook'}).some(job=>job.payload.availability==='active'),false);
});

test('OCR extrai só um valor inequívoco e recusa agendamento, estorno e ambiguidade',()=>{
  assert.deepEqual(parsePixReceipt('Comprovante Pix\nPagamento efetuado\nR$ 1.840,00\nCPF 123.456.789-00'),{amountCents:184000});
  assert.equal(parsePixReceipt('Comprovante Pix R$ 1.840,00 agendado'),null);
  assert.equal(parsePixReceipt('Comprovante Pix R$ 1.840,00 estornado'),null);
  assert.equal(parsePixReceipt('Comprovante Pix R$ 1.840,00 R$ 1.700,00'),null);
});

test('migração v8 gera backup v7 e o restaura em outro diretório sem perder produtos',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-sale-migration-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const original=path.join(dir,'original');
  let store=new Store(original);
  const product=store.addProduct({title:'iPhone 13',price:1900});
  store.db.exec('DROP TABLE sale_signal; DELETE FROM schema_migrations WHERE version=8');
  store.close();
  store=new Store(original);
  try{assert.equal(store.getSchemaVersion(),8);assert.equal(store.getProduct(product.id).title,'iPhone 13');}finally{store.close();}
  const backups=path.join(original,'migration-backups');
  const file=path.join(backups,fs.readdirSync(backups).find(name=>name.startsWith('before-v8-')));
  const snapshot=new DatabaseSync(file,{readOnly:true});
  try{
    assert.equal(snapshot.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(snapshot.prepare('SELECT MAX(version) v FROM schema_migrations').get().v,7);
    assert.equal(snapshot.prepare("SELECT name FROM sqlite_master WHERE name='sale_signal'").get(),undefined);
  }finally{snapshot.close();}
  const restored=path.join(dir,'restored');fs.mkdirSync(restored);
  fs.copyFileSync(file,path.join(restored,'desapega.sqlite'));
  store=new Store(restored);
  try{assert.equal(store.getSchemaVersion(),8);assert.equal(store.getProduct(product.id).title,'iPhone 13');}finally{store.close();}
});

test('backup portátil mantém a venda confirmada e descarta perguntas transitórias',t=>{
 const f=fixture(t);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-sale-portable-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const signal=f.observe('Fecho por R$ 1.840.');
 const pending=createBackup({store:f.store,dataDir:dir,outputDir:dir,fileName:'pending.json'});
 assert.equal(verifyBackupFile(pending.filePath).bundle.payload.outbox.some(row=>row.idempotency_key.startsWith('sale-signal:')),false);
 f.runtime.sellerAttested(signal.id);
 const confirmed=createBackup({store:f.store,dataDir:dir,outputDir:dir,fileName:'confirmed.json'});
 const restored=new Store(null,{memory:true});
 try{
  restoreBackup(confirmed.filePath,{store:restored,dataDir:dir});
  const record=restored.getSetting('sales.sale-record.'+f.product.id);
  assert.equal(record.saleSignalId,signal.id);
  assert.equal(record.previousListings.length,2);
  assert.equal(restored.getSetting('sales.confirmed-sold.'+f.product.id),true);
  assert.equal(restored.db.prepare('SELECT COUNT(*) n FROM sale_signal').get().n,0);
  assert.equal(restored.listOutbox().some(item=>item.idempotencyKey.startsWith('sale-signal:')),false);
 }finally{restored.close();}
});
