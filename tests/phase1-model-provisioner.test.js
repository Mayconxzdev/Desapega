import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { LocalModelProvisioner } from '../src/ai/model-provisioner.js';

const digest='a'.repeat(64);
async function fixture(t,{installed=false,wrong=false,changed=false,passed=true,pinned=true,locked=false,version='fixture',minOllamaVersion,pullError=null,runtimeOwned=async()=>true}={}) {
  let pulls=0, tags=0, benchmarks=0, activated=null;
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/api/version')return res.end(JSON.stringify({version}));
    if(req.url==='/api/tags'){
      tags++;
      return res.end(JSON.stringify({models:installed?[{name:'small:local',digest:wrong||(changed&&tags>2)?'b'.repeat(64):digest,size:1000}]:[]}));
    }
    if(req.url==='/api/pull'&&req.method==='POST'){
      let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
        assert.deepEqual(JSON.parse(raw),{model:'small:local',stream:true}); pulls++;if(pullError){res.statusCode=pullError.status;res.end(JSON.stringify({error:pullError.error}));return;}installed=true;res.end(JSON.stringify({status:'success'}));
      });return;
    }
    res.statusCode=404;res.end('{}');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const registry={getCatalog:()=>[{id:'small',runtimeTags:['small:local'],runtimeDigests:pinned?{'small:local':digest}:{},minFreeMemoryMb:1000,...(minOllamaVersion?{minOllamaVersion}:{})}],hasActiveSwapLocks:()=>locked,setActiveModel:id=>{activated=id;}};
  const instance=new LocalModelProvisioner({registry,endpoint:()=>`http://127.0.0.1:${server.address().port}/v1`,memoryMb:()=>4000,diskMb:()=>10000,runtimeOwned,benchmark:async()=>{benchmarks++;return {passed,realRuntime:true,modelId:'small:local',policyViolations:0,accuracy:1,p95Ms:100};}});
  return {instance,pulls:()=>pulls,tags:()=>tags,benchmarks:()=>benchmarks,activated:()=>activated};
}
test('provisioner requires explicit download consent and activates only verified benchmarked model',async t=>{
  const f=await fixture(t);
  assert.equal((await f.instance.provision()).reason,'download_consent_required');assert.equal(f.pulls(),0);
  const result=await f.instance.provision({allowDownload:true});assert.equal(result.state,'ready');assert.equal(f.pulls(),1);assert.equal(f.activated(),'small');
});
test('unpinned catalog entry cannot download',async t=>{
  const f=await fixture(t,{pinned:false});assert.equal((await f.instance.provision({allowDownload:true})).reason,'no_compatible_pinned_model');assert.equal(f.pulls(),0);
});
test('mismatched digest fails closed without activation',async t=>{
  const f=await fixture(t,{installed:true,wrong:true});assert.equal((await f.instance.provision()).reason,'digest_mismatch');assert.equal(f.activated(),null);
});
test('failed benchmark and active negotiation prevent activation',async t=>{
  const bad=await fixture(t,{installed:true,passed:false});assert.equal((await bad.instance.provision()).reason,'benchmark_failed');
  const locked=await fixture(t,{installed:true,locked:true});assert.equal((await locked.instance.provision()).reason,'active_negotiation');assert.equal(locked.activated(),null);
});
test('digest changing after download cannot activate',async t=>{
  const f=await fixture(t,{changed:true});assert.equal((await f.instance.provision({allowDownload:true})).reason,'digest_changed');assert.equal(f.activated(),null);
});
test('remote endpoint is not contacted',async()=>{
  const instance=new LocalModelProvisioner({endpoint:()=> 'https://example.com',fetcher:()=>assert.fail('must not fetch')});assert.equal((await instance.inventory()).available,false);
});

test('provisioner refuses an unowned runtime before inventory',async t=>{
  const f=await fixture(t,{runtimeOwned:async()=>false});
  const result=await f.instance.provision({allowDownload:true});
  assert.equal(result.state,'blocked');assert.equal(result.reason,'external_runtime_unowned');
  assert.equal(f.tags(),0);assert.equal(f.pulls(),0);assert.equal(f.benchmarks(),0);
});

test('default Ollama port never falls back to an unverified fetch transport',async()=>{
  let fetchCalls=0;
  const registry={getCatalog:()=>[{id:'small',runtimeTags:['small:local'],runtimeDigests:{'small:local':digest},minFreeMemoryMb:1000}],hasActiveSwapLocks:()=>false,setActiveModel:()=>{}};
  const instance=new LocalModelProvisioner({registry,endpoint:()=> 'http://127.0.0.1:11434/v1',runtimeOwned:async()=>true,memoryMb:()=>4000,diskMb:()=>10000,fetcher:async()=>{fetchCalls++;throw Error('unverified transport must not be called');}});
  const result=await instance.provision({allowDownload:true});
  assert.equal(result.reason,'runtime_missing');
  assert.equal(fetchCalls,0);
});

test('default Ollama inventory and pull use only the injected connection-attested fetcher',async()=>{
  let installed=false,fallbackCalls=0;const requests=[];
  const registry={getCatalog:()=>[{id:'small',runtimeTags:['small:local'],runtimeDigests:{'small:local':digest},minFreeMemoryMb:1000}],hasActiveSwapLocks:()=>false,setActiveModel:()=>{}};
  const managedFetcher=async(url,options={})=>{
    requests.push({path:url.pathname,method:options.method||'GET'});
    if(url.pathname==='/api/version')return Response.json({version:'fixture'});
    if(url.pathname==='/api/tags')return Response.json({models:installed?[{name:'small:local',digest}]:[]});
    if(url.pathname==='/api/pull'){installed=true;return Response.json({status:'success'});}
    return new Response('',{status:404});
  };
  const instance=new LocalModelProvisioner({registry,endpoint:()=> 'http://127.0.0.1:11434/v1',managedFetcher,fetcher:async()=>{fallbackCalls++;throw Error('unverified fetch must not be used');},runtimeOwned:async()=>true,memoryMb:()=>4000,diskMb:()=>10000,benchmark:async()=>({passed:true,realRuntime:true,modelId:'small:local',policyViolations:0,accuracy:1,p95Ms:100})});
  const result=await instance.provision({allowDownload:true});
  assert.equal(result.state,'ready');assert.equal(fallbackCalls,0);
  assert.ok(requests.some(request=>request.path==='/api/pull'&&request.method==='POST'));
  assert.ok(requests.filter(request=>request.path==='/api/tags').length>=2);
});

test('provisioner rechecks ownership immediately before pulling a model',async t=>{
  let checks=0;const f=await fixture(t,{runtimeOwned:async()=>++checks===1});
  const result=await f.instance.provision({allowDownload:true});
  assert.equal(result.state,'blocked');assert.equal(result.reason,'external_runtime_unowned');
  assert.equal(checks,2);assert.equal(f.pulls(),0);assert.equal(f.activated(),null);
});

test('provisioner does not benchmark or activate after ownership changes',async t=>{
  let checks=0;const f=await fixture(t,{installed:true,runtimeOwned:async()=>++checks<3});
  const result=await f.instance.provision();
  assert.equal(result.state,'blocked');assert.equal(result.reason,'external_runtime_unowned');
  assert.equal(checks,3);assert.equal(f.benchmarks(),1);assert.equal(f.activated(),null);
});

test('known minimum runtime blocks incompatible model before pull or benchmark',async t=>{
 const old=await fixture(t,{version:'0.40.8',minOllamaVersion:'0.40.13'});
 const result=await old.instance.provision({allowDownload:true});
 assert.equal(result.reason,'runtime_upgrade_required');assert.equal(old.pulls(),0);assert.equal(old.benchmarks(),0);
 const unknown=await fixture(t,{version:'not-semver',minOllamaVersion:'0.40.13'});
 assert.equal((await unknown.instance.provision({allowDownload:true})).reason,'runtime_version_unverified');assert.equal(unknown.pulls(),0);
 const current=await fixture(t,{version:'0.40.18',minOllamaVersion:'0.40.13'});
 assert.equal((await current.instance.provision({allowDownload:true})).state,'ready');assert.equal(current.pulls(),1);
});
test('upstream 412 reported through Ollama 500 becomes typed upgrade requirement without leaking body',async t=>{
 const f=await fixture(t,{pullError:{status:500,error:'pull model manifest: 412: The model you are attempting to pull requires a newer version of Ollama. private-fixture'}});
 const result=await f.instance.provision({allowDownload:true});
 assert.equal(result.state,'blocked');assert.equal(result.reason,'runtime_upgrade_required');assert.equal(f.pulls(),1);assert.equal(f.benchmarks(),0);
 assert.doesNotMatch(JSON.stringify(result),/private-fixture/);
});
