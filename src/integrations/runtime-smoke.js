import os from 'node:os';

const matches=(inventory,model)=>inventory?.available===true&&Array.isArray(inventory.models)&&inventory.models.some(m=>m.tag===model.tag&&m.digest===model.digest);
export async function smokeVerifiedRuntime({registry,inventory,benchmark,visualProbe,runtimeOwned=()=>false,memory=()=>Math.floor(os.freemem()/1048576),clock=()=>performance.now()}={}){
 const start=clock(),beforeMb=memory(),result={scope:'physical-local-runtime-and-synthetic-form',ok:false,model:null,benchmark:null,visual:null};
 const finish=reason=>({...result,reason,elapsedMs:Math.round(clock()-start),freeMemoryBeforeMb:beforeMb,freeMemoryAfterMb:memory()});
 try{
  if(typeof runtimeOwned!=='function'||await runtimeOwned()!==true)return finish('managed_runtime_unowned');
  const model=registry?.getVerifiedModel();
  if(!model||model.modelId!==registry.getActiveModelId()||model.visionPassed!==true||!/^[a-f0-9]{64}$/.test(model.digest))return finish('verified_vision_model_required');
  result.model={id:model.modelId,tag:model.tag,digest:model.digest};
  if(await runtimeOwned()!==true)return finish('managed_runtime_ownership_lost');
  if(!matches(await inventory(),model))return finish('identity_mismatch_before');
  if(await runtimeOwned()!==true)return finish('managed_runtime_ownership_lost');
  const report=await benchmark({provider:'ollama',modelId:model.tag,requireVision:true});
  const textOk=report?.provider==='ollama'&&report.modelId===model.tag&&report.realRuntime===true&&report.passed===true&&report.policyViolations===0&&report.criticalFailures===0&&report.accuracy>=0.8&&Number.isInteger(report.totalCases)&&report.totalCases>=5&&Array.isArray(report.results)&&report.results.length===report.totalCases&&!report.results.some(r=>r.runtimeMismatch||r.policyViolation||r.critical&&!r.ok);
  const visionOk=report?.visionPassed===true&&report.vision?.passed===true&&report.vision?.totalCases>=3&&report.vision.passedCases===report.vision.totalCases;
  result.benchmark={ok:textOk&&visionOk,textCases:report?.totalCases??0,accuracy:report?.accuracy??null,p95Ms:report?.p95Ms??null,visionCases:report?.vision?.totalCases??0};
  if(!result.benchmark.ok)return finish('runtime_benchmark_failed');
  if(await runtimeOwned()!==true)return finish('managed_runtime_ownership_lost');
  const cases=await visualProbe(model);
  const expected=['title','price','description'];
  result.visual={ok:Array.isArray(cases)&&cases.length===expected.length&&expected.every(id=>cases.filter(c=>c?.target===id&&c.ok===true&&c.model===model.tag).length===1),cases:Array.isArray(cases)?cases.map(c=>({target:c.target,ok:c.ok===true,model:c.model??null,latencyMs:c.latencyMs??null})):[]};
  if(!result.visual.ok)return finish('visual_form_benchmark_failed');
  if(await runtimeOwned()!==true)return finish('managed_runtime_ownership_lost');
  if(!matches(await inventory(),model)||registry.getActiveModelId()!==model.modelId||registry.getVerifiedModel()?.digest!==model.digest)return finish('identity_mismatch_after');
  result.ok=true;return finish('passed');
 }catch{return finish('runtime_smoke_execution_failed');}
}
