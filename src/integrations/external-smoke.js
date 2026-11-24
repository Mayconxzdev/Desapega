import {launchObserver,OptionalObservers} from '../automation/optional-observers.js';
import {LocalMcpIntegrations} from './local-mcp.js';

const CASES=Object.freeze([
 {target:'price',fields:[{ref:'F1',label:'Título do produto'},{ref:'F2',label:'Preço de venda'},{ref:'F3',label:'Descrição'}],expected:'F2'},
 {target:'title',fields:[{ref:'F1',label:'Preço de venda'},{ref:'F2',label:'Descrição do produto'},{ref:'F3',label:'Nome do produto'}],expected:'F3'},
 {target:'price',fields:[{ref:'F1',label:'Preço de venda'},{ref:'F2',label:'Preço de venda'}],expected:null},
]);
export async function smokeExternalIntegrations({dataDir,registry,inventory,runtimeOwned=()=>false,runner=launchObserver,observers=null,mcp=null}={}){
 const scope='synthetic-sdk-smoke-only';
 if(typeof runtimeOwned!=='function'||await runtimeOwned()!==true)return {scope,model:null,ok:false,reason:'managed_runtime_unowned',report:[]};
 const adapters=observers||new OptionalObservers({dataDir,enabled:true,registry,inventory,runtimeOwned});
 const connectors=mcp||new LocalMcpIntegrations({dataDir,enabled:true});
 const report=[];let model=null;
 try{const selected=registry?.getVerifiedModel?.();const local=await inventory?.();if(selected&&selected.modelId===registry.getActiveModelId()&&selected.visionPassed===true&&local?.available&&local.models.some(m=>m.tag===selected.tag&&m.digest===selected.digest))model=selected;}catch{}
 for(const provider of ['stagehand','midscene','browseruse','skyvern']){
  if(await runtimeOwned()!==true)return {scope,model:model?.tag??null,ok:false,reason:'managed_runtime_ownership_lost',report};
  if(!adapters.installed(provider)){report.push({provider,ok:false,reason:'package_missing'});continue;}
  if(!model){report.push({provider,ok:false,reason:'verified_local_vision_model_missing'});continue;}
  const cases=[];
  for(const item of CASES){
   if(await runtimeOwned()!==true){cases.push({target:item.target,expected:item.expected,ok:false,reason:'managed_runtime_ownership_lost'});break;}
   try{const start=performance.now();const result=await runner({provider,root:adapters.root,model:model.tag,target:item.target,fields:item.fields},{timeoutMs:30000});cases.push({target:item.target,expected:item.expected,received:result?.reference??null,ok:result?.provider===provider&&result.reference===item.expected,latencyMs:Math.round(performance.now()-start)});}
   catch{cases.push({target:item.target,expected:item.expected,ok:false,reason:'sdk_execution_failed'});}
  }
  report.push({provider,ok:cases.every(c=>c.ok),cases});
 }
 for(const provider of ['marketplace','browserlearn']){try{const result=await connectors.probe(provider);report.push({provider,ok:result?.provider===provider&&result.ok===true,scope:result?.scope});}catch{report.push({provider,ok:false,reason:'mcp_probe_failed'});}}
 return {scope,model:model?.tag??null,ok:report.length===6&&report.every(r=>r.ok),report};
}

/** A failed lease must never open or modify the production database. */
export async function withSmokeLease(dataDir,acquire,run){
 const lease=acquire(dataDir);
 if(lease?.acquired!==true)throw Error('Desapega em execução ou pasta de dados bloqueada. Encerre a outra instância.');
 try{return await run();}finally{lease.release();}
}
