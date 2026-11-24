import test from 'node:test';
import assert from 'node:assert/strict';
import {smokeExternalIntegrations,withSmokeLease} from '../src/integrations/external-smoke.js';
const model={modelId:'model',tag:'model:local',digest:'a'.repeat(64),visionPassed:true};
const registry={getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId};const inventory=async()=>({available:true,models:[{tag:model.tag,digest:model.digest}]});
const mcp={probe:async provider=>({provider,ok:true,scope:'local'})};const observers={root:'/synthetic',installed:()=>true};
const runner=async input=>({provider:input.provider,reference:input.fields.length===2?null:input.target==='title'?'F3':'F2'});
test('external smoke gate requires every actual provider and checks ambiguous fixture',async()=>{const good=await smokeExternalIntegrations({registry,inventory,runtimeOwned:()=>true,observers,mcp,runner});assert.equal(good.ok,true);assert.equal(good.report.length,6);assert.equal(good.report[0].cases.length,3);const bad=await smokeExternalIntegrations({registry,inventory,runtimeOwned:()=>true,observers,mcp,runner:async i=>({...await runner(i),reference:'F1'})});assert.equal(bad.ok,false);});
test('external smoke never reports absent SDK or mismatched model as passed',async()=>{const missing=await smokeExternalIntegrations({registry,inventory,runtimeOwned:()=>true,observers:{...observers,installed:()=>false},mcp,runner:()=>assert.fail('not installed')});assert.equal(missing.ok,false);assert.equal(missing.report[0].reason,'package_missing');const bad=await smokeExternalIntegrations({registry,inventory:async()=>({available:true,models:[{tag:model.tag,digest:'changed'}]}),runtimeOwned:()=>true,observers,mcp,runner:()=>assert.fail('not verified')});assert.equal(bad.ok,false);assert.equal(bad.report[0].reason,'verified_local_vision_model_missing');});

test('external smoke refuses an unowned runtime before inventory, SDK or MCP calls',async()=>{
 let inventoryCalls=0,runnerCalls=0,mcpCalls=0;
 const result=await smokeExternalIntegrations({registry,runtimeOwned:()=>false,inventory:async()=>{inventoryCalls++;return inventory();},observers,mcp:{probe:async()=>{mcpCalls++;return {ok:true};}},runner:async()=>{runnerCalls++;return {provider:'stagehand',reference:'F2'};}});
 assert.equal(result.ok,false);assert.equal(result.reason,'managed_runtime_unowned');assert.equal(inventoryCalls,0);assert.equal(runnerCalls,0);assert.equal(mcpCalls,0);
});

test('external smoke never opens the database without an exclusive lease and always releases it',async()=>{
 let ran=0,released=0;
 const denied=()=>({acquired:false,release:()=>assert.fail('denied lease')});
 await assert.rejects(withSmokeLease('/data',denied,()=>{ran++;}),/bloqueada/);
 assert.equal(ran,0);
 const granted=()=>({acquired:true,release:()=>released++});
 assert.equal(await withSmokeLease('/data',granted,async()=>{ran++;return 'ok';}),'ok');
 await assert.rejects(withSmokeLease('/data',granted,async()=>{throw Error('fixture');}),/fixture/);
 assert.equal(ran,1);assert.equal(released,2);
});
