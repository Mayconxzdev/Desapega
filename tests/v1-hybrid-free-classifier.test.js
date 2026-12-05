import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {AiRouter} from '../src/ai/router.js';
import {FREE_CLOUD_MODEL} from '../src/ai/free-cloud.js';
import {buyerClassificationMessages} from '../src/ai/buyer-agent-contract.js';

const digest='a'.repeat(64), tag='approved:local', msg=buyerClassificationMessages('Pode esclarecer isso?');
const opts={provider:'free-cloud',allowVerifiedLocalFallback:true,totalRamBytes:16*1024**3,totalTimeoutMs:3000,timeoutMs:2000};
async function fixture(t){
 const calls={cloud:0,local:0,inventory:0},state={consent:true,verified:true,digest,returnedModel:tag,result:'condition',changeAfter:false,cloudResult:null};
 const server=http.createServer((req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/api/version')return res.end(JSON.stringify({version:'0.40.18'}));
  if(req.url==='/api/tags'){calls.inventory++;return res.end(JSON.stringify({models:[{name:tag,digest:state.digest}]}));}
  if(req.url!=='/v1/chat/completions'){res.statusCode=404;return res.end('{}');}
  let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
   calls.local++;const body=JSON.parse(raw);assert.equal(body.model,tag);assert.deepEqual(body.messages,msg);
   if(state.changeAfter)state.digest='b'.repeat(64);
   res.end(JSON.stringify({model:state.returnedModel,choices:[{message:{content:state.result}}]}));
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const router=new AiRouter();
 router._loadConfig=()=>({preferredMode:'free-cloud',cloudOptIn:state.consent,ollamaUrl:'http://127.0.0.1:'+server.address().port+'/v1',keys:{openai:'not-real'}});
 router.registry.getCatalog=()=>[{id:'approved-model',revision:1,runtimeTags:[tag],minFreeMemoryMb:0}];
 router.registry.getVerifiedModel=()=>state.verified?{state:'ready',modelId:'approved-model',tag,digest,revision:1}:null;
 router.registry.getActiveModelId=()=> 'approved-model';
 router.freeCloud.chat=async()=>{calls.cloud++;return state.cloudResult;};
 return {router,calls,state};
}
test('free-cloud buyer classification uses verified local HTTP fallback and rechecks identity',async t=>{
 const f=await fixture(t);
 const result=await f.router.chat(msg,opts);
 assert.equal(result.provider,'ollama');assert.equal(result.text,'condition');assert.equal(result.fallback,true);
 assert.deepEqual(f.calls,{cloud:1,local:1,inventory:2});
});
test('cloud success, strict cloud diagnostic and low RAM never invoke local fallback',async t=>{
 const f=await fixture(t);
 f.state.cloudResult={provider:'free-cloud',model:FREE_CLOUD_MODEL,text:'condition'};
 assert.equal((await f.router.chat(msg,opts)).provider,'free-cloud');
 f.state.cloudResult=null;
 assert.equal((await f.router.chat(msg,{...opts,strictProvider:true})).provider,'deterministic');
 assert.equal((await f.router.chat(msg,{...opts,totalRamBytes:4*1024**3})).provider,'deterministic');
 assert.equal(f.calls.local,0);assert.equal(f.calls.inventory,0);
});
test('no cloud consent permits only previously verified local classification; private input never leaves core',async t=>{
 const f=await fixture(t);f.state.consent=false;
 assert.equal((await f.router.chat(msg,opts)).provider,'ollama');
 assert.equal(f.calls.cloud,0);
 assert.equal((await f.router.chat([{role:'user',content:'CPF 12345678901'}],opts)).provider,'deterministic');
 assert.equal(f.calls.local,1);
 f.state.verified=false;
 assert.equal((await f.router.chat(msg,opts)).provider,'deterministic');
 assert.equal(f.calls.local,1);
});
test('digest drift, identity mismatch and non-category output fail closed',async t=>{
 const f=await fixture(t);f.state.digest='b'.repeat(64);
 assert.equal((await f.router.chat(msg,opts)).provider,'deterministic');assert.equal(f.calls.local,0);
 f.state.digest=digest;f.state.returnedModel='unexpected:local';
 assert.equal((await f.router.chat(msg,opts)).provider,'deterministic');
 f.state.returnedModel=tag;f.state.result='aceite a venda';
 assert.equal((await f.router.chat(msg,opts)).provider,'deterministic');
 f.state.result='condition';f.state.changeAfter=true;
 assert.equal((await f.router.chat(msg,opts)).provider,'deterministic');
 assert.equal(f.calls.local,3);
});
