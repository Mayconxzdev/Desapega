import { prepareListingCopy } from './policy.js';

/** Safe default worker: only prepares local drafts; no external publication. */
export function workOne(store) {
  const job=store.claimNextJob();
  if (!job) return null;
  try {
    if (job.kind !== 'prepare-listing') throw new Error('Tipo de tarefa não suportado');
    const product=store.getProduct(job.productId);
    if (!product) throw new Error('Produto removido');
    const copy=prepareListingCopy(product,job.platform);
    const listing=store.saveListingDraft(product.id,job.platform,copy);
    store.setJobStatus(job.id,'prepared');
    return {job:store.getJob(job.id),listing};
  } catch (error) {
    store.setJobStatus(job.id,'failed',String(error.message));
    return {job:store.getJob(job.id),error:String(error.message)};
  }
}
export function workAll(store,limit=30) {
  const results=[];
  for(let i=0;i<limit;i++) { const r=workOne(store); if(!r) break; results.push(r); }
  return results;
}
