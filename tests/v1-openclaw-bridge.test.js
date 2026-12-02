import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {OpenClawBridge,buildOpenClawConfig} from '../src/ai/openclaw-bridge.js';
import {buyerClassificationMessages} from '../src/ai/buyer-agent-contract.js';
const token='a'.repeat(48);
const messages=buyerClassificationMessages('Tem carregador?');
async function fixture(t,handler){
 let calls=0,relay;
 const gateway=createServer(async(req,res)=>{try{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);const result=await handler({req,body,relay});res.writeHead(200,{'Content-Type':'application/json','Connection':'close'});res.end(JSON.stringify({choices:[{message:{content:result}}]}));}catch{res.writeHead(500);res.end();}});
 await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));
 const bridge=new OpenClawBridge({gatewayPort:gateway.address().port,gatewayToken:token,infer:async(value)=>{calls++;assert.deepEqual(value,messages);return {provider:'lab-fixture',text:'accessories'}}});
 relay=await bridge.start();t.after(async()=>{await bridge.close();gateway.closeAllConnections();await new Promise(resolve=>gateway.close(resolve));});
 return {bridge,relay,port:gateway.address().port,calls:()=>calls};
}
const request=(relay,body,auth=relay.apiKey)=>fetch(relay.baseUrl+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+auth,'Content-Type':'application/json'},body:JSON.stringify(body)});
const providerBody=body=>({model:'desapega-classification',messages:body.messages});
test('real loopback relay requires auth and relays exactly one canonical job',async t=>{
 const f=await fixture(t,async({req,body,relay})=>{
   assert.equal(req.headers.authorization,'Bearer '+token);assert.equal(body.model,'openclaw/desapega-classifier');assert.ok(!JSON.stringify(body).includes('carregador'));
   assert.equal((await request(relay,providerBody(body),'wrong')).status,401);
   assert.equal((await request(relay,{...providerBody(body),tools:[{}]})).status,400);
   const response=await request(relay,providerBody(body));assert.equal(response.status,200);
   const data=await response.json();assert.equal((await request(relay,providerBody(body))).status,409);
   return data.choices[0].message.content;
 });
 assert.equal((await f.bridge.classify(messages)).text,'accessories');assert.equal(f.calls(),1);
});
test('a gateway response without a relay call is never trusted',async t=>{
 const f=await fixture(t,async()=> 'accessories');assert.equal(await f.bridge.classify(messages),null);assert.equal(f.calls(),0);
});
test('streaming relay and mismatch rejection',async t=>{
 const f=await fixture(t,async({body,relay})=>{const r=await request(relay,{...providerBody(body),stream:true});assert.equal(r.status,200);const text=await r.text();assert.match(text,/"content":"accessories"/);assert.match(text,/\[DONE\]/);return 'payment'});
 assert.equal(await f.bridge.classify(messages),null);assert.equal(f.calls(),1);
});
test('configuration pins loopback and forbids tools; external providers are rejected',async t=>{
 const f=await fixture(t,async()=> 'unknown');const cfg=buildOpenClawConfig({gatewayPort:f.port,gatewayToken:token,relay:f.relay,workspace:'/tmp/isolated'});
 assert.equal(cfg.gateway.bind,'loopback');assert.equal(cfg.agents.defaults.heartbeat,undefined);assert.equal(cfg.cron.enabled,false);assert.equal(cfg.cron.triggers.enabled,false);assert.deepEqual(cfg.tools.deny,['*']);assert.equal(cfg.models.mode,'replace');assert.equal(cfg.models.providers.desapega.models[0].compat.supportsTools,false);assert.deepEqual(cfg.agents.defaults.model.fallbacks,[]);assert.equal(cfg.agents.list,undefined);assert.equal(cfg.agents.ownership,'explicit');assert.deepEqual(cfg.agents.entries,{'desapega-classifier':{workspace:'/tmp/isolated'}});for(const key of ['systemAgent','authInheritance','sessionStore'])assert.deepEqual(cfg.agents.defaults[key],{agentId:'desapega-classifier'});
 assert.throws(()=>buildOpenClawConfig({gatewayPort:f.port,gatewayToken:token,relay:{...f.relay,baseUrl:'https://evil.example/v1'},workspace:'/tmp/isolated'}));
});

test('runtime context wrapper may carry one exact opaque marker but is never relayed',async t=>{
 const f=await fixture(t,async({body,relay})=>{
   const marker=body.messages[0].content;
   const withText=value=>({...providerBody(body),messages:[{role:'user',content:value}]});
   assert.equal((await request(relay,withText(marker+'suffix'))).status,400);
   assert.equal((await request(relay,withText(marker+'\n'+marker))).status,400);
   assert.equal((await request(relay,withText('wrong-marker'))).status,400);
   const response=await request(relay,withText('[Wed 2026-12-02 08:00:00 BRT] '+marker+'\nRuntime context must not reach inference'));
   assert.equal(response.status,200);
   return (await response.json()).choices[0].message.content;
 });
 assert.equal((await f.bridge.classify(messages)).text,'accessories');assert.equal(f.calls(),1);
});
