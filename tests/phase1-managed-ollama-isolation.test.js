import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {ManagedOllama} from '../src/runtime/ollama-runtime.js';
import {AiRouter,callOllamaNative} from '../src/ai/router.js';
import {createStagehandBroker} from '../src/automation/stagehand-broker.js';
import {VERIFIED_MANAGED_FETCH} from '../src/runtime/managed-http.js';

test('occupied default port uses only the free dedicated port and never kills foreign process',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-ollama-port-'));
 const bytes=Buffer.from('fixture archive'),release={version:'1.2.3',asset:'ollama-windows-amd64.zip',sha256:createHash('sha256').update(bytes).digest('hex'),maxBytes:100,minDiskBytes:100};
 let healthy=false,spawned=0,killed=0;
 const runtime=new ManagedOllama({dataDir:dir,release,platform:'win32',arch:'x64',alternatePort:11435,
  fetcher:async()=>new Response(bytes),extract:async(_,folder)=>fs.writeFileSync(path.join(folder,'ollama.exe'),'fixture'),
  probeRuntime:async port=>port===11434?'foreign':healthy?'fixture':null,
  isPortBusy:async port=>port===11434||healthy,isListenerOwnedBy:async(pid,port)=>pid===4242&&port===11435,
  spawnProcess:(_,__,opts)=>{spawned++;assert.equal(opts.env.OLLAMA_HOST,'127.0.0.1:11435');healthy=true;const child=new EventEmitter();child.pid=4242;child.kill=()=>{killed++;healthy=false;child.emit('exit');};return child;},
  freeDisk:()=>1000,sleep:async()=>{}});
 try{
  assert.equal((await runtime.prepare()).state,'runtime_consent_required');
  const status=await runtime.prepare({allowInstall:true});
  assert.equal(status.state,'ready');assert.equal(status.owned,true);assert.equal(status.endpoint,'http://127.0.0.1:11435/v1');
  assert.equal(spawned,1);assert.equal(await runtime.ownsEndpoint(),true);
  await assert.rejects(runtime.fetch('http://127.0.0.1:11434/api/chat',{method:'POST',body:'fixture'}),/endpoint_rejected/);
  await runtime.close();assert.equal(killed,1);
 }finally{await runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('alternate managed port requires connection-attested inference and broker uses only allowed origin',async()=>{
 await assert.rejects(callOllamaNative('http://127.0.0.1:11435/v1','fixture:local',[],1000),/gerenciado/);
 const router=new AiRouter({dataDir:'unused-fixture'});
 router.managedRuntime.port=11435;
 assert.equal(router.modelProvisioner.endpoint(),'http://127.0.0.1:11435/v1');
 let calls=0;
 const fetcher=async(input,init)=>{calls++;assert.equal(new URL(input).origin,'http://127.0.0.1:11435');return Response.json({model:'fixture:local',message:{content:'{"reference":"F1"}'}});};
 Object.defineProperty(fetcher,VERIFIED_MANAGED_FETCH,{value:true});
 const broker=await createStagehandBroker({endpoint:'http://127.0.0.1:11435',model:'fixture:local',owned:async()=>true,fetcher});
 try{
  const response=await fetch(broker.url+'/api/chat',{method:'POST',headers:{authorization:'Bearer '+broker.token,'content-type':'application/json'},body:JSON.stringify({model:'fixture:local',stream:false,messages:[{role:'user',content:'fixture'}],format:{type:'object'}})});
  assert.equal(response.status,200);assert.equal(calls,1);
 }finally{await broker.close();await router.closeManagedRuntime();}
 await assert.rejects(createStagehandBroker({endpoint:'http://127.0.0.1:1234',model:'fixture:local',owned:async()=>true,fetcher}),/Invalid managed endpoint/);
});

test('both ports occupied blocks install and never spawns or kills a process',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-ollama-both-'));
 let downloads=0,spawns=0;
 const runtime=new ManagedOllama({dataDir:dir,platform:'win32',arch:'x64',alternatePort:11435,
  probeRuntime:async()=>null,isPortBusy:async()=>true,
  fetcher:async()=>{downloads++;throw Error('must not download');},
  spawnProcess:()=>{spawns++;throw Error('must not spawn');}});
 try{
  assert.equal((await runtime.prepare({allowInstall:true})).state,'port_occupied');
  assert.equal(await runtime.ownsEndpoint(),false);assert.equal(downloads,0);assert.equal(spawns,0);
 }finally{await runtime.close();fs.rmSync(dir,{recursive:true,force:true});}
});
