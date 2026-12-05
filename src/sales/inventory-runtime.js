import { createHash } from 'node:crypto';
import { linkedProductIds } from './own-listings.js';

const key=id=>'sales.availability.'+id;
const saleKey=id=>'sales.confirmed-sold.'+id;
const saleRecordKey=id=>'sales.sale-record.'+id;
const states={active:'published',paused:'paused',sold:'sold'};
const holdKey=productId=>productId?'sales.publication-hold.'+productId:'sales.publication-hold';
export function isPublicationHeld(store,productId){return Boolean(store.getSetting(holdKey(null),false)||(productId&&store.getSetting(holdKey(productId),false)));}
export function setPublicationHold(store,held,productId=null){
 if(productId&&!store.getProduct(productId))throw Error('Produto não encontrado.');
 store.setSetting(holdKey(productId),Boolean(held));
 store.audit('sales.publication.hold',{productId,held:Boolean(held)});
}
export function availabilityIntent(store,id){return store.getSetting(key(id),null);}
export function requestAvailability(store,listingId,availability,{reason='seller',force=false,reopen=false}={}){
 if(!Object.hasOwn(states,availability))throw Error('Disponibilidade inválida.');
 return store.transaction(()=>{
  const listing=store.getListing(listingId);if(!listing)throw Error('Anúncio não encontrado.');
  if(availability==='active'&&(store.getSetting(saleKey(listing.productId),false)||listing.status==='sold'&&!reopen&&availabilityIntent(store,listing.id)?.reason!=='sale-reopened'))throw Error('Produto vendido não pode ser reativado.');
  const previous=availabilityIntent(store,listingId);
  if(previous?.availability===availability&&!force){
   const job=previous.jobId?store.getJob(previous.jobId):null;
   if(job||listing.status===states[availability])return {...listing,requestedStatus:states[availability],jobId:job?.id??null};
  }
  const revision=(previous?.revision??0)+1;
  // Cancel only requests that have not begun; uncertain external changes are reconciled independently.
  for(const job of store.listJobs({kind:'update-listing',status:'queued',platform:listing.platform})){
   if(job.payload?.listingId===listingId)store.setJobStatus(job.id,'cancelled','Substituído por solicitação mais recente.');
  }
  let result=listing,job=null;
  if(listing.externalUrl&&listing.platform!=='lab'){
   job=store.addJob({productId:listing.productId,platform:listing.platform,kind:'update-listing',idempotencyKey:'availability:'+listingId+':'+revision,payload:{listingId,availability,revision}});
  }else{
   result=store.updateListingStatus(listing.id,availability==='active'?'draft':states[availability]);
  }
  store.setSetting(key(listingId),{availability,revision,jobId:job?.id??null,reason});
  store.audit('sales.availability.requested',{listingId,availability,revision,reason});
  return {...result,requestedStatus:states[availability],jobId:job?.id??null};
 });
}
export function availabilityJobCurrent(store,job){
 const listing=store.getListing(job.payload?.listingId);if(!listing||listing.productId!==job.productId||listing.platform!==job.platform)return false;
 const desired=availabilityIntent(store,listing.id);
 if(job.payload.availability==='active'&&store.getSetting(saleKey(listing.productId),false))return false;
 return !desired||(desired.availability===job.payload.availability&&desired.revision===job.payload.revision);
}
export function reapplyCurrentAvailabilityAfterStaleEffect(store,staleJob){
 return store.transaction(()=>{
  const listing=store.getListing(staleJob.payload?.listingId);
  if(!listing||listing.productId!==staleJob.productId||listing.platform!==staleJob.platform||!listing.externalUrl||listing.platform==='lab')return null;
  const desired=availabilityIntent(store,listing.id);
  if(!desired||desired.availability===staleJob.payload?.availability)return null;
  const currentJob=desired.jobId?store.getJob(desired.jobId):null;
  if(currentJob&&['queued','running','awaiting_verification'].includes(currentJob.status))return {status:'covered',jobId:currentJob.id};
  if(currentJob&&['needs_attention','needs_teaching'].includes(currentJob.status))return {status:'blocked',jobId:currentJob.id};
  const repaired=requestAvailability(store,listing.id,desired.availability,{reason:'reconciled-stale-external-effect',force:true});
  return repaired.jobId?{status:'queued',jobId:repaired.jobId,revision:availabilityIntent(store,listing.id)?.revision??null}:null;
 });
}
export function confirmProductSale(store,productId,{soldPlatform=null,saleSignalId=null}={}){
 if(soldPlatform!==null&&!['olx','facebook','lab'].includes(soldPlatform))throw Error('Plataforma da venda inválida.');
 return store.transaction(()=>{
  const product=store.getProduct(productId);if(!product)throw Error('Produto não encontrado.');
  const productIds = new Set(linkedProductIds(store, productId));
  if(store.listJobs({status:'running'}).some(job=>productIds.has(job.productId)&&job.kind==='reply-buyer'))
   return {blocked:true,reason:'buyer_reply_in_progress'};
  if(store.listJobs({status:'awaiting_verification'}).some(job=>productIds.has(job.productId)&&job.kind==='reply-buyer'))
   return {blocked:true,reason:'buyer_reply_unresolved'};
  const inFlightNotice=store.listApprovals({status:'pending'}).filter(approval=>productIds.has(approval.productId))
   .some(approval=>store.getOutboxByIdempotencyKey?.('approval:'+approval.id)?.status==='sending');
  if(inFlightNotice)return {blocked:true,reason:'seller_notification_in_progress'};
  const old = new Map([...productIds].map(id => [id, store.getSetting(saleRecordKey(id), null)]));
  if ([...old.values()].some(record => record && record.soldPlatform !== soldPlatform)) throw Error('Venda já confirmada em outra origem.');
  const productListings = store.listListings().filter(listing => productIds.has(listing.productId));
  const confirmedAt = new Date().toISOString();
  for (const id of productIds) {
   if (!old.get(id)) {
    const previousListings = productListings.filter(listing => listing.productId === id).map(listing => ({
     id: listing.id, status: listing.status,
     availability: availabilityIntent(store, listing.id)?.availability ?? (listing.status === 'published' ? 'active' : listing.status === 'paused' ? 'paused' : null),
    }));
    store.setSetting(saleRecordKey(id), { soldPlatform, confirmedAt, previousListings, ...(id === productId && saleSignalId ? { saleSignalId } : {}) });
   }
   store.setSetting(saleKey(id), true);
  }
  for(const approval of store.listApprovals({status:'pending'}))if(productIds.has(approval.productId))store.resolveApproval(approval.id,{status:'expired',decisionNote:'Venda confirmada.'});
  for(const job of store.listJobs({status:'queued'}))if(productIds.has(job.productId)&&['prepare-listing','publish-listing','reply-buyer','edit-listing'].includes(job.kind))store.setJobStatus(job.id,'cancelled','Venda confirmada.');
  const listings=productListings.map(l=>requestAvailability(store,l.id,l.platform===soldPlatform?'sold':'paused',{reason:'confirmed-sale'}));
  store.audit('product.sold',{productId,soldPlatform,listingsUpdated:listings.length});
  return {product,listings,duplicate:[...old.values()].every(Boolean)};
 });
}

export function reopenProductSale(store,productId,{idempotencyKey,expectedSignalId=null}={}){
 if(typeof idempotencyKey!=='string'||!/^[a-zA-Z0-9:_-]{1,160}$/.test(idempotencyKey))throw Error('Informe uma chave de idempotência válida.');
 return store.transaction(()=>{
  const productIds = linkedProductIds(store, productId).sort();
  const receipt='sales.reopen.'+createHash('sha256').update(JSON.stringify([productIds.length===1?productId:productIds,idempotencyKey])).digest('hex');
  const previous=store.getSetting(receipt,null);
  if(previous)return {...previous,duplicate:true};
  if(!store.getProduct(productId))throw Error('Produto não encontrado.');
  const sale=store.getSetting(saleRecordKey(productId),null);
  if(!store.getSetting(saleKey(productId),false)||expectedSignalId&&sale?.saleSignalId!==expectedSignalId)throw Error('Venda ativa não encontrada.');
  const pending=store.listJobs().some(job=>productIds.includes(job.productId)&&
   ['update-listing','publish-listing','reply-buyer','edit-listing'].includes(job.kind)&&
   ['running','awaiting_verification'].includes(job.status));
  if(pending)return {blocked:true,reason:'external_effect_unresolved'};
  const saleRecords = new Map(productIds.map(id => [id, store.getSetting(saleRecordKey(id), null)]));
  for (const id of productIds) {
   store.deleteSetting(saleKey(id));
   store.deleteSetting(saleRecordKey(id));
  }
  const snapshot=new Map([...saleRecords.values()].flatMap(record => record?.previousListings ?? []).map(entry=>[entry.id,entry]));
  const listings=store.listListings().filter(listing=>productIds.includes(listing.productId)).map(listing=>{
   const previous=snapshot.get(listing.id);
   if(!listing.externalUrl&&['draft','prepared','error'].includes(previous?.status)){
    store.deleteSetting(key(listing.id));
    store.updateListingStatus(listing.id,previous.status);
    return {id:listing.id,jobId:null,requestedStatus:previous.status};
   }
   const restoreActive=previous?previous.availability==='active':listing.platform===saleRecords.get(listing.productId)?.soldPlatform&&Boolean(listing.externalUrl);
   const target=restoreActive&&!isPublicationHeld(store,listing.productId)?'active':'paused';
   const result=requestAvailability(store,listing.id,target,{reason:'sale-reopened',reopen:true});
   return {id:listing.id,jobId:result.jobId,requestedStatus:result.requestedStatus};
  });
  const result={productId,listings,saleSignalId:sale?.saleSignalId??null};
  store.setSetting(receipt,result);
  store.audit('product.sale_reopened',{productId,listings:listings.length});
  return result;
 });
}
// A publish may finish after the seller has confirmed the sale; never leave that listing active.
export function reconcileLatePublication(store,listing){
 if(!store.getSetting(saleKey(listing.productId),false)){
  if(isPublicationHeld(store,listing.productId)||availabilityIntent(store,listing.id)?.availability==='paused')return requestAvailability(store,listing.id,'paused',{reason:'late-publication-after-pause',force:true});
  return null;
 }
 const record=store.getSetting(saleRecordKey(listing.productId),null);
 return requestAvailability(store,listing.id,record?.soldPlatform===listing.platform?'sold':'paused',{reason:'late-publication-after-sale',force:true});
}
