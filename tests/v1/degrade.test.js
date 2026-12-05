import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../../src/store.js';
import { AiRouter } from '../../src/ai/router.js';
import { CommercialGateway } from '../../src/ai/gateway.js';
import { FREE_CLOUD_MODEL } from '../../src/ai/free-cloud.js';
import { ModelRegistry } from '../../src/ai/model-registry.js';
import { buyerClassificationMessages } from '../../src/ai/buyer-agent-contract.js';
import { selectDegradation } from '../../src/ai/degrade.js';

test('degradação cobre L0 a L4 e deixa modelo local na opção L5',()=>{
 const ready={consent:true,configured:true};
 for(const [details,want] of [
  [{},'L0'],
  [{failures:1},'L1'],
  [{quotaState:'last_resort'},'L2'],
  [{quotaState:'cutoff'},'L3'],
  [{quotaState:'cutoff',deterministicAvailable:false},'L4'],
  [{quotaState:'cutoff',localFallbackAvailable:true},'L5-local'],
 ])assert.equal(selectDegradation({...ready,...details}),want);
 assert.equal(selectDegradation(ready),'L0');
});

test('classificação comercial sem chave usa L3 sem sondar nem inicializar Ollama',async t=>{
 const store=new Store(null,{memory:true});t.after(()=>store.close());
 const router=new AiRouter({store});
 router.isManagedRuntimeOwned=()=>assert.fail('A classificação comercial tentou sondar Ollama.');
 const result=await router.chat(buyerClassificationMessages('Você ainda tem esse aparelho?'),{commercialModel:'desapega-triage'});
 assert.equal(result.provider,'deterministic');
 assert.equal(result.degradation,'L3');
 assert.equal(await router.suggestSelector({platform:'olx',step:{kind:'fill',input:'title'},screenshotBase64:'YWJj'}),null);
 router.managedRuntime={restore:()=>assert.fail('O modo padrão iniciou Ollama.')};
 await router.restoreManagedRuntime();
});

test('consulta semanal bloqueia modelo que deixa de ser gratuito e volta a autorizar após nova prova',async t=>{
 const store=new Store(null,{memory:true});t.after(()=>store.close());
 let now=Date.UTC(2026,11,2),price='0',catalogCalls=0,inferences=0;
 const cloud={
  status:()=>({configured:true,dailyRequests:0,dailyLimit:45,cooldownUntil:0}),
  chat:async messages=>{inferences++;assert.equal(messages[1].content,'você ainda tem aparelho');return {provider:'free-cloud',text:'availability'};}
 };
 const gateway=new CommercialGateway({store,cloud,registry:new ModelRegistry({store}),clock:()=>now,
  fetcher:async url=>{catalogCalls++;assert.equal(url,'https://openrouter.ai/api/v1/models');return {ok:true,json:async()=>({data:[{id:FREE_CLOUD_MODEL,pricing:{prompt:price,completion:'0'}}]})};}});
 const messages=buyerClassificationMessages('Você ainda tem esse aparelho?');
 const ask=()=>gateway.classify('desapega-triage',messages,{consent:true});
 assert.equal(await gateway.classify('desapega-triage',messages),null);
 assert.equal(catalogCalls,0);
 assert.equal((await ask()).degradation,'L0');
 price='0.001';
 assert.equal((await ask()).text,'availability');assert.equal(catalogCalls,1);
 now+=7*24*60*60*1000;
 assert.equal(await ask(),null);assert.equal(gateway.status(true).degradation,'L3');assert.equal(inferences,2);
 price='0';now+=7*24*60*60*1000;
 assert.equal((await ask()).text,'availability');assert.equal(gateway.status(true).degradation,'L0');assert.equal(catalogCalls,3);
});

test('falhas consecutivas abrem pausa com recuperação pelo caminho comercial',async t=>{
 const store=new Store(null,{memory:true});t.after(()=>store.close());
 store.setSetting('ai.config',{preferredMode:'free-cloud',cloudOptIn:true});
 const router=new AiRouter({store});
 let calls=0,at=Date.UTC(2026,11,2),budgetBlocked=true;
 const cloud={status:()=>({configured:true,dailyRequests:0,dailyLimit:45,cooldownUntil:0}),chat:async(messages,{onAttempt})=>{
  if(budgetBlocked)return null;
  onAttempt();
  calls++;return calls>5?{provider:'free-cloud',text:'availability'}:null;
 }};
 router.commercialGateway=new CommercialGateway({store,cloud,registry:router.registry,clock:()=>at,
  fetcher:async()=>({ok:true,json:async()=>({data:[{id:FREE_CLOUD_MODEL,pricing:{prompt:'0',completion:'0'}}]})})});
 const ask=()=>router.chat(buyerClassificationMessages('Você ainda tem esse aparelho?'),{commercialModel:'desapega-triage'});
 for(let i=0;i<5;i++)assert.equal((await ask()).provider,'deterministic');
 assert.equal(router.commercialGateway.status(true).health.disabled,false);
 budgetBlocked=false;
 for(let i=0;i<5;i++)assert.equal((await ask()).provider,'deterministic');
 assert.equal(calls,5);
 assert.equal((await ask()).degradation,'L3');assert.equal(calls,5);
 at+=5*60*1000;
 assert.equal((await ask()).provider,'free-cloud');assert.equal(calls,6);
 assert.equal(router.commercialGateway.status(true).degradation,'L0');
});

test('modo local não reutiliza consentimento e a inferência comercial recebe apenas palavras permitidas',async t=>{
 const store=new Store(null,{memory:true});t.after(()=>store.close());
 store.setSetting('ai.config',{preferredMode:'llamacpp',cloudOptIn:true});
 const router=new AiRouter({store});
 let received=null;
 const cloud={status:()=>({configured:true,dailyRequests:0,dailyLimit:45,cooldownUntil:0}),chat:async messages=>{
  received=messages[1].content;return {provider:'free-cloud',text:'payment'};
 }};
 router.commercialGateway=new CommercialGateway({store,cloud,registry:router.registry,fetcher:async()=>({ok:true,json:async()=>({data:[{id:FREE_CLOUD_MODEL,pricing:{prompt:'0',completion:'0'}}]})})});
 const ask=()=>router.chat(buyerClassificationMessages('Sou Maria Aparecida Silva, moro no Edifício Vitória, apto 203. Posso pagar em dinheiro?'),{commercialModel:'desapega-triage'});
 assert.equal((await ask()).provider,'deterministic');assert.equal(received,null);
 store.setSetting('ai.config',{preferredMode:'free-cloud',cloudOptIn:true});
 assert.equal((await ask()).provider,'free-cloud');
 assert.equal(received,'posso pagar dinheiro');
});
