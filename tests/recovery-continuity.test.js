import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';

async function withStore(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-continuity-'));
 const store=new Store(dir);
 try{return await fn(store);}finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
}
test('circuit breaker não consome tentativas nem impede a outra plataforma',()=>withStore(async store=>{
 const olx=store.addJob({platform:'olx',kind:'sync-inbox'});
 const worker=new WorkerQueue({store,circuitBreakerThreshold:1,handlers:{syncInbox:async job=>{
  if(job.platform==='olx')throw Error('ECONNRESET network');
  return {synced:0,verified:true};
 }}});
 await worker.processNext();
 const attempts=store.getJob(olx.id).attempts;
 const fb=store.addJob({platform:'facebook',kind:'sync-inbox'});
 assert.equal((await worker.processNext()).job.id,fb.id);
 assert.equal(store.getJob(fb.id).status,'completed');
 assert.equal((await worker.processNext()).circuitOpen,true);
 assert.equal(store.getJob(olx.id).attempts,attempts);
}));
test('intenção de publicar é preservada após conexão, sem duplicar nem reviver anúncio pausado',()=>withStore(async store=>{
 const p=store.addProduct({title:'Celular QA',description:'Fixture',price:100,photos:['/api/media/fixture.jpg']});
 const q=store.addProduct({title:'Celular QA pausado',description:'Fixture',price:100,photos:['/api/media/fixture.jpg']});
 const worker=new WorkerQueue({store,config:{livePublishingEnabled:true},operationAuthorizationPolicy: (platform,operation) => ({allowed:platform==='olx'&&['publish','uploadPhotos','readInbox','verifyOperation','listListings','prepareForm'].includes(operation),mode:'synthetic-fixture'}),});
 store.addPrepareJob(p.id,'olx',{publishRequested:true});
 store.addPrepareJob(q.id,'olx',{publishRequested:true});
 await worker.processAll();
 store.updateListingStatus(store.getListingByProductAndPlatform(q.id,'olx').id,'paused');
 assert.equal(worker.promotePendingPublications().length,0);
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish','uploadPhotos']}});
 store.upsertAccount({platform:'olx',status:'connected'});
 const run=store.createTeachRun('olx','publish');
 const skill=store.finishTeachRun(run.id,[{kind:'fill',selector:{css:'#title'},input:'title'}]);
 store.reviewSkill(skill.id);
 assert.equal(worker.promotePendingPublications().length,1);
 assert.equal(worker.promotePendingPublications().length,0);
 const job=store.listJobs({kind:'publish-listing'})[0];
 assert.equal(job.productId,p.id);
 assert.deepEqual(store.getJobDependencies(job.id),[{jobId:store.getJobByIdempotencyKey('prepare:'+p.id+':olx').id,requiredStatus:'prepared',status:'prepared'}]);
 store.setSetting('sales.confirmed-sold.'+p.id,true);
 assert.equal((await worker.processNext()).job.status,'cancelled');
}));
test('modo pessoal entrega notificação somente à própria conta conectada',()=>withStore(async store=>{
 const sent=[];
 const wa={status:'connected',dedicatedMode:false,connectedPhone:'550000000001',authorizedSellerPhone:'550000000002',sendMessage:async(to)=>{sent.push(to);return {messageId:'fixture'};}};
 const rt=new NotificationRuntime({store,whatsapp:wa});rt.enqueue('fixture','recipient-test');
 assert.equal(await rt.flush(),1);assert.deepEqual(sent,['550000000001']);
}));

test('proposta em modo pessoal fica na fila offline e venda confirmada impede nova negociação',()=>withStore(async store=>{
 const {NegotiationEngine}=await import('../src/sales/negotiation.js');
 const p=store.addProduct({title:'Celular QA',description:'Fixture',price:1000});
 const sent=[];
 const wa={status:'disconnected',dedicatedMode:false,connectedPhone:'550000000001',sendMessage:async(to)=>{sent.push(to);return {messageId:'fixture'};}};
 const notifications=new NotificationRuntime({store,whatsapp:wa});
 const engine=new NegotiationEngine({store,whatsapp:wa,notifications});
 const incoming={platform:'olx',conversationExternalId:'fixture123',productId:p.id,text:'Aceita R$ 900?',messageExternalId:'fixture-msg1'};
 const first=await engine.processIncomingBuyerMessage(incoming);
 assert.ok(first.approval);
 assert.equal(store.listOutbox({status:'pending'}).length,1);
 await engine.processIncomingBuyerMessage(incoming);
 assert.equal(store.listOutbox({status:'pending'}).length,1);
 wa.status='connected';
 assert.equal(await notifications.flush(),1);
 assert.deepEqual(sent,['550000000001']);
 engine.markProductSold(p.id);
 const after=await engine.processIncomingBuyerMessage({...incoming,messageExternalId:'fixture-msg2'});
 assert.equal(after.reply,null);
 assert.equal(store.listApprovals({status:'pending'}).length,0);
 assert.equal(store.listApprovals({status:'expired'}).length,1);
}));
