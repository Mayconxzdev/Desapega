import test from 'node:test';
import assert from 'node:assert/strict';
import {smokeVerifiedRuntime} from '../src/integrations/runtime-smoke.js';
const model={modelId:'fixture',tag:'fixture:local',digest:'a'.repeat(64),visionPassed:true};
const report={provider:'ollama',modelId:model.tag,realRuntime:true,passed:true,policyViolations:0,criticalFailures:0,accuracy:1,totalCases:5,results:Array.from({length:5},()=>({ok:true,critical:true})),visionPassed:true,vision:{passed:true,totalCases:3,passedCases:3}};
const cases=['title','price','description'].map(target=>({target,model:model.tag,ok:true}));
function fixture(overrides={}){return {registry:{getVerifiedModel:()=>model,getActiveModelId:()=>model.modelId},runtimeOwned:()=>true,inventory:async()=>({available:true,models:[{tag:model.tag,digest:model.digest}]}),benchmark:async()=>report,visualProbe:async()=>cases,...overrides};}
test('physical gate requires actual benchmark, matching runtime identity and every synthetic form target',async()=>{
 const result=await smokeVerifiedRuntime(fixture());assert.equal(result.ok,true);assert.equal(result.benchmark.textCases,5);assert.equal(result.visual.cases.length,3);
 for(const changed of [{...report,realRuntime:false},{...report,visionPassed:false},{...report,modelId:'wrong'},{...report,criticalFailures:1}])assert.equal((await smokeVerifiedRuntime(fixture({benchmark:async()=>changed,visualProbe:()=>assert.fail()}))).reason,'runtime_benchmark_failed');
 assert.equal((await smokeVerifiedRuntime(fixture({visualProbe:async()=>[cases[0],cases[0],cases[2]]}))).reason,'visual_form_benchmark_failed');
 assert.equal((await smokeVerifiedRuntime(fixture({visualProbe:async()=>cases.map(c=>({...c,model:'wrong'}))}))).ok,false);
});
test('physical gate detects identity change before and after inference',async()=>{
 let calls=0;const result=await smokeVerifiedRuntime(fixture({inventory:async()=>({available:true,models:[{tag:model.tag,digest:++calls===1?model.digest:'b'.repeat(64)}]})}));assert.equal(result.reason,'identity_mismatch_after');assert.equal(result.ok,false);
 assert.equal((await smokeVerifiedRuntime(fixture({inventory:async()=>({available:true,models:[]}),benchmark:()=>assert.fail()}))).reason,'identity_mismatch_before');
});

test('physical gate refuses an unowned Ollama before inventory, benchmark or visual inference',async()=>{
 let inventoryCalls=0,benchmarkCalls=0,visualCalls=0;
 const result=await smokeVerifiedRuntime(fixture({runtimeOwned:()=>false,inventory:async()=>{inventoryCalls++;return {available:true,models:[{tag:model.tag,digest:model.digest}]}},benchmark:async()=>{benchmarkCalls++;return report;},visualProbe:async()=>{visualCalls++;return cases;}}));
 assert.equal(result.ok,false);assert.equal(result.reason,'managed_runtime_unowned');assert.equal(inventoryCalls,0);assert.equal(benchmarkCalls,0);assert.equal(visualCalls,0);
});
