import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalModelProvisioner } from '../src/ai/model-provisioner.js';
const digest='a'.repeat(64);
function fixture({models=[],failManifest=[],failBench=[],failPull=false}={}){
 let installed=[...models],activated=null,pulls=[],benchmarks=[],lookups=[];
 const settings=new Map();
 const registry={getCatalog:()=>[{id:'small',minFreeMemoryMb:1000,runtimeTags:['small:missing','small:ok','small:alt']}],hasActiveSwapLocks:()=>false,setActiveModel:id=>{activated=id;}};
 const runtimeFetch=async(url,opts)=>{
  if(url.pathname==='/api/version')return Response.json({version:'test'});
  if(url.pathname==='/api/tags')return Response.json({models:installed.map(name=>({name,digest}))});
  if(url.pathname==='/api/pull'){const tag=JSON.parse(opts.body).model;pulls.push(tag);if(failPull)return new Response('',{status:503});installed.push(tag);return Response.json({status:'success'});}
  return new Response('',{status:404});
 };
 const p=new LocalModelProvisioner({registry,store:{setSetting:(k,v)=>settings.set(k,v),getSetting:(k,d)=>settings.get(k)??d},endpoint:()=> 'http://127.0.0.1:11434',memoryMb:()=>4000,diskMb:()=>10000,runtimeOwned:async()=>true,resolveManifest:async tag=>{lookups.push(tag);if(failManifest.includes(tag))throw Error('missing');return {tag,digest,sizeBytes:1000};},benchmark:async({modelId})=>{benchmarks.push(modelId);return {passed:!failBench.includes(modelId),realRuntime:true,modelId,policyViolations:0,accuracy:1,p95Ms:10};},managedFetcher:runtimeFetch,fetcher:runtimeFetch});
 return {p,pulls,benchmarks,lookups,settings,activated:()=>activated};
}
test('installed model is preferred and failing benchmark falls back to another installed variant',async()=>{
 const f=fixture({models:['small:ok','small:alt'],failBench:['small:ok']});
 const r=await f.p.provision({allowDownload:true});assert.equal(r.state,'ready');assert.equal(r.tag,'small:alt');assert.equal(f.activated(),'small');assert.deepEqual(f.pulls,[]);assert.deepEqual(f.benchmarks,['small:ok','small:alt']);assert.equal(f.settings.get('ai.provision.verified').tag,'small:alt');
});
test('missing official manifest falls back before download, and at most one download is attempted',async()=>{
 const f=fixture({failManifest:['small:missing'],failBench:['small:ok']});
 const r=await f.p.provision({allowDownload:true});assert.equal(r.state,'blocked');assert.equal(r.reason,'benchmark_failed');assert.deepEqual(f.pulls,['small:ok']);assert.equal(f.activated(),null);
 const g=fixture({failManifest:['small:missing'],failPull:true});const failed=await g.p.provision({allowDownload:true});assert.equal(failed.state,'failed');assert.equal(failed.reason,'download_failed');assert.deepEqual(g.pulls,['small:ok']);
});

test('installed unpinned tag is verified against official metadata without model download consent',async()=>{
 const f=fixture({models:['small:ok']});
 const r=await f.p.provision({allowDownload:false});
 assert.equal(r.state,'ready');assert.equal(r.tag,'small:ok');assert.deepEqual(f.pulls,[]);assert.deepEqual(f.lookups,['small:ok']);assert.deepEqual(f.benchmarks,['small:ok']);
});
test('absent unpinned models do not contact registry or pull without consent',async()=>{
 const f=fixture();const r=await f.p.provision();
 assert.equal(r.reason,'download_consent_required');assert.deepEqual(f.lookups,[]);assert.deepEqual(f.pulls,[]);assert.deepEqual(f.benchmarks,[]);
});
test('installed model quality failure is not obscured by absent fallback or unavailable registry metadata',async()=>{
 const f=fixture({models:['small:ok'],failBench:['small:ok'],failManifest:['small:missing','small:alt']});
 const r=await f.p.provision();
 assert.equal(r.reason,'benchmark_failed');assert.deepEqual(f.lookups,['small:ok']);assert.deepEqual(f.pulls,[]);assert.equal(f.activated(),null);
});
