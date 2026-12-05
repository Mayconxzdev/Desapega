import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {RecoveryCoordinator} from '../src/automation/recovery-coordinator.js';
import {launchObserver} from '../src/automation/optional-observers.js';
import {AiRouter,callOllamaNative} from '../src/ai/router.js';
import {locateWithFormObserver} from '../src/automation/form-observer.js';

const hit={locator:{count:async()=>1}};
test('recovery deadline aborts the actual isolated SDK child and falls back', {timeout:10000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-abort-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const script=path.join(dir,'hang.mjs');fs.writeFileSync(script,'process.stdin.resume();setInterval(()=>{},1000);');
 let child,closed,observedSignal;
 const coordinator=new RecoveryCoordinator({budgetMs:2000,strategyTimeoutMs:200});
 const result=await coordinator.resolve([{id:'sdk',tier:1,resolve:({signal})=>{observedSignal=signal;return launchObserver({provider:'stagehand',root:dir,runtimeTransport:'verified-broker',ollamaBaseUrl:'http://127.0.0.1:44319'},{script,signal,timeoutMs:9000,spawnProcess:(...args)=>{child=spawn(...args);closed=once(child,'close');return child;}});}},{id:'fallback',tier:1,resolve:async()=>hit}]);
 assert.equal(result.executor,'fallback');assert.equal(observedSignal.aborted,true);assert.ok(child);await closed;assert.notEqual(child.signalCode,null);assert.equal(coordinator.snapshot().find(x=>x.id==='unknown:sdk').timeouts,1);
});
async function fixture(t,respond){
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture:local'}]}));let raw='';req.on('data',c=>raw+=c);req.on('end',()=>respond(req,res,JSON.parse(raw)));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();return new Promise(r=>server.close(r));});return 'http://127.0.0.1:'+server.address().port+'/v1';
}
function routerFor(endpoint){const router=new AiRouter();router._loadConfig=()=>({preferredMode:'auto',cloudOptIn:false,keys:{},ollamaUrl:endpoint,ollamaModel:'fixture:local',lmstudioUrl:'http://127.0.0.1:1/v1'});return router;}
test('strict local inference checks the response model, not just the request model',async t=>{
 let returned='different:local';const endpoint=await fixture(t,(req,res)=>res.end(JSON.stringify({model:returned,choices:[{message:{content:'fixture'}}]})));
 const router=routerFor(endpoint),opts={provider:'ollama',model:'fixture:local',strictProvider:true,strictModel:true,totalRamBytes:16*1024**3};const msgs=[{role:'user',content:'fixture'}];
 assert.equal((await router.chat(msgs,opts)).provider,'deterministic');returned=undefined;assert.equal((await router.chat(msgs,opts)).provider,'deterministic');returned='fixture:local';assert.equal((await router.chat(msgs,opts)).provider,'ollama');
});
test('native Ollama strict identity rejects missing or mismatched response tags',async t=>{
 let returned='wrong:local';const endpoint=await fixture(t,(req,res)=>{assert.equal(req.url,'/api/chat');res.end(JSON.stringify({model:returned,message:{content:'fixture'}}));});const msgs=[{role:'user',content:'fixture'}];
 await assert.rejects(callOllamaNative(endpoint,'fixture:local',msgs,1000,{strictIdentity:true}),/Identidade/);returned=undefined;await assert.rejects(callOllamaNative(endpoint,'fixture:local',msgs,1000,{strictIdentity:true}),/Identidade/);returned='fixture:local';assert.equal(await callOllamaNative(endpoint,'fixture:local',msgs,1000,{strictIdentity:true}),'fixture');
});
test('real-platform vision refuses unverified models and changed digests before image inference',async t=>{
 let inference=0;const endpoint=await fixture(t,(req,res)=>{inference++;res.end(JSON.stringify({model:'fixture:local',choices:[{message:{content:'{"selector":{"label":"Título"}}'}}]}));});
 const router=routerFor(endpoint),opts={platform:'facebook',step:{kind:'fill',input:'title'},screenshotBase64:'YWJj'};
 assert.equal(await router.suggestSelector(opts),null);assert.equal(inference,0);
 const verified={modelId:'fixture',tag:'fixture:local',digest:'a'.repeat(64),visionPassed:true};router.registry.getVerifiedModel=()=>verified;router.registry.getActiveModelId=()=>verified.modelId;
 let digest='b'.repeat(64);router.modelProvisioner.inventory=async()=>({available:true,models:[{tag:verified.tag,digest}]});
 const defaultConfig=router._loadConfig;
 router._loadConfig=()=>({...defaultConfig(),preferredMode:'ollama'});
 assert.equal(await router.suggestSelector(opts),null);assert.equal(inference,0);digest=verified.digest;
 assert.deepEqual((await router.suggestSelector(opts)).selector,{label:'Título'});assert.equal(inference,1);
 const c=new AbortController();c.abort();assert.equal(await router.suggestSelector({...opts,signal:c.signal}),null);assert.equal(inference,1);
});
const executable=process.env.DESAPEGA_CHROMIUM_PATH,require=createRequire(import.meta.url);
test('real Chromium refuses ambiguous or incomplete inventory beyond the hard cap',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.setContent('<label for="title">Título</label><input id="title">'+Array.from({length:299},(_,i)=>'<input id="f'+i+'">').join('')+'<label for="other">Título</label><input id="other">');
 assert.equal(await locateWithFormObserver(page,{kind:'fill',input:'title'}),null);
});
