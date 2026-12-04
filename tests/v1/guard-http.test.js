import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('manual reply route rejects a quote below the current price without negotiated authority',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-guard-http-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();const base='http://127.0.0.1:'+app.server.address().port;
  const session=await fetch(base+'/'),cookie=session.headers.get('set-cookie').split(';')[0];
  const post=(path,body)=>fetch(base+path,{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  const product=app.store.addProduct({title:'iPhone 13 128 GB',price:1800,minPriceCents:165000});
  const draft=app.store.saveListingDraft(product.id,'lab',{title:product.title,priceCents:180000});
  const conv=app.store.upsertConversation({platform:'lab',externalId:'thread-guard',productId:product.id,listingId:draft.id});
  app.store.addMessage({conversationId:conv.id,externalId:'buyer-1',direction:'inbound',sender:'Comprador',body:'Oi, quanto custa?',status:'received'});
  const before=app.store.listJobs({kind:'reply-buyer'}).length;
  const bad=await post('/api/conversations/'+conv.id+'/reply',{text:'Faço por R$ 1.500,00.'});
  assert.equal(bad.status,422);
  assert.equal(app.store.listJobs({kind:'reply-buyer'}).length,before);
  const valid=await post('/api/conversations/'+conv.id+'/reply',{text:'O iPhone 13 128 GB está anunciado por R$ 1.800,00.'});
  assert.equal(valid.status,201);
  assert.equal(app.store.listJobs({kind:'reply-buyer'}).length,before+1);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});
test('queued automatic reply is never sent after a new buyer message changes the source anchor',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-guard-stale-'));
 let sends=0;
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}),{
  getAdapter:()=>({async runAuthenticatedOperation(){sends++;return {status:'sent',verified:true};}})
 });
 try{
  const product=app.store.addProduct({title:'Galaxy S23 128GB',price:1800});
  const received=await app.negotiation.processIncomingBuyerMessage({platform:'lab',productId:product.id,conversationExternalId:'thread-guard-stale',messageExternalId:'buyer-1',text:'Ainda disponível?',enqueueReply:true});
  assert.ok(received.replyJob);
  app.store.addMessage({conversationId:received.conversation.id,externalId:'buyer-2',direction:'inbound',sender:'Comprador',body:'Desisti.',status:'received'});
  await app.worker.processAll();
  assert.equal(sends,0);
  assert.equal(app.store.getJob(received.replyJob.id).status,'needs_attention');
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});
