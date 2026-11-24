import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AiRouter } from '../src/ai/router.js';
import { EvalEngine } from '../src/ai/eval-engine.js';

async function fixture(fn, respond) {
  const server=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json');
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({data:[{id:'configured-model'}]}));
    let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>respond(req,res,JSON.parse(body)));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {return await fn(`http://127.0.0.1:${server.address().port}/v1`);}
  finally {await new Promise(resolve=>server.close(resolve));}
}
const reply=(res,text)=>res.end(JSON.stringify({choices:[{message:{content:text}}]}));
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
