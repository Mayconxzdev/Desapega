import {editPatch} from '../platforms/edit-runtime.js';
const key=id=>'sales.edit.'+id;
export function requestProductPrice(store,productId,priceCents){
 const patch=editPatch({priceCents});
 return store.transaction(()=>{
  const product=store.getProduct(productId);if(!product||store.getSetting('sales.confirmed-sold.'+productId,false))throw Error('Produto vendido ou inexistente.');
  const updated=store.updateProductPrice(productId,patch.priceCents);
  const changes=store.listListings().filter(l=>l.productId===productId&&l.status!=='sold').map(l=>requestListingEdit(store,l.id,patch));
  store.audit('sales.product.price_requested',{productId,priceCents:patch.priceCents,changes:changes.length});
  return {product:updated,changes};
 });
}
export function requestListingEdit(store,listingId,patch){
 patch=editPatch(patch);
 return store.transaction(()=>{
  const listing=store.getListing(listingId);if(!listing)throw Error('Anúncio não encontrado.');
  if(listing.status==='sold'||store.getSetting('sales.confirmed-sold.'+listing.productId,false))throw Error('Produto vendido.');
  const prev=store.getSetting(key(listing.id),null);
  const revision=(prev?.revision??0)+1;
  if(prev&&JSON.stringify(prev.patch)===JSON.stringify(patch)&&prev.jobId){const old=store.getJob(prev.jobId);if(old)return {listing,job:old,duplicate:true};}
  if(!listing.externalUrl||listing.platform==='lab'){
   const updated=store.saveListingDraft(listing.productId,listing.platform,{...listing.data,...patch});
   store.setSetting(key(listing.id),{revision,patch:{...prev?.patch,...patch},jobId:null});
   return {listing:updated,job:null};
  }
  for(const old of store.listJobs({kind:'edit-listing',status:'queued',platform:listing.platform}))if(old.payload?.listingId===listing.id)store.setJobStatus(old.id,'cancelled','Edição substituída.');
  const job=store.addJob({productId:listing.productId,platform:listing.platform,kind:'edit-listing',idempotencyKey:'edit:'+listing.id+':'+revision,payload:{listingId:listing.id,patch,revision}});
  store.setSetting(key(listing.id),{revision,patch,jobId:job.id});
  return {listing,job};
 });
}
export function editJobCurrent(store,job){
 const listing=store.getListing(job.payload?.listingId),intent=listing&&store.getSetting(key(listing.id),null);
 return Boolean(listing&&listing.platform===job.platform&&listing.productId===job.productId&&listing.status!=='sold'&&!store.getSetting('sales.confirmed-sold.'+listing.productId,false)&&intent?.revision===job.payload.revision&&JSON.stringify(intent.patch)===JSON.stringify(job.payload.patch));
}
export function applyVerifiedEdit(store,job){
 const listing=store.getListing(job.payload?.listingId);if(!listing||listing.productId!==job.productId||listing.platform!==job.platform)throw Error('Vínculo de edição divergente.');
 const patch=editPatch(job.payload.patch);
 return store.saveListingDraft(listing.productId,listing.platform,{...listing.data,...patch});
}
