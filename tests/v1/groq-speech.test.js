import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Store} from '../../src/store.js';
import {GroqSpeechGateway} from '../../src/ai/groq-speech.js';

const apiKey='gsk_'+('x'.repeat(40));
function fixture(t){
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-groq-stt-'));
 const store=new Store(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});});
 let requests=[],time=Date.now(),status=200;
 const fetcher=async(url,options)=>{
  requests.push({url,options});
  if(url.endsWith('/models'))return Response.json({data:[{id:'whisper-large-v3-turbo'}]});
  if(status!==200)return new Response('{}',{status});
  assert.equal(options.body instanceof FormData,true);
  assert.equal(options.body.get('model'),'whisper-large-v3-turbo');
  assert.equal(options.body.get('language'),'pt');
  assert.equal(options.body.get('response_format'),'json');
  assert.equal(options.body.get('file').name,'voice.ogg');
  assert.equal(options.headers.Authorization,'Bearer '+apiKey);
  return Response.json({text:'Vendo Galaxy S23 por mil e oitocentos reais.'});
 };
 const gateway=new GroqSpeechGateway({store,dataDir:dir,fetcher,clock:()=>time});
 return {store,gateway,requests,setStatus:s=>status=s,advance:n=>time+=n};
}
const bytes=Buffer.alloc(512,17);
test('speech remains off without explicit consent and Free-plan attestation',async t=>{
 const f=fixture(t);
 assert.equal(f.gateway.status().configured,false);
 assert.equal(f.gateway.status().freePlanVerified,false);
 assert.equal((await f.gateway.connect({apiKey,consent:true,freePlanAttested:false})).state,'consent_required');
 assert.equal((await f.gateway.connect({apiKey:'bad',consent:true,freePlanAttested:true})).state,'invalid_key');
 assert.equal(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:10}),null);
 assert.equal(f.requests.length,0);
});
test('Groq key encrypted at rest, model verified and bounded voice payload sent in Portuguese',async t=>{
 const f=fixture(t);
 assert.equal((await f.gateway.connect({apiKey,consent:true,freePlanAttested:true})).state,'connected');
 assert.equal(f.gateway.status().configured,true);
 assert.equal(f.gateway.status().freePlanVerified,false);
 assert.notEqual(f.store.getSetting('ai.groq.speech.key'),apiKey);
 assert.ok(!JSON.stringify(f.gateway.status()).includes(apiKey));
 const text=await f.gateway.transcribe({bytes,mime:'audio/ogg; codecs=opus',durationSec:12});
 assert.match(text,/Galaxy S23/);
 assert.equal(f.gateway.status().dailyRequests,1);
 assert.equal(f.gateway.status().dailySeconds,12);
 assert.equal(f.requests.length,2);
 assert.equal(f.gateway.disconnect().state,'disconnected');
 assert.equal(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:12}),null);
});
test('STT rejects oversized, ambiguous, untrusted or too long audio before network',async t=>{
 const f=fixture(t);await f.gateway.connect({apiKey,consent:true,freePlanAttested:true});
 for(const v of [
  {bytes:Buffer.alloc(9*1024*1024),mime:'audio/ogg',durationSec:10},
  {bytes:Buffer.alloc(10),mime:'audio/ogg',durationSec:2},
  {bytes,mime:'application/pdf',durationSec:10},
  {bytes,mime:'audio/ogg',durationSec:91},
  {bytes,mime:'audio/ogg',durationSec:null},
 ])assert.equal(await f.gateway.transcribe(v),null);
 assert.equal(f.requests.length,1);
 assert.equal(f.gateway.status().dailyRequests,0);
});
test('daily budget and 429 fail closed with no paid fallback',async t=>{
 const f=fixture(t);await f.gateway.connect({apiKey,consent:true,freePlanAttested:true});
 for(let i=0;i<20;i++)assert.ok(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:1}));
 assert.equal(f.gateway.status().dailyRequests,20);
 assert.equal(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:1}),null);
 assert.equal(f.requests.length,21);
 f.advance(24*60*60*1000);
 f.setStatus(429);
 assert.equal(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:1}),null);
 assert.ok(f.gateway.status().disabledUntil>0);
 assert.equal(await f.gateway.transcribe({bytes,mime:'audio/ogg',durationSec:1}),null);
});
