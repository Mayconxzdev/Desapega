import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AiRouter} from '../src/ai/router.js';
import {Store} from '../src/store.js';
import {buyerClassificationMessages} from '../src/ai/buyer-agent-contract.js';

const accountId='a'.repeat(32);
const cloudflareKey='c'.repeat(40);
const groqKey='gsk_'+'g'.repeat(32);
const cloudflareBase='https://api.cloudflare.com/client/v4/accounts/'+accountId;
const workersFree={state:'Provisioned',price:0,rate_plan:{public_name:'Workers Free'}};
const workersPaid={state:'Paid',price:5,rate_plan:{public_name:'Workers Paid'}};
const json=body=>({ok:true,json:async()=>body});
const subs=(result,info)=>json({success:true,result,result_info:info});

function fixture(t,fetcher){
  const directory=mkdtempSync(join(tmpdir(),'desapega-cloud-plans-'));
  const store=new Store(directory,{memory:true});
  const router=new AiRouter({store});
  t.after(()=>{store.close();rmSync(directory,{recursive:true,force:true});});
  router.freeCloud.fetcher=fetcher;
  router.commercialGateway.fetcher=async()=>assert.fail('Workers AI must not contact OpenRouter');
  return router;
}

test('Cloudflare infers only after a free subscription check immediately before dispatch',async t=>{
  const requests=[];
  const router=fixture(t,async (url,request)=>{
    assert.equal(request.redirect,'error');
    assert.equal(request.headers.Authorization,'Bearer '+cloudflareKey);
    requests.push([request.method,url]);
    if(request.method==='GET')return subs([workersFree]);
    assert.equal(url,cloudflareBase+'/ai/v1/chat/completions');
    const body=JSON.parse(request.body);
    assert.equal(body.model,'@cf/openai/gpt-oss-20b');
    assert.deepEqual(body.messages[1],{role:'user',content:'posso pagar dinheiro'});
    assert.equal(body.max_tokens,220);
    return json({model:body.model,choices:[{message:{content:'payment'}}]});
  });
  assert.equal((await router.connectFreeCloud(cloudflareKey,{provider:'cloudflare',accountId})).state,'eligible');
  const input=buyerClassificationMessages('Oi, sou Maria. Posso pagar em dinheiro R$ 1200?');
  const result=await router.chat(input,{commercialModel:'desapega-triage'});
  assert.equal(result.cloudProvider,'cloudflare');
  assert.equal(result.text,'payment');
  assert.deepEqual(requests,[['GET',cloudflareBase+'/subscriptions'],['GET',cloudflareBase+'/subscriptions'],['POST',cloudflareBase+'/ai/v1/chat/completions']]);
  const status=(await router.getStatus({skipProbes:true})).freeCloud;
  assert.equal(status.providers.length,3);
  assert.equal(status.provider,'cloudflare');
  assert.match(JSON.stringify(status),/gpt-oss-20b/);
  assert.ok(!JSON.stringify(status).includes(cloudflareKey));
  assert.ok(!JSON.stringify(status).includes(accountId));
});

test('missing, paid, ambiguous, or partial Workers subscription fails closed',async t=>{
  let reply=subs([]);
  let getCount=0;
  const router=fixture(t,async (_,request)=>{
    assert.equal(request.method,'GET');
    getCount++;
    return reply;
  });
  const connect=()=>router.connectFreeCloud(cloudflareKey,{provider:'cloudflare',accountId});
  assert.equal((await router.connectFreeCloud(cloudflareKey,{provider:'cloudflare',accountId:'../billing'})).state,'invalid_account');
  assert.equal(getCount,0);
  assert.equal((await connect()).state,'free_plan_unverified');
  reply=subs([workersFree],{total_count:2});
  assert.equal((await connect()).state,'free_plan_unverified');
  reply=subs([workersFree,workersPaid]);
  assert.equal((await connect()).state,'free_plan_unverified');
  reply=subs([workersPaid]);
  assert.equal((await connect()).state,'ineligible_account');
  reply=subs([workersFree]);
  assert.equal((await connect()).state,'eligible');
  reply=subs([workersPaid]);
  const result=await router.chat(buyerClassificationMessages('Ainda tem?'),{commercialModel:'desapega-triage'});
  assert.equal(result.provider,'deterministic');
  assert.equal(router.freeCloud.status().health.state,'ineligible_account');
  assert.equal(router.freeCloud.status().dailyRequests,0);
});

test('Groq checks the model without using chat before its free tier can be verified',async t=>{
  let calls=0;
  const router=fixture(t,async (url,request)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/models');
    assert.equal(request.method,'GET');
    calls++;
    return json({data:[{id:'openai/gpt-oss-20b',active:true}]});
  });
  assert.equal((await router.connectFreeCloud(groqKey,{provider:'groq'})).state,'stored_pending_verification');
  assert.equal(router.freeCloud.status().configured,false);
  assert.deepEqual(router.freeCloud.status().pendingProviders,['groq']);
  assert.equal(router.store.getSetting('ai.freeCloud.groq.pending')===groqKey,false,'Nunca persistir chave em claro.');
  assert.equal(JSON.stringify(router.freeCloud.status()).includes(groqKey),false);
  assert.equal((await router.chat(buyerClassificationMessages('Ainda tem?'),{commercialModel:'desapega-triage'})).provider,'deterministic');
  assert.equal(calls,1,'Não realizar inferência via Groq não atestado.');
  await router.disconnectFreeCloud();
  assert.deepEqual(router.freeCloud.status().pendingProviders,[]);
});

test('provedores gratuitos configurados cooperam sem cobrança, e desconectar revoga todos',async t=>{
  const openrouterKey='sk-or-v1-'+'o'.repeat(32);
  const requests=[];
  const router=fixture(t,async(url,request)=>{
    requests.push([request.method,url]);
    if(url===cloudflareBase+'/subscriptions')return subs([workersFree]);
    if(url==='https://openrouter.ai/api/v1/key')return json({data:{is_free_tier:true,free_model_daily_requests:{remaining:6}}});
    if(url===cloudflareBase+'/ai/v1/chat/completions')return {ok:false,status:429};
    if(url==='https://openrouter.ai/api/v1/chat/completions'){
      assert.equal(request.headers.Authorization,'Bearer '+openrouterKey);
      assert.equal(JSON.parse(request.body).provider.max_price.prompt,0);
      return json({usage:{cost:0},choices:[{message:{content:'payment'}}]});
    }
    assert.fail('Destino inesperado: '+url);
  });
  assert.equal((await router.connectFreeCloud(openrouterKey,{provider:'openrouter'})).state,'eligible');
  assert.equal((await router.connectFreeCloud(cloudflareKey,{provider:'cloudflare',accountId})).state,'eligible');
  assert.deepEqual(router.freeCloud.status().connectedProviders,['openrouter','cloudflare']);
  assert.equal(router.freeCloud.status().provider,'cloudflare');
  const answer=await router.chat(buyerClassificationMessages('posso pagar em dinheiro?'),{commercialModel:'desapega-triage'});
  assert.equal(answer.provider,'free-cloud');
  assert.equal(answer.cloudProvider,'openrouter');
  assert.equal(answer.fallback,true);
  assert.equal(answer.text,'payment');
  assert.ok(requests.some(([method,url])=>method==='POST'&&url===cloudflareBase+'/ai/v1/chat/completions'));
  assert.ok(requests.some(([method,url])=>method==='POST'&&url==='https://openrouter.ai/api/v1/chat/completions'));
  await router.disconnectFreeCloud();
  assert.deepEqual(router.freeCloud.status().connectedProviders,[]);
  assert.equal(router.freeCloud.status().configured,false);
  const before=requests.length;
  const fallback=await router.chat(buyerClassificationMessages('tem disponibilidade?'),{commercialModel:'desapega-triage'});
  assert.equal(fallback.provider,'deterministic');
  assert.equal(requests.length,before);
});

test('falha HTTP de inferência gera código seguro e mantém o fallback determinístico',async t=>{
 const key='sk-or-v1-'+'r'.repeat(32);
 let attempted=0;
 const router=fixture(t,async(url,request)=>{
   if(url==='https://openrouter.ai/api/v1/key')return json({data:{is_free_tier:true,free_model_daily_requests:{remaining:5}}});
   if(url==='https://openrouter.ai/api/v1/chat/completions'){attempted++;return {ok:false,status:429};}
   assert.fail('Destino inesperado: '+url);
 });
 assert.equal((await router.connectFreeCloud(key,{provider:'openrouter'})).state,'eligible');
 const result=await router.freeCloud.chat(buyerClassificationMessages('Ainda tem?'));
 assert.equal(result,null);
 assert.equal(router.freeCloud.status().health.state,'rate_limited');
 assert.equal(router.freeCloud.status().health.statusCode,429);
 assert.equal(attempted,1);
 const retry=await router.freeCloud.chat(buyerClassificationMessages('Ainda tem?'));
 assert.equal(retry,null);
 assert.equal((await router.chat(buyerClassificationMessages('Ainda tem?'),{commercialModel:'desapega-triage'})).provider,'deterministic');
 assert.equal(attempted,1);
 assert.ok(!JSON.stringify(router.freeCloud.status()).includes(key),'Não retornar chave verdadeira no status');
});
