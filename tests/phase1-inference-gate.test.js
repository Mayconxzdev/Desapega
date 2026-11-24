import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { InferenceGate } from '../src/ai/inference-gate.js';
import { AiRouter } from '../src/ai/router.js';

const memory=16*1024**3;
const listen=async t=>{
 let calls=0, active=0, peak=0;
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture-gguf'}]}));
  if(req.url!=='/v1/chat/completions'){res.statusCode=404;return res.end('{}');}
  calls++;active++;peak=Math.max(peak,active);
  await delay(50);active--;
  res.end(JSON.stringify({choices:[{message:{content:'fixture reply'}}]}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return {endpoint:'http://127.0.0.1:'+server.address().port+'/v1',calls:()=>calls,peak:()=>peak};
};
function routerFor(endpoint,enabled=true){
 const router=new AiRouter();
 router._loadConfig=()=>({preferredMode:'auto',cloudOptIn:false,keys:{},ollamaUrl:'http://127.0.0.1:1/v1',lmstudioUrl:'http://127.0.0.1:1/v1',llamaCppEnabled:enabled,llamaCppUrl:endpoint,llamaCppModel:'fixture-gguf'});
 return router;
}
test('gate bounds queue, times out a waiter and releases exactly once',async()=>{
 const gate=new InferenceGate({maxQueued:1}),first=await gate.acquire();
 const queued=gate.acquire(25);assert.equal(await gate.acquire(),null);assert.equal(await queued,null);
 const next=gate.acquire(500);first();first();const release=await next;
 assert.equal(gate.status().busy,true);release();assert.deepEqual(gate.status(),{busy:false,queued:0});
});
test('llama.cpp HTTP contract works only when enabled, reports local model and serializes requests',async t=>{
 const fixture=await listen(t),router=routerFor(fixture.endpoint);
 const messages=[{role:'user',content:'fixture'}];
 const results=await Promise.all([router.chat(messages,{totalRamBytes:memory}),router.chat(messages,{totalRamBytes:memory})]);
 for(const r of results){assert.equal(r.provider,'llamacpp');assert.equal(r.model,'fixture-gguf');assert.equal(r.text,'fixture reply');}
 assert.equal(fixture.peak(),1);assert.equal(fixture.calls(),2);
 const status=await router.getStatus({totalRamBytes:memory});assert.equal(status.local.llamacpp.available,true);assert.equal(status.activeProvider,'llamacpp');
 const disabled=routerFor(fixture.endpoint,false);assert.equal((await disabled.chat(messages,{totalRamBytes:memory})).provider,'deterministic');assert.equal(fixture.calls(),2);
});
test('inference overload does not start another runtime call or bypass consent',async t=>{
 const fixture=await listen(t),router=routerFor(fixture.endpoint),permit=await router.inferenceGate.acquire();
 const result=await router.chat([{role:'user',content:'fixture'}],{totalRamBytes:memory,queueWaitMs:0});
 assert.equal(result.provider,'deterministic');assert.equal(result.reason,'inference_busy');assert.equal(fixture.calls(),0);permit();
});
test('llama.cpp configuration rejects non-loopback endpoints',()=>{
 const settings=new Map(),router=new AiRouter({store:{getSetting:(k,d)=>settings.get(k)??d,setSetting:(k,v)=>settings.set(k,v)}});
 assert.throws(()=>router.configure({models:{llamaCppUrl:'https://example.com/v1'}}),/endpoint local/);
 assert.throws(()=>router.configure({preferredMode:'invalid'}),/Modo de IA inválido/);
});
