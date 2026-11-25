import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {createBackup,restoreBackup} from '../src/backup.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';

test('restore preserves private negotiation metadata and never replays an uncertain seller notification',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-restore-facts-'));
 const source=new Store(path.join(dir,'source')),dest=new Store(path.join(dir,'dest'));
 try{
  const p=source.addProduct({title:'Celular QA',description:'Fixture',price:1900,minPrice:1750,brand:'QA',batteryHealth:87,storage:'128 GB'});
  const route={channel:'telegram',recipient:'1234'};
  const notification=new NotificationRuntime({store:source});
  notification.enqueue('Fixture pendente','fixture-pending',route);
  const item=notification.enqueue('Fixture incerto','fixture-uncertain',route);
  source.claimPendingOutbox(2);
  source.markOutboxFailed(source.getOutboxByIdempotencyKey('fixture-pending').id,'offline',{retryable:true});
  const sent=notification.enqueue('Fixture entregue','fixture-sent',route);
  source.markOutboxSent(sent.id);
  const backup=createBackup({store:source,dataDir:source.dataDir});
  restoreBackup(backup.filePath,{store:dest});
  const restored=dest.getProduct(p.id);
  assert.equal(restored.minPriceCents,175000);assert.equal(restored.batteryHealth,87);assert.equal(restored.storage,'128 GB');
  assert.equal(dest.getOutboxByIdempotencyKey('fixture-uncertain').id,item.id);
  assert.equal(dest.getOutboxByIdempotencyKey('fixture-uncertain').status,'failed');
  assert.equal(dest.getOutboxByIdempotencyKey('fixture-sent').status,'sent');
  assert.equal(dest.getOutboxByIdempotencyKey('fixture-pending').status,'failed');
  let sends=0;
  const runtime=new NotificationRuntime({store:dest,telegram:{getStatus:()=>({allowedChatIds:['1234'],enabled:true,running:true}),sendMessage:async()=>{sends++;return {message_id:1};}}});
  assert.equal(await runtime.flush(),0);assert.equal(sends,0);
  assert.equal(runtime.enqueue('same notification','fixture-pending',route).status,'failed');
 }finally{source.close();dest.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('stale backup preserves delivered dedup history and quarantines queued external jobs',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-restore-stale-'));
 const store=new Store(dir);
 try{
  const p=store.addProduct({title:'Celular QA',price:500});
  const job=store.addJob({platform:'olx',productId:p.id,kind:'publish-listing'});
  const prep=store.addPrepareJob(p.id,'facebook',{publishRequested:true});
  const item=store.enqueueOutbox({topic:'seller-notification',target:'authorized-seller',idempotencyKey:'one',payload:{text:'fixture'}});
  const backup=createBackup({store,dataDir:dir});
  store.markOutboxSent(item.id);
  const unrelated=store.enqueueOutbox({topic:'seller-notification',target:'authorized-seller',idempotencyKey:'two',payload:{text:'after backup'}});
  restoreBackup(backup.filePath,{store});
  assert.equal(store.getOutboxByIdempotencyKey('one').status,'sent');
  assert.equal(store.getOutboxByIdempotencyKey('two').status,'failed');
  assert.equal(store.getJob(job.id).status,'awaiting_verification');
  assert.equal(store.getJob(prep.id).status,'needs_attention');
  assert.equal(store.claimNextJob(),null);
  assert.equal(store.claimPendingOutbox().length,0);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('restore refuses to overwrite an active job',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-restore-active-'));
 const store=new Store(dir);
 try{
  const backup=createBackup({store,dataDir:dir});
  const j=store.addJob({platform:'olx',kind:'sync-inbox'});
  store.claimNextJob();
  assert.throws(()=>restoreBackup(backup.filePath,{store}),/execu|ativ/i);
  assert.equal(store.getJob(j.id).status,'running');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
