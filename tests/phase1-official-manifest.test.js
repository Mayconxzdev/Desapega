import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveOfficialManifest } from '../src/ai/official-manifest.js';
import { LocalModelProvisioner } from '../src/ai/model-provisioner.js';
const body=JSON.stringify({schemaVersion:2,config:{digest:'sha256:'+'a'.repeat(64),size:50},layers:[{digest:'sha256:'+'b'.repeat(64),size:1000,mediaType:'application/vnd.ollama.image.model'}]});
const digest=createHash('sha256').update(body).digest('hex');
test('official manifest uses fixed TLS origin, exact bytes and bounded local model metadata',async()=>{
 const result=await resolveOfficialManifest('small:local',{fetcher:async(url,options)=>{
   assert.equal(url,'https://registry.ollama.ai/v2/library/small/manifests/local');assert.equal(options.redirect,'error');
   return new Response(body,{headers:{'docker-content-digest':'sha256:'+digest}});
 }});
 assert.equal(result.digest,digest);assert.equal(result.sizeBytes,1050);
});
test('registry rejects invalid tags, mismatched digests and oversized manifests',async()=>{
 const never=()=>assert.fail('unexpected fetch');
 await assert.rejects(resolveOfficialManifest('example.com/x:cloud',{fetcher:never}));
 await assert.rejects(resolveOfficialManifest('small:local',{fetcher:()=>new Response(body,{headers:{'docker-content-digest':'sha256:'+'c'.repeat(64)}})}),/Digest/);
 await assert.rejects(resolveOfficialManifest('small:local',{fetcher:()=>new Response('x'.repeat(300000))}),/limite/);
});
test('model activation verifies official manifest and rejects vision model without vision evidence',async()=>{
 let activated=false, lookups=0, installed=false;
 const registry={getCatalog:()=>[{id:'small',supportsVision:true,minFreeMemoryMb:1000,runtimeTags:['small:local']}],hasActiveSwapLocks:()=>false,setActiveModel:()=>{activated=true;}};
 const runtimeFetch=async(url)=>{
  if(url.pathname==='/api/version')return Response.json({version:'test'});
  if(url.pathname==='/api/tags')return Response.json({models:installed?[{name:'small:local',digest}]:[]});
  if(url.pathname==='/api/pull'){installed=true;return Response.json({status:'success'});}
  return new Response('',{status:404});
 };
 const p=new LocalModelProvisioner({registry,endpoint:()=> 'http://127.0.0.1:11434',memoryMb:()=>4000,diskMb:()=>10000,runtimeOwned:async()=>true,resolveManifest:async tag=>{lookups++;return {tag,digest,sizeBytes:1000};},benchmark:async()=>({passed:true,realRuntime:true,modelId:'small:local',policyViolations:0,visionPassed:false}),managedFetcher:runtimeFetch,fetcher:runtimeFetch});
 assert.equal((await p.provision()).reason,'no_compatible_pinned_model');assert.equal(lookups,0);
 assert.equal((await p.provision({allowDownload:true,requireVision:true})).reason,'benchmark_failed');assert.equal(activated,false);
 assert.equal((await p.provision({allowDownload:true})).state,'ready');assert.equal(activated,true);
});
