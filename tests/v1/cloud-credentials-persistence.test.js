import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../../src/store.js';
import {AiRouter} from '../../src/ai/router.js';
import {buyerClassificationMessages} from '../../src/ai/buyer-agent-contract.js';

const openrouterKey='sk-or-v1-'+'A'.repeat(34);
const cloudflareKey='C'.repeat(40);
const groqKey='gsk_'+'G'.repeat(36);
const accountId='a'.repeat(32);
const cfUrl='https://api.cloudflare.com/client/v4/accounts/'+accountId;
const json=body=>({ok:true,json:async()=>body});
test('OpenRouter, Cloudflare and pending Groq credentials survive closing/reopening the same Windows profile',async t=>{
  const dataDir=mkdtempSync(join(tmpdir(),'desapega-durable-ai-'));
  t.after(()=>{current?.store.close();rmSync(dataDir,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
  let current=null;
  const open=()=>{const store=new Store(dataDir);const router=new AiRouter({store});current={store,router};return current;};
  const shutdown=()=>{current?.store.close();current=null;};
  const fetcher=async(url,request)=>{
    if(url==='https://openrouter.ai/api/v1/key')return json({data:{is_free_tier:true,free_model_daily_requests:{remaining:10}}});
    if(url===cfUrl+'/subscriptions')return json({success:true,result:[{state:'Provisioned',price:0,rate_plan:{public_name:'Workers Free'}}]});
    if(url==='https://api.groq.com/openai/v1/models')return json({data:[{id:'openai/gpt-oss-20b',active:true}]});
    if(url===cfUrl+'/ai/v1/chat/completions'){
      assert.equal(request.headers.Authorization,'Bearer '+cloudflareKey);
      return {ok:false,status:429};
    }
    if(url==='https://openrouter.ai/api/v1/chat/completions'){
      assert.equal(request.headers.Authorization,'Bearer '+openrouterKey);
      return json({usage:{cost:0},choices:[{message:{content:'availability'}}]});
    }
    assert.fail('Unexpected network call '+url);
  };
  let {store,router}=open();
  router.freeCloud.fetcher=fetcher;
  assert.equal((await router.connectFreeCloud(openrouterKey,{provider:'openrouter'})).state,'eligible');
  assert.equal((await router.connectFreeCloud(cloudflareKey,{provider:'cloudflare',accountId})).state,'eligible');
  assert.equal((await router.connectFreeCloud(groqKey,{provider:'groq'})).state,'stored_pending_verification');
  const status=router.freeCloud.status();
  assert.deepEqual(status.connectedProviders,['openrouter','cloudflare']);
  assert.deepEqual(status.pendingProviders,['groq']);
  const serialized=readFileSync(join(dataDir,'desapega.sqlite')).toString('latin1');
  for(const secret of [openrouterKey,cloudflareKey,groqKey])assert.ok(!serialized.includes(secret),'Never save raw API key in SQLite');
  shutdown();

  ({store,router}=open());router.freeCloud.fetcher=fetcher;
  assert.deepEqual(router.freeCloud.status().connectedProviders,['openrouter','cloudflare']);
  assert.deepEqual(router.freeCloud.status().pendingProviders,['groq']);
  assert.equal(router.freeCloud.status().provider,'cloudflare');
  const result=await router.chat(buyerClassificationMessages('Ainda está disponível?'),{commercialModel:'desapega-triage'});
  assert.equal(result.provider,'free-cloud');
  assert.equal(result.cloudProvider,'openrouter');
  assert.equal(result.text,'availability');
  assert.equal(result.fallback,true);
  await router.disconnectFreeCloud();shutdown();
  ({store,router}=open());
  assert.deepEqual(router.freeCloud.status().connectedProviders,[]);
  assert.deepEqual(router.freeCloud.status().pendingProviders,[]);
});
