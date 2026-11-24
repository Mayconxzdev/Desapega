import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { LocalModelProvisioner } from '../src/ai/model-provisioner.js';

const digest='a'.repeat(64);
async function fixture(t,{installed=false,wrong=false,changed=false,passed=true,pinned=true,locked=false,runtimeOwned=async()=>true}={}) {
  let pulls=0, tags=0, benchmarks=0, activated=null;
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/api/version')return res.end(JSON.stringify({version:'fixture'}));
    if(req.url==='/api/tags'){
      tags++;
      return res.end(JSON.stringify({models:installed?[{name:'small:local',digest:wrong||(changed&&tags>2)?'b'.repeat(64):digest,size:1000}]:[]}));
    }
    if(req.url==='/api/pull'&&req.method==='POST'){
      let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
        assert.deepEqual(JSON.parse(raw),{model:'small:local',stream:false}); pulls++;installed=true;res.end(JSON.stringify({status:'success'}));
      });return;
    }
    res.statusCode=404;res.end('{}');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>new Promise(r=>server.close(r)));
  const registry={getCatalog:()=>[{id:'small',runtimeTags:['small:local'],runtimeDigests:pinned?{'small:local':digest}:{},minFreeMemoryMb:1000}],hasActiveSwapLocks:()=>locked,setActiveModel:id=>{activated=id;}};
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
