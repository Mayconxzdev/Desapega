import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import { AiRouter, callOllamaNative } from '../src/ai/router.js';
import { EvalEngine } from '../src/ai/eval-engine.js';
import { VERIFIED_MANAGED_FETCH } from '../src/runtime/managed-http.js';

async function fixture(fn, respond, models=['configured-model']) {
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({data:models.map(id=>({id}))}));
    let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>respond(req,res,JSON.parse(body)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {return await fn(`http://127.0.0.1:${server.address().port}/v1`);}
  finally {await new Promise(resolve=>server.close(resolve));}
}
const reply=(res,text,model=null)=>res.end(JSON.stringify({...(model?{model}:{}),choices:[{message:{content:text}}]}));
function makeRouter(settings) {
  const router=new AiRouter();
  router._loadConfig=()=>({preferredMode:'auto',cloudOptIn:false,ollamaModel:'configured-model',lmstudioModel:'configured-model',
    keys:{},...settings});
  return router;
}
test('fallback entre servidores HTTP locais de verdade sem escolher modelo arbitrário',async()=>{
  await fixture(async primary=>{
    await fixture(async secondary=>{
      const router=makeRouter({ollamaUrl:primary,lmstudioUrl:secondary});
      const result=await router.chat([{role:'user',content:'teste'}],{totalRamBytes:16*1024**3});
      assert.equal(result.provider,'lmstudio');assert.equal(result.model,'configured-model');
      assert.deepEqual(result.attempted,['ollama','lmstudio']);
    },(req,res,body)=>{assert.equal(body.model,'configured-model');reply(res,'ok');});
  },(req,res)=>{res.statusCode=503;res.end('{}');});
});
test('chave configurada não autoriza uso de nuvem',async()=>{
  const router=makeRouter({preferredMode:'cloud',keys:{openai:'not-a-real-key'}});
  const result=await router.chat([{role:'user',content:'privado'}],{skipProbes:true,provider:'openai'});
  assert.equal(result.provider,'deterministic');assert.deepEqual(result.attempted,[]);
});
test('visão local recebe imagem e retorna proposta limitada sem clicar',async()=>{
  await fixture(async endpoint=>{
    const router=makeRouter({ollamaUrl:endpoint,lmstudioUrl:endpoint});
    router.store={getSetting:()=>({visionModel:'configured-model'})};
    const r=await router.suggestSelector({platform:'lab',step:{kind:'fill',selector:{label:'Título'}},snapshot:'campo',screenshotBase64:'YWJj'});
    assert.deepEqual(r.selector,{label:'Nome do aparelho'});
    assert.equal(await router.suggestSelector({step:{kind:'click',critical:true},screenshotBase64:'YWJj'}),null);
  },(req,res,body)=>{assert.equal(body.messages[1].content[1].type,'image_url');reply(res,JSON.stringify({selector:{label:'Nome do aparelho'}}));});
});
test('benchmark não aprova preço ausente',async()=>{
  const report=await new EvalEngine({dataset:[{id:'price',expected:{priceCents:190000}}]}).runBenchmark(async()=>({text:'não sei'}));
  assert.equal(report.passed,false);
});

test('fallback tenta outro modelo instalado no mesmo runtime antes de trocar provedor',async()=>{
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    if(req.url.endsWith('/models')) return res.end(JSON.stringify({data:[{id:'configured-model'},{id:'small'}]}));
    let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{
      const b=JSON.parse(raw);
      if(b.model==='configured-model'){res.statusCode=503;return res.end('{}');}
      reply(res,'alternativa');
    });
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const endpoint='http://127.0.0.1:'+server.address().port+'/v1';
    const router=makeRouter({ollamaUrl:endpoint,lmstudioUrl:endpoint});
    router.registry.getCatalog=()=>[{id:'small',minFreeMemoryMb:1}];
    const result=await router.chat([{role:'user',content:'teste'}],{totalRamBytes:16*1024**3});
    assert.equal(result.provider,'ollama');assert.equal(result.model,'small');
    assert.deepEqual(result.attemptedModels.map(x=>x.model),['configured-model','small']);
    const strict=await router.chat([{role:'user',content:'teste'}],{totalRamBytes:16*1024**3,provider:'ollama',model:'configured-model',strictModel:true,strictProvider:true});
    assert.equal(strict.provider,'deterministic');
  }finally{await new Promise(r=>server.close(r));}
});
test('benchmark rejeita atribuição de resultado a runtime diferente',async()=>{
  const report=await new EvalEngine({dataset:[{id:'x'}]}).runBenchmark(async()=>({text:'ok',runtimeMismatch:true}));
  assert.equal(report.passed,false);
});

test('automatic benchmark falls back safely if a responding runtime has no compatible model; explicit request does not',async()=>{
  const router=makeRouter({preferredMode:'auto',ollamaModel:'missing-model'});
  router.getStatus=async()=>({activeProvider:'ollama',local:{ollama:{available:true,models:['unrelated-model']},lmstudio:{available:false,models:[]},llamacpp:{available:false,models:[]}}});
  const report=await router.runBenchmark();
  assert.equal(report.provider,'deterministic');
  assert.equal(report.realRuntime,false);
  assert.equal(report.modelId,'rule-based-v1');
  await assert.rejects(router.runBenchmark({provider:'ollama'}),/Nenhum modelo local/);
  await assert.rejects(router.runBenchmark({requireVision:true}),/modelo visual/);
});

test('model provisioning refuses an unowned external Ollama runtime before calling the provisioner',async()=>{
  const originalTotalmem=os.totalmem;
  os.totalmem=()=>16*1024**3;
  try{
    const router=new AiRouter({dataDir:'unused-test-data'});
    router._loadConfig=()=>({ollamaUrl:'http://127.0.0.1:11434/v1'});
    router.managedRuntime.prepare=async({allowInstall})=>{
      assert.equal(allowInstall,true);
      return {state:'external_ready',owned:false};
    };
    let provisionCalls=0;
    router.modelProvisioner.provision=async()=>{provisionCalls++;return {state:'ready'};};
    const result=await router.provisionModel({allowRuntimeInstall:true,allowDownload:true});
    assert.equal(result.state,'blocked');
    assert.equal(result.reason,'external_runtime_unowned');
    assert.equal(provisionCalls,0);
  }finally{os.totalmem=originalTotalmem;}
});

test('model provisioning preserves the managed runtime consent blocker',async()=>{
  const originalTotalmem=os.totalmem;
  os.totalmem=()=>16*1024**3;
  try{
    const router=new AiRouter({dataDir:'unused-test-data'});
    router._loadConfig=()=>({ollamaUrl:'http://127.0.0.1:11434/v1'});
    router.managedRuntime.prepare=async({allowInstall})=>{
      assert.equal(allowInstall,false);
      return {state:'runtime_consent_required',owned:false};
    };
    let provisionCalls=0;
    router.modelProvisioner.provision=async()=>{provisionCalls++;return {state:'ready'};};
    const result=await router.provisionModel({allowDownload:true});
    assert.equal(result.state,'blocked');
    assert.equal(result.reason,'runtime_consent_required');
    assert.equal(provisionCalls,0);
  }finally{os.totalmem=originalTotalmem;}
});

test('runtime provision status refreshes listener ownership before reporting it',async()=>{
  const router=new AiRouter({dataDir:'unused-test-data'});
  router.managedRuntime.status=()=>({state:'ready',owned:true});
  router.managedRuntime.ownsEndpoint=async()=>false;
  router.modelProvisioner.status=()=>({active:null,last:null});
  const status=await router.getModelProvisionStatus();
  assert.equal(status.runtime.owned,false);
});

test('buyer classification does not send messages to an unverified local model',async()=>{
  let chatRequests=0;
  await fixture(async endpoint=>{
    const router=makeRouter({ollamaUrl:endpoint});
    const result=await router.chat([{role:'user',content:'uma pergunta ambígua'}],{provider:'ollama',strictProvider:true,requireVerifiedModel:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'deterministic');
    assert.equal(chatRequests,0);
  },(req,res,body)=>{chatRequests++;reply(res,'availability',body.model);});
});

test('buyer classification requires the verified model digest to still match the runtime',async()=>{
  const digest='a'.repeat(64);let chatRequests=0;
  await fixture(async endpoint=>{
    const router=makeRouter({ollamaUrl:endpoint});
    router.registry.getCatalog=()=>[{id:'approved-model',runtimeTags:['approved:local'],runtimeDigests:{'approved:local':digest},minFreeMemoryMb:0}];
    router.registry.getVerifiedModel=()=>({state:'ready',modelId:'approved-model',tag:'approved:local',digest});
    router.registry.getActiveModelId=()=> 'approved-model';
    router.modelProvisioner.inventory=async()=>({available:true,models:[{tag:'approved:local',digest:'b'.repeat(64)}]});
    const result=await router.chat([{role:'user',content:'uma pergunta ambígua'}],{provider:'ollama',strictProvider:true,requireVerifiedModel:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'deterministic');
    assert.equal(chatRequests,0);
  },(req,res,body)=>{chatRequests++;reply(res,'availability',body.model);},['approved:local']);
});

test('buyer classification uses only the verified model when its digest matches',async()=>{
  const digest='a'.repeat(64);let chatRequests=0,requestedModel=null;
  await fixture(async endpoint=>{
    const router=makeRouter({ollamaUrl:endpoint});
    router.registry.getCatalog=()=>[{id:'approved-model',runtimeTags:['approved:local'],runtimeDigests:{'approved:local':digest},minFreeMemoryMb:0}];
    router.registry.getVerifiedModel=()=>({state:'ready',modelId:'approved-model',tag:'approved:local',digest});
    router.registry.getActiveModelId=()=> 'approved-model';
    router.modelProvisioner.inventory=async()=>({available:true,models:[{tag:'approved:local',digest}]});
    const result=await router.chat([{role:'user',content:'uma pergunta ambígua'}],{provider:'ollama',strictProvider:true,requireVerifiedModel:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'ollama');
    assert.equal(result.model,'approved:local');
    assert.equal(result.text,'availability');
    assert.equal(chatRequests,1);
    assert.equal(requestedModel,'approved:local');
  },(req,res,body)=>{chatRequests++;requestedModel=body.model;reply(res,'availability',body.model);},['approved:local','unverified:local']);
});

test('status, text and visual inference do not probe the default Ollama port when its process is unowned',async()=>{
  const originalTotalmem=os.totalmem,originalFetch=globalThis.fetch;
  os.totalmem=()=>16*1024**3;
  let fetchCalls=0,inventoryCalls=0;
  globalThis.fetch=async()=>{fetchCalls++;throw new Error('unowned runtime must not be contacted');};
  try{
    const router=new AiRouter({dataDir:'unused-test-data'});
    router._loadConfig=()=>({preferredMode:'auto',ollamaUrl:'https://localhost:11434/v1',lmstudioUrl:'https://example.invalid/v1',llamaCppEnabled:false,cloudOptIn:false,keys:{}});
    router.managedRuntime.status=()=>({state:'external_ready',owned:false});
    router.modelProvisioner.inventory=async()=>{inventoryCalls++;return {available:true,models:[{tag:'approved:local',digest:'a'.repeat(64)}]};};
    const status=await router.getStatus();
    assert.equal(status.local.ollama.available,false);
    const result=await router.chat([{role:'user',content:'uma pergunta ambígua'}],{provider:'ollama',strictProvider:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'deterministic');
    const selector=await router.suggestSelector({platform:'olx',step:{kind:'fill',selector:{label:'Título'},input:'title'},snapshot:'campo',screenshotBase64:'YWJj'});
    assert.equal(selector,null);
    const labSelector=await router.suggestSelector({platform:'lab',step:{kind:'fill',selector:{label:'Título'},input:'title'},snapshot:'fixture',screenshotBase64:'YWJj'});
    assert.equal(labSelector,null);
    assert.equal(fetchCalls,0);
    assert.equal(inventoryCalls,0);
  }finally{
    globalThis.fetch=originalFetch;
    os.totalmem=originalTotalmem;
  }
});

test('text inference rechecks default runtime ownership immediately before sending a prompt',async()=>{
  const originalTotalmem=os.totalmem,originalFetch=globalThis.fetch;
  os.totalmem=()=>16*1024**3;
  let statusCalls=0,chatRequests=0;
  globalThis.fetch=async input=>{
    const pathname=new URL(typeof input==='string'?input:input.url).pathname;
    if(pathname==='/v1/models')return Response.json({data:[{id:'approved:local'}]});
    if(pathname==='/api/chat'){chatRequests++;return Response.json({model:'approved:local',message:{content:'availability'}});}
    return Response.json({}, {status:404});
  };
  try{
    const router=new AiRouter({dataDir:'unused-test-data'});
    router._loadConfig=()=>({preferredMode:'auto',ollamaUrl:'http://127.0.0.1:11434/v1',lmstudioUrl:'https://example.invalid/v1',llamaCppEnabled:false,cloudOptIn:false,keys:{},ollamaModel:'approved:local',lmstudioModel:'unused'});
    router.managedRuntime.ownsEndpoint=async()=>{statusCalls++;return statusCalls<3;};
    const digest='a'.repeat(64);
    router.registry.getCatalog=()=>[{id:'approved-model',runtimeTags:['approved:local'],runtimeDigests:{'approved:local':digest},minFreeMemoryMb:0}];
    router.registry.getVerifiedModel=()=>({state:'ready',modelId:'approved-model',tag:'approved:local',digest});
    router.registry.getActiveModelId=()=> 'approved-model';
    router.modelProvisioner.inventory=async()=>({available:true,models:[{tag:'approved:local',digest}]});
    const result=await router.chat([{role:'user',content:'synthetic prompt'}],{provider:'ollama',strictProvider:true,requireVerifiedModel:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'deterministic');
    assert.equal(statusCalls,3);
    assert.equal(chatRequests,0);
  }finally{
    globalThis.fetch=originalFetch;
    os.totalmem=originalTotalmem;
  }
});

test('default managed Ollama chat uses only a connection-verified transport',async()=>{
  const originalTotalmem=os.totalmem,originalFetch=globalThis.fetch;
  os.totalmem=()=>16*1024**3;
  let unsafeFetches=0,secureRequests=0;
  globalThis.fetch=async input=>{
    const pathname=new URL(typeof input==='string'?input:input.url).pathname;
    if(pathname.endsWith('/models'))return Response.json({data:[{id:'approved:local'}]});
    unsafeFetches++;throw Error('unverified default Ollama inference is forbidden');
  };
  try{
    const router=new AiRouter({dataDir:'unused-test-data'});
    router._loadConfig=()=>({preferredMode:'auto',ollamaUrl:'http://127.0.0.1:11434/v1',lmstudioUrl:'http://127.0.0.1:1234/v1',llamaCppEnabled:false,cloudOptIn:false,keys:{},ollamaModel:'approved:local'});
    router.managedRuntime.ownsEndpoint=async()=>true;
    router.getStatus=async()=>({local:{ollama:{available:true,models:['approved:local']},lmstudio:{available:false,models:[]},llamacpp:{available:false,models:[]}},activeProvider:'ollama'});
    const digest='d'.repeat(64);
    const catalogEntry={id:'approved-model',runtimeTags:['approved:local'],runtimeDigests:{'approved:local':digest},minFreeMemoryMb:0};
    router.registry.getCatalog=()=>[catalogEntry];router.registry.getModel=id=>id==='approved-model'?catalogEntry:null;
    router.registry.getVerifiedModel=()=>({state:'ready',modelId:'approved-model',tag:'approved:local',digest});
    router.registry.getActiveModelId=()=> 'approved-model';
    router.modelProvisioner.inventory=async()=>({available:true,models:[{tag:'approved:local',digest}]});
    const secureFetcher=async(input,options)=>{
      secureRequests++;
      assert.equal(new URL(input).pathname,'/api/chat');
      assert.equal(JSON.parse(options.body).model,'approved:local');
      return Response.json({model:'approved:local',message:{content:'Ainda está disponível.'}});
    };
    Object.defineProperty(secureFetcher,VERIFIED_MANAGED_FETCH,{value:true});
    router.managedRuntime.fetch=secureFetcher;
    const result=await router.chat([{role:'user',content:'Tem esse aparelho?'}],{provider:'ollama',strictProvider:true,requireVerifiedModel:true,totalRamBytes:16*1024**3});
    assert.equal(result.provider,'ollama',JSON.stringify({result,secureRequests,unsafeFetches}));assert.equal(result.model,'approved:local');assert.equal(result.text,'Ainda está disponível.');
    assert.equal(secureRequests,1);assert.equal(unsafeFetches,0);
    await assert.rejects(callOllamaNative('http://127.0.0.1:11434/v1','approved:local',[],1000),/Transporte Ollama gerenciado obrigatório/);
  }finally{
    globalThis.fetch=originalFetch;
    os.totalmem=originalTotalmem;
  }
});
