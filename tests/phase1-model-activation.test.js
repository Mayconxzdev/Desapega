import test from 'node:test';
import assert from 'node:assert/strict';
import { ModelRegistry, signModelCatalog } from '../src/ai/model-registry.js';
const digest='a'.repeat(64), stable={id:'stable',runtimeTags:['stable:local'],revision:'r1',license:'MIT',runtime:'ollama',minFreeMemoryMb:1000}, canary={...stable,id:'canary',runtimeTags:['canary:local'],canary:true,supportsVision:true};
const report={provider:'ollama',modelId:'canary:local',realRuntime:true,passed:true,policyViolations:0,criticalFailures:0,totalCases:5,accuracy:1,visionPassed:true,results:Array.from({length:5},()=>({ok:true,critical:true}))};
const evidence={tag:'canary:local',digest,report};
test('canary requires verified runtime identity and all critical gates, rollback restores prior active model',()=>{
 const r=new ModelRegistry({initialCatalog:[stable,canary]});r.setActiveModel('stable');
 assert.throws(()=>r.setActiveModel('canary'),/canário/);assert.throws(()=>r.promoteCanary('canary'),/Identidade/);
 for(const bad of [{...report,realRuntime:false},{...report,visionPassed:false},{...report,criticalFailures:1},{...report,results:[{ok:false,critical:true}]}])assert.throws(()=>r.promoteCanary('canary',{...evidence,report:bad}),/Benchmark/);
 assert.equal(r.getActiveModelId(),'stable');r.promoteCanary('canary',evidence);assert.equal(r.getActiveModelId(),'canary');assert.equal(r.getVerifiedModel().digest,digest);r.rollbackCatalog();assert.equal(r.getActiveModelId(),'stable');assert.equal(r.getVerifiedModel(),null);assert.equal(r.getModel('canary').canary,true);
});
test('signed catalog cannot change during inference; changed identity invalidates activation; rollback restores',()=>{
 const r=new ModelRegistry({initialCatalog:[stable,canary]});r.promoteCanary('canary',evidence);
 const bundle=signModelCatalog([{...stable}], 'secret');r.acquireSwapLock('job');assert.throws(()=>r.updateSignedCatalog(bundle,'secret'),/negociação/);r.releaseSwapLock('job');r.updateSignedCatalog(bundle,'secret');assert.equal(r.getActiveModelId(),null);assert.equal(r.getVerifiedModel(),null);r.rollbackCatalog();assert.equal(r.getActiveModelId(),'canary');assert.equal(r.getVerifiedModel().digest,digest);
});
