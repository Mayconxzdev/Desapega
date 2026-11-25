import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createAdapter,labAdapter} from '../src/platforms/adapters.js';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';

test('local flags cannot authorize marketplace browser automation',async()=>{
 const ops=['inspectCurrentPage','prepareForm','uploadPhotos','publish','listListings','readInbox','sendMessage','editListing','updateAvailability'];
 for(const platform of ['olx','facebook']){
  const adapter=createAdapter(platform,{
   homologatedOperations:ops,
   policyConfig:{livePublishingEnabled:true,approved:true,validatedAdapter:true,complianceApproved:true}
  });
  for(const operation of ops){
   assert.equal(adapter.isOperationHomologated(operation,{homologatedOperations:ops,livePublishingEnabled:true,approved:true,validatedAdapter:true,complianceApproved:true}),false,`${platform}.${operation}`);
   assert.equal(adapter.operationStatus(operation).permitted,false,`${platform}.${operation} capability`);
  }
 }
 assert.equal(labAdapter.isOperationHomologated('publish'),true);
 assert.equal(labAdapter.operationStatus('publish').permitted,true);
});

test('worker does not call a live publisher when environment and store flags are set',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-marketplace-policy-'));const store=new Store(dir);
 t.after(()=>{try{store.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 const product=store.addProduct({title:'iPhone 13',price:1900,description:'QA fixture'});
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish','uploadPhotos']}});
 let externalCalls=0;
 const worker=new WorkerQueue({store,config:{livePublishingEnabled:true},handlers:{publishListing:async()=>{externalCalls++;return {status:'published',listingUrl:'https://www.olx.com.br/item/fixture',evidence:{verified:true}};}}});
 const job=store.addJob({productId:product.id,platform:'olx',kind:'publish-listing',idempotencyKey:'policy-gate',payload:{approved:true,validatedAdapter:true,complianceApproved:true}});
 const result=await worker.processNext();
 assert.equal(externalCalls,0);
 assert.equal(result.blocked,true);
 assert.equal(store.getJob(job.id).status,'needs_attention');
 assert.match(result.reason,/autorização|autorizada|manual|API/i);
});
