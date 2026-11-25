import test from 'node:test';
import assert from 'node:assert/strict';
import {ModelRegistry} from '../src/ai/model-registry.js';
import {LocalModelProvisioner} from '../src/ai/model-provisioner.js';
const digest='a'.repeat(64), tag='small:local';
const stable={id:'small',runtimeTags:[tag],revision:'r1',license:'MIT',runtime:'ollama',minFreeMemoryMb:1000};
const good={provider:'ollama',modelId:tag,realRuntime:true,passed:true,policyViolations:0,criticalFailures:0,totalCases:5,passedCases:5,accuracy:1,p95Ms:10,results:Array.from({length:5},()=>({ok:true,critical:true,policyViolation:false,runtimeMismatch:false}))};
const bad={...good,passed:false,criticalFailures:1,passedCases:4,accuracy:0.8,results:good.results.map((r,i)=>i===0?{...r,ok:false}:r)};
function fixture({report=good,installedDigest=digest,initiallyVerified=true}={}){
 const registry=new ModelRegistry({initialCatalog:[stable]});
 if(initiallyVerified)registry.acceptVerifiedModel(stable.id,{tag,digest,report:good});
 let manifests=0,pulls=0,benchmarks=0;
 const fetcher=async url=>{
  if(url.pathname==='/api/version')return Response.json({version:'0.40.8'});
  if(url.pathname==='/api/tags')return Response.json({models:[{name:tag,digest:installedDigest}]});
  if(url.pathname==='/api/pull')pulls++;
  return new Response('',{status:503});
 };
 const p=new LocalModelProvisioner({registry,endpoint:()=> 'http://127.0.0.1:11434/v1',memoryMb:()=>4000,diskMb:()=>10000,runtimeOwned:async()=>true,resolveManifest:async()=>{manifests++;throw Error('Offline');},benchmark:async()=>{benchmarks++;return report;},managedFetcher:fetcher});
 return {registry,p,counts:()=>({manifests,pulls,benchmarks})};
}
test('offline requalification uses only previously accepted digest with same catalog revision and local inventory',async()=>{
 const f=fixture();const r=await f.p.provision();
 assert.equal(r.state,'ready');assert.deepEqual(f.counts(),{manifests:0,pulls:0,benchmarks:1});
 const wrong=fixture({installedDigest:'b'.repeat(64)});
 assert.notEqual((await wrong.p.provision()).state,'ready');assert.equal(wrong.counts().benchmarks,0);
});
test('real failed benchmark revokes the exact prior qualification; transient mismatch does not',async()=>{
 const f=fixture({report:bad});const result=await f.p.provision();
 assert.equal(result.reason,'benchmark_failed');assert.equal(f.registry.getVerifiedModel(),null);assert.equal(f.registry.getActiveModelId(),null);
 const transient=fixture({report:{...bad,realRuntime:false}});
 await transient.p.provision();assert.equal(transient.registry.getVerifiedModel()?.digest,digest);
});
test('quality revocation cannot be undone by catalog rollback and requires passing requalification',()=>{
 const r=new ModelRegistry({initialCatalog:[stable,{...stable,id:'next',runtimeTags:['next:local'],canary:true}]});
 r.acceptVerifiedModel(stable.id,{tag,digest,report:good});
 const nextReport={...good,modelId:'next:local'};
 r.promoteCanary('next',{tag:'next:local',digest:'b'.repeat(64),report:nextReport});
 r.invalidateVerifiedModel(stable.id,{tag,digest,report:bad});
 assert.equal(r.getActiveModelId(),'next');
 r.rollbackCatalog();assert.equal(r.getVerifiedModel(),null);
 r.acceptVerifiedModel(stable.id,{tag,digest,report:good});assert.equal(r.getVerifiedModel()?.digest,digest);
});
test('registry refuses inconsistent aggregate accuracy even with no critical failures',()=>{
 const r=new ModelRegistry({initialCatalog:[stable]});
 const inconsistent={...good,results:good.results.map((x,i)=>i===0?{...x,ok:false,critical:false}:x)};
 assert.throws(()=>r.acceptVerifiedModel(stable.id,{tag,digest,report:inconsistent}),/Benchmark/);
 assert.equal(r.getVerifiedModel(),null);
});

test('duplicate runtime tags with contradictory digests cannot qualify a model',async()=>{
 const f=fixture();
 const previous=f.p.managedFetcher;
 f.p.managedFetcher=async(url,opts)=>url.pathname==='/api/tags'?Response.json({models:[{name:tag,digest},{name:tag,digest:'b'.repeat(64)}]}):previous(url,opts);
 assert.equal((await f.p.inventory()).available,false);
 assert.equal((await f.p.provision()).reason,'runtime_missing');
 assert.equal(f.counts().benchmarks,0);
});
test('revoked historical identity stays revoked across SQLite restart and rollback',async t=>{
 const {mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{Store}=await import('../src/store.js');
 const dir=mkdtempSync(join(tmpdir(),'desapega-model-requal-'));let store=new Store(dir);
 t.after(()=>{store?.close();rmSync(dir,{recursive:true,force:true});});
 const catalog=[stable,{...stable,id:'next',runtimeTags:['next:local'],canary:true}];
 let r=new ModelRegistry({store,initialCatalog:catalog});
 r.acceptVerifiedModel(stable.id,{tag,digest,report:good});
 r.promoteCanary('next',{tag:'next:local',digest:'b'.repeat(64),report:{...good,modelId:'next:local'}});
 assert.equal(r.invalidateVerifiedModel(stable.id,{tag,digest,report:bad}),true);
 store.close();store=new Store(dir);r=new ModelRegistry({store,initialCatalog:catalog});
 r.rollbackCatalog();assert.equal(r.getVerifiedModel(),null);assert.equal(r.getActiveModelId(),null);
});
