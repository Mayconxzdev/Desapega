import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApplication} from '../src/server.js';
import {appConfig} from '../src/config.js';

test('API local: produto, fila, rascunhos e bloqueio de origem externa',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-http-'));
  const app=createApplication(appConfig({port:0,dataDir:dir}));
  try{
    await app.listen();
    const port=app.server.address().port;
    const base=`http://127.0.0.1:${port}`;
    const unauth=await fetch(base+'/api/health');
    assert.equal(unauth.status,401);
    const init=await fetch(base+'/');
    const cookie=init.headers.get('set-cookie').split(';')[0];
    const fetchAuth=(route,opts={})=>fetch(base+route,{...opts,headers:{...opts.headers,cookie}});
    const health=await(await fetchAuth('/api/health')).json();
    assert.equal(health.ok,true);
    assert.equal(health.version,'0.2.1');
    assert.equal(health.mode,'draft-only');
    const create=await fetchAuth('/api/products',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Moto G84 256GB',price:1250})});
    assert.equal(create.status,201);
    const product=await create.json();
    const prep=await fetchAuth('/api/jobs/prepare',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({productId:product.id})});
    assert.equal(prep.status,201);
    const done=await fetchAuth('/api/jobs/run',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(done.status,200);
    assert.equal((await done.json()).length,2);
    const overview=await (await fetchAuth('/api/overview')).json();
    assert.equal(overview.listings.length,2);
    assert.equal(overview.livePublishingEnabled,false);
    const csrf=await fetchAuth('/api/products',{method:'POST',headers:{'origin':'https://malicious.example','content-type':'application/json'},body:'{}'});
    assert.equal(csrf.status,403);
  }finally {await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('API blocks sale during a reply and offer decisions while their notification is in flight',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-http-sale-outbox-'));
  const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
  try{
    await app.listen();
    const base='http://127.0.0.1:'+app.server.address().port;
    const init=await fetch(base+'/');const cookie=init.headers.get('set-cookie').split(';')[0];
    const fetchAuth=(route,opts={})=>fetch(base+route,{...opts,headers:{...opts.headers,cookie}});
    const product=app.store.addProduct({title:'iPhone 13',price:1900,description:'Fixture'});
    const listing=app.store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:190000});
    const approval=app.store.createApproval({type:'discount',productId:product.id,listingId:listing.id,summary:'Proposta fixture',payload:{platform:'olx',offeredCents:180000}});
    const replyJob=app.store.addJob({productId:product.id,platform:'olx',kind:'reply-buyer',idempotencyKey:'reply-in-flight-http',payload:{conversationId:'fixture'}});
    app.store.setJobStatus(replyJob.id,'running');
    const saleDuringReply=await fetchAuth('/api/listings/'+listing.id+'/sold',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(saleDuringReply.status,409);assert.equal((await saleDuringReply.json()).reason,'buyer_reply_in_progress');
    assert.equal(app.store.getSetting('sales.confirmed-sold.'+product.id,false),false);app.store.setJobStatus(replyJob.id,'completed');
    app.store.enqueueOutbox({topic:'seller-notification',target:'authorized-seller',payload:{text:'Nova proposta fixture'},idempotencyKey:'approval:'+approval.id});
    const [outbox]=app.store.claimPendingOutbox(1,'seller-notification');
    const resolve=()=>fetchAuth('/api/approvals/'+approval.id+'/resolve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({status:'rejected'})});
    const decision=await resolve();assert.equal(decision.status,409);
    const sale=await fetchAuth('/api/listings/'+listing.id+'/sold',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(sale.status,409);assert.equal(app.store.getApproval(approval.id).status,'pending');assert.equal(app.store.getSetting('sales.confirmed-sold.'+product.id,false),false);
    app.store.markOutboxFailed(outbox.id,'Fixture send resolved',{retryable:false});
    const after=await resolve();assert.equal(after.status,200);assert.equal(app.store.getApproval(approval.id).status,'rejected');assert.equal(app.store.getOutboxByIdempotencyKey('approval:'+approval.id).status,'failed');
  }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('autonomy API refuses client-supplied proof and cannot promote unqualified runtime',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-autonomy-http-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();const base='http://127.0.0.1:'+app.server.address().port;
  assert.equal((await fetch(base+'/api/autonomy/status')).status,401);
  const init=await fetch(base+'/');const cookie=init.headers.get('set-cookie').split(';')[0];
  const call=(route,body)=>fetch(base+route,body===undefined?{headers:{cookie}}:{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const status=await (await call('/api/autonomy/status')).json();
  assert.equal(status.level,'A0');assert.equal(status.expandedAutonomy,false);
  assert.ok(status.nextGate.missing.includes('technical'));
  assert.equal((await call('/api/autonomy/promote',{target:'A4',evidence:{ok:true}})).status,400);
  assert.equal((await call('/api/autonomy/promote',{target:'A4'})).status,409);
  const response=await call('/api/autonomy/promote',{target:'A1'});
  assert.equal(response.status,409);assert.ok((await response.json()).gate.missing.includes('clean_72h'));
  assert.equal(app.store.getSetting('autonomy.level','A0'),'A0');
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('worker sends a configured counter and blocks a queued quote after discount changes',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-http-offer-'));
 const sent=[];
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}),{
  getAdapter:platform=>({async runAuthenticatedOperation(operation,{text,beforeCommit}){
   assert.equal(platform,'lab');assert.equal(operation,'sendMessage');
   await beforeCommit();sent.push(text);
   return {status:'sent',verified:true,messageExternalId:'fixture-sent'};
  }})
 });
 try{
  const product=app.store.addProduct({title:'iPhone 13',price:1900});
  app.store.setSetting('commercial_rules_json',JSON.stringify({defaultDiscountPercent:10}));
  const offer=id=>app.negotiation.processIncomingBuyerMessage({platform:'lab',conversationExternalId:'thread-'+id,messageExternalId:'offer-'+id,productId:product.id,text:'Faz R$ 1.600?',enqueueReply:true});
  const current=await offer('current');
  assert.equal(current.replyJob?.payload.negotiationQuoteCents,172000);
  await app.worker.processAll();
  assert.equal(app.store.getJob(current.replyJob.id).status,'completed');
  assert.equal(sent.length,1);assert.match(sent[0],/1\.720,00/);
  const stale=await offer('stale');
  app.store.setSetting('sales.rules',{defaultDiscountPercent:5});
  await app.worker.processAll();
  assert.equal(app.store.getJob(stale.replyJob.id).status,'needs_attention');
  assert.equal(sent.length,1);
  assert.equal(app.store.getJobCommit(app.store.getJob(stale.replyJob.id)),null);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('seller sale-signal confirmation and reopen use the authenticated API and preserve idempotency',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-http-sale-signal-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();
  const base='http://127.0.0.1:'+app.server.address().port;
  const init=await fetch(base+'/');const cookie=init.headers.get('set-cookie').split(';')[0];
  const product=app.store.addProduct({title:'iPhone 13',price:1900});
  const listing=app.store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:product.priceCents});
  app.store.updateListingStatus(listing.id,'published','https://www.olx.com.br/d/fixture-123456789');
  app.store.setSetting('sales.rules',{defaultDiscountPercent:10});
  await app.negotiation.processIncomingBuyerMessage({platform:'olx',productId:product.id,listingId:listing.id,conversationExternalId:'thread-signal',messageExternalId:'offer',text:'Fecho por R$ 1.840 e vou buscar às 15h.'});
  const ask=app.store.listOutbox().find(item=>item.idempotencyKey.startsWith('sale-signal:'));
  assert.ok(ask);
  assert.equal(app.store.listOutbox().filter(item=>item.idempotencyKey.startsWith('approval:')).length,0);
  const id=ask.idempotencyKey.slice('sale-signal:'.length);
  await app.nlp.handleSellerMessage({senderKey:'wa:owner',messageId:'unrelated',isFromMe:true,text:'✅'});
  assert.equal(app.store.getSetting('sales.confirmed-sold.'+product.id,false),false);
  const confirmed=await app.nlp.handleSellerMessage({senderKey:'wa:owner',messageId:'confirm',isFromMe:true,text:'✅ #'+id.slice(0,8)});
  assert.equal(confirmed.action,'sale_confirmed');
  const reopen=(headers)=>fetch(base+'/api/sales/'+id+'/reopen',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({idem_key:'restore-test'})});
  assert.equal((await reopen({})).status,401);
  assert.equal((await reopen({cookie})).status,200);
  assert.equal((await (await reopen({cookie})).json()).duplicate,true);
  assert.equal(app.store.listJobs({kind:'update-listing',status:'queued'}).filter(job=>job.payload.availability==='active').length,1);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});
