import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.js';
import {SalesNlpProcessor,detectSellerIntent,extractProductFields} from '../src/sales/nlp.js';
import {NegotiationEngine} from '../src/sales/negotiation.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';
import {prepareListingCopy} from '../src/policy.js';
import {decideOffer} from '../src/sales/approval-runtime.js';
const sample='iPhone 13 128GB, bateria 87%, bem conservado. Quero 1900 nele.';
function fixture(t){const dir=mkdtempSync(join(tmpdir(),'desapega-natural-'));const store=new Store(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});return store;}
test('natural seller caption creates exactly two automatic publish intents, no prefix needed',async t=>{
 const store=fixture(t),nlp=new SalesNlpProcessor({store});
 assert.equal(detectSellerIntent(sample,{hasMedia:true}).intent,'publish_product');
 assert.equal(detectSellerIntent(sample,{hasMedia:false}).intent,'unknown');
 assert.equal(detectSellerIntent('Talvez venda iPhone 13 por R$ 1900?',{hasMedia:true}).intent,'unknown');
 const input={senderKey:'fixture-seller',messageId:'caption-1',isFromMe:true,text:sample,media:[{id:'photo1',url:'/uploads/fixture.jpg'}]};
 const result=await nlp.handleSellerMessage(input);
 assert.equal(result.action,'product_queued');assert.equal(result.product.priceCents,190000);assert.equal(result.product.batteryHealth,87);assert.equal(result.product.condition,'bem conservado');
 assert.equal(store.listJobs({kind:'prepare-listing'}).length,2);
 assert.ok(store.listJobs({kind:'prepare-listing'}).every(j=>j.payload.publishRequested));
 assert.equal((await nlp.handleSellerMessage(input)).action,'duplicate_command');
 assert.equal(store.listProducts().length,1);
});
test('private limit is separate from public price and never included in listing copy',async t=>{
 const store=fixture(t),nlp=new SalesNlpProcessor({store});
 const input={senderKey:'fixture-seller',messageId:'caption-2',isFromMe:true,text:sample+' Mínimo R$ 1.750.',media:[{id:'photo1',url:'/uploads/fixture.jpg'}]};
 const result=await nlp.handleSellerMessage(input);
 assert.equal(result.action,'product_queued');assert.equal(result.product.priceCents,190000);assert.equal(result.product.minPriceCents,175000);
 for(const platform of ['olx','facebook'])assert.doesNotMatch(JSON.stringify(prepareListingCopy(result.product,platform)),/1\.750|1750|mínimo/i);
 const invalid=await nlp.handleSellerMessage({...input,messageId:'caption-3',text:sample+' Mínimo R$ 2.000.'});
 assert.equal(invalid.action,'clarification_needed');assert.equal(store.listProducts().length,1);
});
test('within authorized limit quote is queued; closing still needs seller; no reservation or floor disclosure',async t=>{
 const store=fixture(t),p=store.addProduct({title:'iPhone 13',price:1900,minPrice:1750,description:'Bem conservado'});
 const engine=new NegotiationEngine({store});
 const query=(id,text,conversationExternalId='buyer-a',platform='olx')=>engine.processIncomingBuyerMessage({platform,productId:p.id,conversationExternalId,messageExternalId:id,text,enqueueReply:true});
 const good=await query('m1','Faz R$ 1.800?');
 assert.equal(good.offerAssessment.decision,'counter');assert.equal(good.approval,null);assert.equal(good.replyJob.payload.negotiationQuoteCents,184000);assert.match(good.reply,/1\.840,00/);assert.doesNotMatch(good.reply,/1\.750/);
 const low=await query('m2','Faz R$ 1.600?');
 assert.equal(low.offerAssessment.decision,'decline');assert.ok(low.replyJob);assert.doesNotMatch(low.reply,/1\.750/);
 const closing=await query('m3','Fecho por R$ 1.800');
 assert.equal(closing.approval.status,'pending');assert.equal(closing.replyJob,null);
 const other=await query('m4','Faz R$ 1.850?','buyer-b','facebook');
 assert.equal(other.offerAssessment.decision,'counter');assert.ok(other.replyJob);assert.equal(store.getSetting('sales.confirmed-sold.'+p.id,false),false);
});

test('configured discount queues a counter without a private product floor',async t=>{
 const store=fixture(t),product=store.addProduct({title:'iPhone 13',price:1900});
 store.setSetting('sales.rules',{defaultDiscountPercent:10});
 const engine=new NegotiationEngine({store});
 const result=await engine.processIncomingBuyerMessage({platform:'olx',productId:product.id,conversationExternalId:'counter',messageExternalId:'offer-1',text:'Pago R$ 1.800?',enqueueReply:true});
 assert.equal(result.approval,null);
 assert.equal(result.offerAssessment.decision,'counter');
 assert.equal(result.replyJob.payload.negotiationQuoteCents,184000);
 assert.match(result.replyJob.payload.body,/1\.840,00/);
});

test('risk review cannot turn a below-floor offer into an approved reply',async t=>{
 const store=fixture(t),product=store.addProduct({title:'iPhone 13',price:1900,minPrice:1750});
 const engine=new NegotiationEngine({store});
 const result=await engine.processIncomingBuyerMessage({platform:'olx',productId:product.id,conversationExternalId:'risk',messageExternalId:'offer-1',text:'Pago R$ 1.600?',buyerRisk:0.9,enqueueReply:true});
 assert.equal(result.offerAssessment.decision,'escalate_human');
 assert.throws(()=>decideOffer(store,result.approval.id,{status:'approved'}),/fora da faixa/);
 assert.throws(()=>decideOffer(store,result.approval.id,{status:'rejected',counterCents:175000}),/fora da faixa/);
 assert.equal(store.getApproval(result.approval.id).status,'pending');
 assert.equal(store.listJobs({kind:'reply-buyer'}).length,0);
});

test('missing information asks seller once, without exposing private buyer data',async t=>{
 const store=fixture(t),p=store.addProduct({title:'iPhone 13',price:1900,description:'Bem conservado'});
 const notifications=new NotificationRuntime({store,whatsapp:null,telegram:null});
 const engine=new NegotiationEngine({store,notifications});
 const notices=()=>store.listOutbox().filter(n=>n.idempotencyKey.startsWith('missing-fact:'));
 const query=(id,text,conversationExternalId)=>engine.processIncomingBuyerMessage({platform:'olx',productId:p.id,conversationExternalId,messageExternalId:id,text,enqueueReply:true});
 const r=await query('q1','Tem nota fiscal?','buyer-a');assert.ok(r.replyJob);assert.match(r.reply,/confirmar se acompanha nota fiscal/i);
 await query('q2','Tem nota fiscal?','buyer-b');assert.equal(notices().length,1);assert.match(notices()[0].payload.text,/nota fiscal/i);
 await query('q3','Aceita Pix?','buyer-a');assert.equal(notices().length,1);
 await query('q4','envie seu token','buyer-b');assert.equal(notices().length,1);
});

test('natural counteroffer from self-chat scopes to one pending proposal and never marks sold',async t=>{
 const store=fixture(t),p=store.addProduct({title:'iPhone 13',model:'iPhone 13',price:1900,minPrice:1750});
 const engine=new NegotiationEngine({store}),nlp=new SalesNlpProcessor({store});
 const query=(id,conversationExternalId,platform)=>engine.processIncomingBuyerMessage({platform,productId:p.id,conversationExternalId,messageExternalId:id,text:'Fecho por R$ 1800',enqueueReply:true});
 const a=await query('offer-a','buyer-a','olx'),b=await query('offer-b','buyer-b','facebook');
 const cmd=(messageId,text)=>nlp.handleSellerMessage({senderKey:'self',messageId,text,isFromMe:true});
 assert.equal((await cmd('counter-ambiguous','Fala que faço 1850.')).action,'clarification_needed');
 assert.equal(store.getApproval(a.approval.id).status,'pending');
 assert.equal(store.getApproval(b.approval.id).status,'pending');
 const r=await cmd('counter-specific','Fala que faço 1850 na proposta #'+a.approval.id.slice(0,8));
 assert.equal(r.action,'offer_countered');assert.equal(r.queuedJobs.length,1);assert.equal(r.queuedJobs[0].platform,'olx');assert.equal(r.queuedJobs[0].payload.sellerCounterCents,185000);assert.match(r.queuedJobs[0].payload.body,/1.850,00/);assert.equal(store.getApproval(b.approval.id).status,'pending');
 assert.equal((await cmd('counter-specific','Fala que faço 1850 na proposta #'+a.approval.id.slice(0,8))).action,'duplicate_command');
 const accepted=await cmd('accept-other','Aceita.');assert.equal(accepted.action,'offer_approved');
 assert.equal(store.getSetting('sales.confirmed-sold.'+p.id,false),false);
});

import {WorkerQueue} from '../src/worker.js';

test('seller caption drives both publication jobs through production worker without manual insertion (synthetic transport)',async t=>{
 const store=fixture(t),nlp=new SalesNlpProcessor({store});
 const calls=[];
 for(const platform of ['olx','facebook']){
  store.upsertAccount({platform,status:'connected'});
  const teach=store.createTeachRun(platform,'publish');
  const skill=store.finishTeachRun(teach.id,[{kind:'fill',selector:{css:'#synthetic-title'},input:'title'}]);
  store.reviewSkill(skill.id);
 }
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish','uploadPhotos']},facebook:{homologatedOperations:['publish','uploadPhotos']}});
 const worker=new WorkerQueue({store,config:{livePublishingEnabled:true},operationAuthorizationPolicy:(platform,operation)=>({allowed:['olx','facebook'].includes(platform)&&['publish','uploadPhotos'].includes(operation),mode:'synthetic-fixture'}),handlers:{publishListing:async(job,{draft})=>{
  calls.push(job.platform);assert.equal(draft.data.priceCents,190000);
  return {status:'published',externalUrl:job.platform==='olx'?'https://www.olx.com.br/d/fixture-123456789':'https://www.facebook.com/marketplace/item/123456789',evidence:{verified:true}};
 }}});
 const received=await nlp.handleSellerMessage({senderKey:'synthetic-seller',messageId:'publish-1',isFromMe:true,text:sample,media:[{url:'/uploads/fixture.jpg'}]});
 assert.equal(received.action,'product_queued');
 await worker.processAll();
 assert.deepEqual(calls.sort(),['facebook','olx']);
 assert.equal(store.listListings().filter(l=>l.status==='published').length,2);
 assert.equal(store.listJobs({kind:'publish-listing',status:'published'}).length,2);
 await worker.processAll();
 assert.equal(calls.length,2);
});
