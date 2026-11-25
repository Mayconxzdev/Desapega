import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {appConfig} from '../src/config.js';
import {createApplication} from '../src/server.js';
import {OlxWorkerTransport} from '../src/platforms/olx-worker-transport.js';
import {olxStableAdId} from '../src/platforms/olx-official-client.js';

async function fixture(t,{uncertain=false}={}){
 const dataDir=mkdtempSync(path.join(tmpdir(),'desapega-olx-worker-'));
 const store=new Store(dataDir),config=appConfig({dataDir,port:0,livePublishingEnabled:true,disableBackgroundWorker:true,disableAutoRestore:true});
 store.upsertAccount({platform:'olx',status:'connected'});
 const p=store.addProduct({title:'iPhone 13',price:1900,description:'Bem conservado',photos:['/uploads/fixture.jpg']});
 const account=store.getAccount('olx');
 const record={schema:1,accountId:account.id,accessToken:'fixture-token',scopes:['autoupload'],expiresAt:Date.now()+60000,phone:'21999999999',zipcode:'20000000',products:{[p.id]:{brandCode:'2',modelCode:'3',conditionCode:'3',imageUrls:['https://example.com/fixture.jpg']}}};
 const adId=olxStableAdId(p.id),calls=[];
 const json=body=>Response.json(body);
 const transport=new OlxWorkerTransport({store,config,readConfig:()=>record,fetchImpl:async(url,init)=>{
  calls.push({url,method:init.method});
  if(url.endsWith('/autoupload/import')){if(uncertain)throw Error('synthetic timeout');return json({statusCode:0,token:'fixture-import'});}
  if(url.endsWith('/autoupload/import/fixture-import'))return json({autoupload_status:'done',ads:{[adId]:{status:'accepted',operation:'insert',list_id:'123',url:'https://www.olx.com.br/vi/123.htm'}}});
  if(url.endsWith('/autoupload/ads/123'))return json({id:adId,list_id:'123',status:'accepted',url:'https://www.olx.com.br/vi/123.htm'});
  throw Error('Unexpected synthetic route');
 }});
 const app=createApplication(config,{store,olxTransport:transport,getAdapter:()=>assert.fail('Browser fallback not allowed for committed API operation')});
 t.after(async()=>{await app.close();rmSync(dataDir,{recursive:true,force:true});});
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish','uploadPhotos']}});
 store.addJob({productId:p.id,platform:'olx',kind:'prepare-listing',payload:{publishRequested:true},idempotencyKey:'prepare-fixture'});
 return {app,store,p,record,calls};
}
test('production worker selects OLX API without browser skill and reconciles asynchronous publication',async t=>{
 const {app,store,p,calls}=await fixture(t);
 await app.worker.processAll();
 const job=store.listJobs({kind:'publish-listing'})[0];
 assert.ok(job);assert.equal(job.status,'awaiting_verification');assert.equal(calls.length,1);
 assert.notEqual(store.getListingByProductAndPlatform(p.id,'olx').status,'published');
 await app.worker.reconcileAwaitingVerification();
 assert.equal(store.getJob(job.id).status,'published');
 assert.equal(store.getListingByProductAndPlatform(p.id,'olx').externalUrl,'https://www.olx.com.br/vi/123.htm');
 assert.equal(calls.filter(c=>c.method==='PUT').length,1);
 await app.worker.processAll();assert.equal(calls.length,3);
});
test('lost OLX response persists commit intent and never repeats PUT or switches to browser',async t=>{
 const {app,store,calls}=await fixture(t,{uncertain:true});
 await app.worker.processAll();
 const job=store.listJobs({kind:'publish-listing'})[0];assert.equal(job.status,'awaiting_verification');
 await app.worker.reconcileAwaitingVerification();await app.worker.processAll();
 assert.equal(store.getJob(job.id).status,'awaiting_verification');assert.equal(calls.length,1);
});
