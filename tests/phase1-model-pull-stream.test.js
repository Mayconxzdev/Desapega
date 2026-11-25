import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { LocalModelProvisioner } from '../src/ai/model-provisioner.js';
import { createVerifiedLoopbackFetch } from '../src/runtime/managed-http.js';

test('bounded attested pull consumes split NDJSON progress beyond 64 KiB without exposing raw messages',async t=>{
 const digest='a'.repeat(64);let installed=false,pulls=0,benchmarks=0,seen=null,instance;
 const server=http.createServer((req,res)=>{
  if(req.url==='/api/version')return res.end('{"version":"0.40.18"}');
  if(req.url==='/api/tags')return res.end(JSON.stringify({models:installed?[{name:'small:local',digest}]:[]}));
  if(req.url!=='/api/pull'){res.statusCode=404;return res.end('{}');}
  let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
   pulls++;assert.deepEqual(JSON.parse(raw),{model:'small:local',stream:true});
   res.writeHead(200,{'content-type':'application/x-ndjson'});
   const row=n=>JSON.stringify({status:'pulling private-fixture',digest:'sha256:'+digest,total:1000,completed:n})+'\n';
   res.write(row(1).slice(0,17));res.write(row(1).slice(17));for(let i=2;i<900;i++)res.write(row(i));
   setTimeout(()=>{seen=instance.status().progress;installed=true;res.end(row(1000)+'{"status":"success"}\n');},100);
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
 const port=server.address().port,fetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:()=>true,verifyConnection:async()=>true});
 const registry={getCatalog:()=>[{id:'small',runtimeTags:['small:local'],runtimeDigests:{'small:local':digest},minFreeMemoryMb:100}],hasActiveSwapLocks:()=>false,setActiveModel:()=>{}};
 instance=new LocalModelProvisioner({registry,endpoint:()=>`http://127.0.0.1:${port}/v1`,fetcher,runtimeOwned:async()=>true,memoryMb:()=>1000,diskMb:()=>1000,benchmark:async()=>{benchmarks++;return {passed:true,realRuntime:true,modelId:'small:local',policyViolations:0,accuracy:1,p95Ms:100};}});
 const result=await instance.provision({allowDownload:true});
 assert.equal(result.state,'ready');assert.equal(pulls,1);assert.equal(benchmarks,1);
 assert.equal(seen.phase,'downloading');assert.equal(seen.completed,899);assert.equal(seen.total,1000);
 assert.doesNotMatch(JSON.stringify(seen),/private-fixture|sha256/);assert.equal(instance.status().progress,null);
});

test('pull parser rejects incomplete, invalid, oversized and post-success streams',async()=>{
 const {readModelPull}=await import('../src/ai/model-pull.js');
 for(const body of [
  '{"status":"pulling manifest"}\n',
  '{"status":"pulling manifest"}\n{not-json}\n',
  '{"status":"'+('x'.repeat(70000))+'"}\n',
  '{"status":"success"}\n{"status":"pulling manifest"}\n',
  '{"error":"private fixture error"}\n'
 ])await assert.rejects(readModelPull(new Response(body)));
 const progress=[];
 await readModelPull(new Response('{"status":"pulling layer","total":10,"completed":999}\n{"status":"success"}'),p=>progress.push(p));
 assert.deepEqual(progress,[{phase:'downloading'},{phase:'verifying'}]);
 await assert.rejects(readModelPull(new Response('{"error":"pull model manifest: 412: requires a newer version of Ollama"}')),e=>e.code==='runtime_upgrade_required');
});
test('abort and reader cancellation close the owned stream without success',async t=>{
 let requests=0,closes=0;
 const server=http.createServer((req,res)=>{requests++;req.resume();res.writeHead(200,{'content-type':'application/x-ndjson'});res.write('{"status":"pulling manifest"}\n');const tick=setInterval(()=>res.write('{"status":"working"}\n'),20);res.once('close',()=>{clearInterval(tick);closes++;});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});
 const port=server.address().port,fetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:()=>true,verifyConnection:async()=>true});
 const ac=new AbortController();
 const response=await fetcher('http://127.0.0.1:'+port+'/api/pull',{method:'POST',body:'{"model":"small:local","stream":true}',streamResponse:true,signal:ac.signal});
 const reader=response.body.getReader();assert.equal((await reader.read()).done,false);ac.abort();await assert.rejects(reader.read());
 const response2=await fetcher('http://127.0.0.1:'+port+'/api/pull',{method:'POST',body:'{"model":"small:local","stream":true}',streamResponse:true});
 const reader2=response2.body.getReader();assert.equal((await reader2.read()).done,false);await reader2.cancel();
 for(let i=0;i<50&&closes<2;i++)await new Promise(r=>setTimeout(r,20));
 assert.equal(requests,2);assert.equal(closes,2);
});
