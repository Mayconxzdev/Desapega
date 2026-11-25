import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.js';
import {SalesNlpProcessor} from '../src/sales/nlp.js';
import {NegotiationEngine} from '../src/sales/negotiation.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';
import {decideOffer} from '../src/sales/approval-runtime.js';
import {requestProductPrice} from '../src/sales/edit-requests.js';
import {prepareListingCopy} from '../src/policy.js';
import {uploadImage} from '../src/uploads.js';
import {WorkerQueue} from '../src/worker.js';
import {confirmProductSale} from '../src/sales/inventory-runtime.js';
import {requestAvailability,availabilityJobCurrent} from '../src/sales/inventory-runtime.js';

test('Phase 2 production Store: interrupted intake, exact-once product, authorized offer and confirmed sale',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-phase2-store-'));let store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const media=uploadImage(dir,{mime:'image/jpeg',base64:Buffer.from([255,216,255,217]).toString('base64')});
 const senderKey='wa:5511999990000';
 let nlp=new SalesNlpProcessor({store});
 const command=(messageId,text,photos=[])=>nlp.handleSellerMessage({senderKey,messageId,text,media:photos});
 assert.equal((await command('photo','',[media])).action,'photos_buffered');
 assert.equal((await command('draft','Publica esse iPhone 13 128 GB, bateria 85%')).action,'clarification_needed');
 store.close();store=new Store(dir);nlp=new SalesNlpProcessor({store});
 const queued=await command('price','R$ 1.900');
 assert.equal(queued.action,'product_queued');assert.equal(queued.product.priceCents,190000);assert.deepEqual(queued.product.photos,[media.url]);
 assert.equal((await command('price','R$ 1.900')).action,'duplicate_command');assert.equal(store.listProducts().length,1);assert.equal(store.listJobs({kind:'prepare-listing'}).length,2);
 const product=queued.product,olx=store.saveListingDraft(product.id,'olx',prepareListingCopy(product,'olx')),fb=store.saveListingDraft(product.id,'facebook',prepareListingCopy(product,'facebook'));
 store.updateListingStatus(olx.id,'published','https://www.olx.com.br/d/celular-123456789');store.updateListingStatus(fb.id,'published','https://www.facebook.com/marketplace/item/987654321');
 const notifications=new NotificationRuntime({store,whatsapp:{status:'connected',authorizedSellerPhone:'5511999990000'}});
 const engine=new NegotiationEngine({store,notifications});
 const inbox={platform:'olx',conversationExternalId:'thread-123',productId:product.id,listingId:olx.id,buyerName:'Comprador fixture',enqueueReply:true};
 const question=await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'question',text:'Ainda está disponível?'});
 assert.ok(question.replyJob);assert.match(question.reply,/1.900,00/);
 assert.equal((await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'question',text:'Ainda está disponível?'})).duplicated,true);
 const offer=await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'offer',text:'Fecha por R$ 1.800 no Pix?'});
 assert.equal(offer.approval.status,'pending');assert.equal(offer.approval.payload.offeredCents,180000);assert.equal(store.listOutbox({status:'pending'}).length,1);
 assert.equal((await command('ambiguous','Pode aceitar 1800 ou 1900')).action,'clarification_needed');assert.equal(store.getApproval(offer.approval.id).status,'pending');
 const rejected=await command('reject','Não aceita proposta #'+offer.approval.id.slice(0,8));
 assert.equal(rejected.action,'offer_rejected');assert.equal(store.getApproval(offer.approval.id).status,'rejected');
 assert.equal(store.listOutbox().find(item=>item.idempotencyKey==='approval:'+offer.approval.id)?.status,'cancelled');
 const next=await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'offer2',text:'Faço R$ 1.850'});
 const approved=decideOffer(store,next.approval.id,{status:'approved',channel:'ui'});
 assert.equal(approved.queuedJobs.length,1);assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),false);
 assert.equal(decideOffer(store,next.approval.id,{status:'approved'}).duplicate,true);
 const edited=requestProductPrice(store,product.id,185000);assert.equal(edited.changes.filter(x=>x.job).length,2);assert.equal(store.getListing(olx.id).data.priceCents,190000);
 const finalOffer=await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'offer3',text:'Pago 1900'});
 assert.equal(finalOffer.approval.status,'pending');
 const sold=await command('sale','Vendi o iPhone 13 na OLX');
 assert.equal(sold.action,'sale_confirmed');assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),true);assert.equal(store.getApproval(finalOffer.approval.id).status,'expired');
 assert.equal(store.getOutboxByIdempotencyKey('approval:'+finalOffer.approval.id)?.status,'cancelled');
 assert.equal(store.listJobs({kind:'reply-buyer',status:'queued'}).length,0);assert.equal(store.listJobs({kind:'edit-listing',status:'queued'}).length,0);
 assert.equal(store.listJobs({kind:'update-listing',status:'queued'}).length,2);
 const after=await engine.processIncomingBuyerMessage({...inbox,messageExternalId:'after',text:'Ainda está disponível?'});
 assert.equal(after.reply,null);
 store.close();store=new Store(dir);assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),true);assert.equal(store.listProducts().length,1);
});

test('seller cannot decide a proposal while its seller notification is already being sent',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-notice-race-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'iPhone 13',price:1900,description:'Fixture'});
 const listing=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:190000});
 store.updateListingStatus(listing.id,'published','https://www.olx.com.br/d/celular-123456789');
 const notifications=new NotificationRuntime({store,whatsapp:{status:'connected',authorizedSellerPhone:'5511999990000'}});
 const engine=new NegotiationEngine({store,notifications});
 const offer=await engine.processIncomingBuyerMessage({platform:'olx',conversationExternalId:'notice-race',productId:product.id,listingId:listing.id,messageExternalId:'offer',text:'Faço R$ 1.800'});
 assert.ok(offer.approval);
 const claimed=store.claimPendingOutbox(1,'seller-notification');assert.equal(claimed.length,1);
 const sale=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 assert.equal(sale.blocked,true);assert.equal(sale.reason,'seller_notification_in_progress');
 assert.throws(()=>store.resolveApproval(offer.approval.id,{status:'rejected'}),/Notificação da proposta em envio/);
 const decision=decideOffer(store,offer.approval.id,{status:'rejected'});
 assert.equal(decision.blocked,true);assert.equal(decision.reason,'seller_notification_in_progress');
 assert.equal(store.getApproval(offer.approval.id).status,'pending');
 const sellerReply=await new SalesNlpProcessor({store}).handleSellerMessage({senderKey:'wa:5511999990000',messageId:'reject-during-notice',text:'Não aceita proposta #'+offer.approval.id.slice(0,8)});
 assert.equal(sellerReply.action,'offer_decision_blocked');
 assert.match(sellerReply.reply,/notificação.*sendo enviada/i);
 store.markOutboxFailed(claimed[0].id,'fixture send complete',{retryable:false});
 assert.equal(confirmProductSale(store,product.id,{soldPlatform:'olx'}).blocked,undefined);
 assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),true);
});

test('sale confirmation is blocked while a buyer reply is in flight, then succeeds after the send is verified',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-sale-reply-race-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'iPhone 13',model:'iPhone 13',price:1900,description:'Fixture'});
 store.addJob({productId:product.id,platform:'olx',kind:'reply-buyer',idempotencyKey:'reply-in-flight',payload:{conversationId:'fixture'}});
 let startedResolve,releaseReply;const started=new Promise(resolve=>startedResolve=resolve),hold=new Promise(resolve=>releaseReply=resolve);
 const queue=new WorkerQueue({store,handlers:{replyBuyer:async()=>{startedResolve();await hold;return {status:'sent',verified:true};}}});
 const running=queue.processNext();await started;
 const blocked=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 assert.equal(blocked.blocked,true);
 assert.equal(blocked.reason,'buyer_reply_in_progress');
 const sellerCommand=await new SalesNlpProcessor({store}).handleSellerMessage({senderKey:'wa:5511999990000',messageId:'confirm-sale-during-reply',text:'Vendi o iPhone 13 na OLX'});
 assert.equal(sellerCommand.action,'sale_confirmation_blocked');
 assert.match(sellerCommand.reply,/reconciliação/i);
 assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),false);
 releaseReply();await running;
 const sold=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 assert.equal(sold.blocked,undefined);
 assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),true);
});

test('sale confirmation waits for reconciliation of an uncertain buyer reply',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-sale-reply-uncertain-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'Pixel 8',price:500,description:'Fixture'});
 const job=store.addJob({productId:product.id,platform:'facebook',kind:'reply-buyer',idempotencyKey:'reply-uncertain',payload:{conversationId:'fixture'}});
 store.setJobStatus(job.id,'awaiting_verification','Synthetic uncertain reply');
 const result=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 assert.equal(result.blocked,true);
 assert.equal(result.reason,'buyer_reply_unresolved');
 assert.equal(store.getSetting('sales.confirmed-sold.'+product.id,false),false);
});

test('late reconciliation of an old update-listing result cannot overwrite a newer sold revision',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-stale-availability-reconcile-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'Pixel 8',price:500,description:'Fixture'});
 const listing=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:50000});
 store.updateListingStatus(listing.id,'published','https://www.olx.com.br/d/celular-123456789');
 const staleIntent=requestAvailability(store,listing.id,'paused');
 const staleJob=store.getJob(staleIntent.jobId);store.setJobStatus(staleJob.id,'awaiting_verification','Synthetic uncertain pause');
 let verificationStarted,releaseVerification;
 const started=new Promise(resolve=>verificationStarted=resolve),hold=new Promise(resolve=>releaseVerification=resolve);
 const worker=new WorkerQueue({store,handlers:{verifyOperation:async job=>{if(job.id===staleJob.id){verificationStarted();await hold;return {verified:true};}return {verified:false};}}});
 const reconciliation=worker.reconcileAwaitingVerification();await started;
 const sold=confirmProductSale(store,product.id,{soldPlatform:'olx'});assert.equal(sold.blocked,undefined);
 assert.equal(availabilityJobCurrent(store,staleJob),false);
 releaseVerification();await reconciliation;
 assert.equal(store.getListing(listing.id).status,'published');
 const currentIntent=store.getSetting('sales.availability.'+listing.id);
 assert.equal(currentIntent.availability,'sold');
 assert.equal(store.getJob(currentIntent.jobId).status,'queued');
});

test('late verified stale availability effect requeues the current intent after its job completed',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-late-stale-availability-effect-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'Pixel 8',price:500,description:'Fixture'});
 const listing=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:50000});
 store.updateListingStatus(listing.id,'published','https://www.olx.com.br/d/celular-123456789');
 const staleRequest=requestAvailability(store,listing.id,'paused');
 const staleJob=store.getJob(staleRequest.jobId);store.setJobStatus(staleJob.id,'awaiting_verification','Synthetic uncertain pause');
 let externalAvailability='paused';
 const worker=new WorkerQueue({store,handlers:{
  verifyOperation:async job=>({verified:externalAvailability===job.payload?.availability}),
  updateListing:async job=>{externalAvailability=job.payload.availability;return {status:'availability_updated',verified:true};}
 }});

 const sale=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 const soldIntent=sale.listings.find(item=>item.id===listing.id);
 assert.equal(soldIntent.requestedStatus,'sold');
 await worker.processNext();
 assert.equal(externalAvailability,'sold');
 assert.equal(store.getJob(soldIntent.jobId).status,'completed');

 // A previously uncertain platform request can become visible after the newer update.
 externalAvailability='paused';
 const reconciled=await worker.reconcileAwaitingVerification();
 assert.equal(reconciled.find(item=>item.job.id===staleJob.id)?.outcome,'superseded_verified');
 const currentIntent=store.getSetting('sales.availability.'+listing.id);
 assert.equal(currentIntent.availability,'sold');
 assert.notEqual(currentIntent.jobId,soldIntent.jobId);
 const repairJob=store.getJob(currentIntent.jobId);
 assert.equal(repairJob.status,'queued');
 assert.equal(repairJob.payload.availability,'sold');

 await worker.processNext();
 assert.equal(externalAvailability,'sold');
 assert.equal(store.getJob(repairJob.id).status,'completed');
});

test('verified in-flight availability update does not overwrite a sale confirmed during the external action',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-inflight-availability-sale-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'Pixel 8',price:500,description:'Fixture'});
 const listing=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:50000});
 store.updateListingStatus(listing.id,'paused','https://www.olx.com.br/d/celular-123456789');
 const requested=requestAvailability(store,listing.id,'active',{force:true});
 let startedResolve,releaseUpdate;const started=new Promise(resolve=>startedResolve=resolve),hold=new Promise(resolve=>releaseUpdate=resolve);
 const worker=new WorkerQueue({store,handlers:{updateListing:async()=>{startedResolve();await hold;return {status:'availability_updated',verified:true};}}});
 const running=worker.processNext();await started;
 const sale=confirmProductSale(store,product.id,{soldPlatform:'olx'});
 assert.equal(sale.blocked,undefined);
 const soldIntent=sale.listings.find(result=>result.id===listing.id);
 assert.equal(soldIntent.requestedStatus,'sold');
 releaseUpdate();await running;
 assert.equal(store.getListing(listing.id).status,'paused');
 assert.equal(store.getJob(requested.jobId).status,'completed');
 assert.equal(store.getJob(soldIntent.jobId).status,'queued');
 assert.equal(store.getSetting('sales.availability.'+listing.id).availability,'sold');
});

test('simultaneous offers from OLX and Facebook stay bound to separate approval scopes',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-cross-platform-offers-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'iPhone 13',price:1900,description:'Fixture'});
 const olx=store.saveListingDraft(product.id,'olx',{title:product.title,priceCents:190000});
 const facebook=store.saveListingDraft(product.id,'facebook',{title:product.title,priceCents:190000});
 store.updateListingStatus(olx.id,'published','https://www.olx.com.br/d/celular-123456789');
 store.updateListingStatus(facebook.id,'published','https://www.facebook.com/marketplace/item/987654321');
 const engine=new NegotiationEngine({store});
 const [offerOlx,offerFacebook]=await Promise.all([
  engine.processIncomingBuyerMessage({platform:'olx',conversationExternalId:'olx-buyer-1',messageExternalId:'olx-offer-1',productId:product.id,listingId:olx.id,buyerName:'Buyer OLX',text:'Faço R$ 1.750 no Pix?'}),
  engine.processIncomingBuyerMessage({platform:'facebook',conversationExternalId:'fb-buyer-1',messageExternalId:'fb-offer-1',productId:product.id,listingId:facebook.id,buyerName:'Buyer Facebook',text:'Pago R$ 1.800 no Pix?'})
 ]);
 assert.equal(offerOlx.approval.status,'pending');assert.equal(offerFacebook.approval.status,'pending');
 assert.notEqual(offerOlx.approval.id,offerFacebook.approval.id);assert.notEqual(offerOlx.conversation.id,offerFacebook.conversation.id);
 assert.equal(offerOlx.approval.payload.platform,'olx');assert.equal(offerOlx.approval.payload.sourceMessageId,'olx-offer-1');
 assert.equal(offerFacebook.approval.payload.platform,'facebook');assert.equal(offerFacebook.approval.payload.sourceMessageId,'fb-offer-1');
 const accepted=decideOffer(store,offerOlx.approval.id,{status:'approved'});
 assert.equal(accepted.queuedJobs.length,1);assert.equal(accepted.queuedJobs[0].platform,'olx');
 assert.equal(accepted.queuedJobs[0].payload.conversationId,offerOlx.conversation.id);
 assert.equal(store.getApproval(offerFacebook.approval.id).status,'pending');
 assert.equal(store.listJobs({kind:'reply-buyer'}).some(job=>job.payload.conversationId===offerFacebook.conversation.id),false);
});
