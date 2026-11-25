import test from 'node:test';
import assert from 'node:assert/strict';
import { observe, mirrorHtml } from '../src/automation/optional-observer-worker.mjs';
import { OptionalObservers, buildMirror } from '../src/automation/optional-observers.js';
import { HybridAutomationEngine } from '../src/automation/router.js';
const input={provider:'stagehand',model:'small:local',target:'price',runtimeTransport:'verified-broker',ollamaBaseUrl:'http://127.0.0.1:44319',fields:[{ref:'F1',label:'Título'},{ref:'F2',label:'Preço'}],root:'.'};
test('Stagehand adapter calls actual SDK contract with isolated synthetic document and always closes',async()=>{
 const calls=[];const browser={context:{pages:()=>[{goto:async url=>{assert.match(url,/^data:text\/html/);calls.push('goto');}}]},close:async()=>calls.push('browser-close')};const localBrowser={launch:async opts=>{assert.equal(opts.chromiumSandbox,true);assert.equal(opts.keepAlive,false);calls.push('launch');return browser;}};const Stagehand={create:async opts=>{assert.equal(opts.browser,browser);assert.equal(typeof opts.model.generate,'function');calls.push('create');return {extract:async prompt=>{assert.match(prompt,/preço de venda/);calls.push('extract');return {data:{reference:'F2'}};},close:async()=>calls.push('close')};}};
 const result=await observe(input,{load:async n=>n==='zod'?{z:{object:x=>x,string:()=>({})}}:{Stagehand,localBrowser}});assert.deepEqual(result,{provider:'stagehand',reference:'F2'});assert.deepEqual(calls,['launch','create','goto','extract','close','browser-close']);
});
test('Midscene calls aiQuery only, disables report, validates reference and cleans resources',async()=>{
 const calls=[];class PlaywrightAgent{constructor(page,opts){assert.equal(opts.modelConfig.MIDSCENE_MODEL_BASE_URL,'http://127.0.0.1:44319/v1');assert.equal(opts.generateReport,false);}async aiQuery(){calls.push('query');return {reference:'F99'};}async destroy(){calls.push('destroy');}}
 const chromium={launch:async()=>({newContext:async()=>({route:async()=>{},newPage:async()=>({setContent:async html=>assert.match(html,/F2/)})}),close:async()=>calls.push('close')})};
 assert.deepEqual(await observe({...input,provider:'midscene'},{load:async n=>n==='playwright'?{chromium}:{PlaywrightAgent}}),{provider:'midscene',reference:null});assert.deepEqual(calls,['query','destroy','close']);
});
test('mirror rejects arbitrary instructions, sensitive labels and identifiers',()=>{
 assert.throws(()=>mirrorHtml({...input,fields:[{ref:'F1',label:'<script>bad</script>'}]}),/Metadados/);assert.throws(()=>mirrorHtml({...input,model:'small:cloud'}),/inválida/);assert.throws(()=>mirrorHtml({...input,target:'send password'}),/inválida/);
 assert.deepEqual(buildMirror([{css:'#secret',human:['Senha']},{css:'#phone',human:['(21) 1234-1234']},{css:'#p',human:['Preço']}]).map(x=>[x.ref,x.label]),[['F1','Preço']]);
});
test('optional providers are lab-only and independently verify the live target',async()=>{
 const fields=[{css:'#title',human:['Título'],technical:[],tag:'input',type:'text'},{css:'#price',human:['Preço'],technical:[],tag:'input',type:'text'}];
 const model={modelId:'small',tag:'small:local',digest:'a'.repeat(64),visionPassed:true};let calls=0;
 const runtime=new OptionalObservers({enabled:true,secureRuntimeTransport:true,runtimeProxyUrl:'http://127.0.0.1:44319',registry:{getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId},runtimeOwned:()=>true,inventory:async()=>({available:true,models:[{tag:model.tag,digest:model.digest}]}),freeMemoryMb:()=>5000,runner:async req=>{calls++;assert.deepEqual(req.fields,[{ref:'F1',label:'Título'},{ref:'F2',label:'Preço'}]);return {provider:req.provider,reference:'F2'};}});runtime.installed=()=>true;
 const page={url:()=> 'http://127.0.0.1:4177/lab',locator:css=>css.startsWith('input,')?{evaluateAll:async()=>fields}:{count:async()=>1}};const step={kind:'fill',input:'price'};
 assert.equal(await runtime.locate('stagehand',page,step,'facebook'),null);assert.equal(await runtime.locate('stagehand',{...page,url:()=> 'http://127.0.0.1:4177/settings'},step,'lab'),null);assert.equal(calls,0);assert.equal((await runtime.locate('stagehand',page,step,'lab')).descriptor.css,'#price');assert.equal(calls,1);assert.equal(await runtime.locate('stagehand',page,{...step,input:'title'},'lab'),null);
});

test('Python SDKs are advertised as optional lab-only and require independent field verification',async()=>{
 const fields=[{css:'#title',human:['Título'],technical:[],tag:'input',type:'text'},{css:'#price',human:['Preço'],technical:[],tag:'input',type:'text'}];
 const model={modelId:'small',tag:'small:local',digest:'a'.repeat(64)};
 const runtime=new OptionalObservers({enabled:true,secureRuntimeTransport:true,runtimeProxyUrl:'http://127.0.0.1:44319',registry:{getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId},runtimeOwned:()=>true,inventory:async()=>({available:true,models:[{tag:model.tag,digest:model.digest}]}),freeMemoryMb:()=>5000,runner:async req=>({provider:req.provider,reference:'F2'})});runtime.installed=()=>true;
 const page={url:()=> 'http://127.0.0.1:4177/lab',locator:css=>css.startsWith('input,')?{evaluateAll:async()=>fields}:{count:async()=>1}};
 for(const provider of ['browseruse','skyvern']){assert.equal(runtime.status()[provider].scope,'lab-only');assert.equal(await runtime.locate(provider,page,{kind:'fill',input:'price'},'facebook'),null);assert.equal((await runtime.locate(provider,page,{kind:'fill',input:'price'},'lab')).descriptor.css,'#price');assert.equal(await runtime.locate(provider,page,{kind:'fill',input:'title'},'lab'),null);}
});

test('optional observer inventory does not query an unowned default Ollama runtime',async()=>{
 let inventoryCalls=0;
 const aiRouter={managedRuntime:{status:()=>({state:'external_ready',owned:false})},modelProvisioner:{endpoint:()=> 'http://127.0.0.1:11434/v1',inventory:async()=>{inventoryCalls++;return {available:true,models:[]};}}};
 const engine=new HybridAutomationEngine({config:{dataDir:'.',externalObserversEnabled:true},aiRouter,browserManager:{}});
 assert.equal(await engine.optionalObservers.inventory(),null);
 assert.equal(inventoryCalls,0);
});

test('optional observer refuses an unowned runtime before inventory or inference',async()=>{
 const model={modelId:'small',tag:'small:local',digest:'a'.repeat(64)};let inventoryCalls=0,runnerCalls=0;
 const runtime=new OptionalObservers({enabled:true,registry:{getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId},runtimeOwned:()=>false,inventory:async()=>{inventoryCalls++;return {available:true,models:[{tag:model.tag,digest:model.digest}]};},freeMemoryMb:()=>5000,runner:async()=>{runnerCalls++;return {provider:'stagehand',reference:'F2'};}});runtime.installed=()=>true;
 const fields=[{css:'#price',human:['Preço'],technical:[],tag:'input',type:'text'}];
 const page={url:()=> 'http://127.0.0.1:4177/lab',locator:css=>css.startsWith('input,')?{evaluateAll:async()=>fields}:{count:async()=>1}};
 assert.equal(await runtime.locate('stagehand',page,{kind:'fill',input:'price'},'lab'),null);
 assert.equal(inventoryCalls,0);assert.equal(runnerCalls,0);
});

test('optional SDK observers remain blocked without a connection-attested transport',async()=>{
 const model={modelId:'small',tag:'small:local',digest:'a'.repeat(64)};let inventoryCalls=0,runnerCalls=0;
 const runtime=new OptionalObservers({enabled:true,registry:{getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId},runtimeOwned:()=>true,inventory:async()=>{inventoryCalls++;return {available:true,models:[{tag:model.tag,digest:model.digest}]};},freeMemoryMb:()=>5000,runner:async()=>{runnerCalls++;return {provider:'stagehand',reference:'F1'};}});runtime.installed=()=>true;
 const fields=[{css:'#price',human:['Preço'],technical:[],tag:'input',type:'text'}];
 const page={url:()=> 'http://127.0.0.1:4177/lab',locator:css=>css.startsWith('input,')?{evaluateAll:async()=>fields}:{count:async()=>1}};
 assert.equal(runtime.status().stagehand.transport,'blocked-no-attested-transport');
 assert.equal(await runtime.locate('stagehand',page,{kind:'fill',input:'price'},'lab'),null);
 assert.equal(inventoryCalls,0);assert.equal(runnerCalls,0);
});
