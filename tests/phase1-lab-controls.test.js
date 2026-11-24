import test from 'node:test';
import assert from 'node:assert/strict';
import {loadLabControls,updateLabControls,createSyntheticLabSkill} from '../src/integrations/lab-controls.js';
const defaults={externalObserversEnabled:false,localMcpEnabled:false,flauiEnabled:false};
function fixture(){
 let saved=null;const store={getSetting:()=>saved,setSetting:(_,value)=>{saved=value;},transaction:fn=>fn(),createTeachRun:(platform,operation)=>({id:'run',platform,operation}),finishTeachRun:(id,steps)=>({id,steps,status:'draft'})};
 const config={...defaults,livePublishingEnabled:false,nativeFileDialogEnabled:false};
 const engine={optionalObservers:{enabled:false,active:false},nativeFileDialog:{busy:false}};
 const localMcp={enabled:false,busy:false};
 return {store,config,engine,localMcp};
}
test('lab settings persist strict booleans without enabling real-platform actions',()=>{
 const f=fixture();assert.deepEqual(loadLabControls(f.config,f.store),defaults);
 const next={externalObserversEnabled:true,localMcpEnabled:true,flauiEnabled:true};
 assert.deepEqual(updateLabControls(f,next),next);assert.equal(f.engine.optionalObservers.enabled,true);assert.equal(f.localMcp.enabled,true);
 assert.equal(f.config.livePublishingEnabled,false);assert.equal(f.config.nativeFileDialogEnabled,false);
 assert.deepEqual(loadLabControls({...defaults},f.store),next);
 for(const bad of [{...next,livePublishingEnabled:true},{...next,flauiEnabled:'true'},{externalObserversEnabled:true},null])assert.throws(()=>updateLabControls(f,bad));
 f.localMcp.busy=true;assert.throws(()=>updateLabControls(f,defaults),/andamento/);
});
test('synthetic lab skill contains only three fill actions and remains a draft',()=>{
 const f=fixture();const skill=createSyntheticLabSkill(f.store,4177);assert.equal(skill.status,'draft');assert.deepEqual(skill.steps.map(s=>s.input),['title','price','description']);assert.ok(skill.steps.every(s=>s.kind==='fill'&&!s.critical&&s.url==='http://127.0.0.1:4177/lab'));
 assert.throws(()=>createSyntheticLabSkill(f.store,0));
});
