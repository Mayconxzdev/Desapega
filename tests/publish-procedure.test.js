import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {validatePublishProcedure,verifyCommitTarget} from '../src/browser/publish-procedure.js';
import {replaySteps} from '../src/browser/replay.js';
test('publicação autorizada exige upload homologado, procedimento revisado, mídia local e único commit final',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-procedure-'));
 try{
  const file=path.join(dir,'12345678-1234-1234-1234-123456789abc.jpg');
  fs.writeFileSync(file,Buffer.from([255,216,255]));
  const url='https://www.facebook.com/marketplace/create/item';
  const steps=['title','price','description','photos'].map(input=>({kind:input==='photos'?'upload':'fill',input,selector:{css:'#'+input},url}));
  steps.push({kind:'click',critical:true,selector:{name:'Publicar',css:'#publish'},url});
  const skill={platform:'facebook',operation:'publish',status:'reviewed',steps};
  const params={title:'Fixture',price:100,description:'Fixture de teste',photos:[file]};
  const authorization={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
  const opts={platform:'facebook',skill,params,authorization,uploadsDir:dir};
  assert.equal(validatePublishProcedure(opts),true);
  assert.equal(validatePublishProcedure({...opts,authorization:{...authorization,homologatedOperations:['publish']}}),false);
  assert.equal(validatePublishProcedure({...opts,skill:{...skill,status:'draft'}}),false);
  assert.equal(validatePublishProcedure({...opts,params:{...params,photos:[path.join(dir,'..','private.jpg')]}}),false);
  assert.equal(validatePublishProcedure({...opts,skill:{...skill,steps:[...steps,{kind:'click',url,selector:{name:'Turbinar'}}]}}),false);
  const order=[];
  const field={count:async()=>1,fill:async()=>order.push('fill'),setInputFiles:async()=>order.push('upload'),click:async()=>order.push('click'),evaluate:async()=>true};
  const page={url:()=>url,locator:(sel)=>sel.includes('captcha')?{count:async()=>0}:sel==='body'?{innerText:async()=>'Fixture de anúncio'}:field};
  // Fake page only: no network, no authenticated account, no real posting.
  const engine={resolveWithRecovery:async()=>({locator:field})};
  const res=await replaySteps(page,{platform:'facebook',steps,params,engine,authorizedPublish:true,beforeCommit:async()=>order.push('ledger')});
  // The security detector must not treat the fake page as a CAPTCHA.
  assert.equal(res.status,'replayed');
  assert.deepEqual(order,['fill','fill','fill','upload','ledger','click']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
