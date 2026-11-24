import test from 'node:test';
import assert from 'node:assert/strict';
import { safeChooserDescriptor,combineChooserSteps,uploadWithChooser } from '../src/browser/upload-executor.js';
const descriptor={role:'button',name:'Adicionar fotos',css:'#button'};
const files=['C:\\uploads\\a.jpg','C:\\uploads\\b.png'];
function fixture({ambiguous=false,invalid=false,wrong=false,multiple=true}={}){
 const calls=[];
 const trigger={count:async()=>ambiguous?2:1,evaluate:async()=>!invalid,click:async()=>{calls.push('click');}};
 const chooser={isMultiple:()=>multiple,setFiles:async photos=>{assert.deepEqual(photos,files);calls.push('setFiles');},element:()=>({evaluate:async()=>wrong?['a.jpg']:['a.jpg','b.png']})};
 const page={getByRole:()=>trigger,waitForEvent:async event=>{assert.equal(event,'filechooser');calls.push('armed');return chooser;}};
 return {page,calls};
}
test('only exact photo-picker button is accepted and paired with upload demonstration',()=>{
 assert.deepEqual(safeChooserDescriptor(descriptor),{role:'button',name:'Adicionar fotos'});
 assert.equal(safeChooserDescriptor({role:'button',name:'Publicar'}),null);
 assert.equal(safeChooserDescriptor({role:'link',name:'Adicionar fotos'}),null);
 const steps=combineChooserSteps([{kind:'click',selector:descriptor,url:'x'},{kind:'upload',selector:{css:'#input'},url:'x'}]);
 assert.equal(steps.length,1);assert.deepEqual(steps[0].chooserSelector,{role:'button',name:'Adicionar fotos'});
});
test('filechooser arms before click, uploads and verifies selected names; dry run never clicks',async()=>{
 const f=fixture();assert.equal((await uploadWithChooser(f.page,descriptor,files,{dryRun:true})).status,'dry_run_ok');assert.deepEqual(f.calls,[]);
 assert.deepEqual(await uploadWithChooser(f.page,descriptor,files),{status:'verified',executor:'browser-filechooser',count:2});
 assert.deepEqual(f.calls,['armed','click','setFiles']);
});
test('ambiguous or unsafe trigger never clicks',async()=>{
 for(const settings of [{ambiguous:true},{invalid:true}]){const f=fixture(settings);await assert.rejects(uploadWithChooser(f.page,descriptor,files),/não confirmado/);assert.deepEqual(f.calls,[]);}
});
test('uncertain result is not retried; single-file picker rejects multiple files',async()=>{
 const f=fixture({wrong:true});await assert.rejects(uploadWithChooser(f.page,descriptor,files),/incerto/);assert.deepEqual(f.calls,['armed','click','setFiles']);
 const single=fixture({multiple:false});await assert.rejects(uploadWithChooser(single.page,descriptor,files),/múltiplas/);assert.deepEqual(single.calls,['armed','click']);
});
