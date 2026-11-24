import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {HybridAutomationEngine} from '../src/automation/router.js';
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
  const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<label for="title">Título</label><input id="title"><label for="price">Preço</label><input id="price"><label for="description">Descrição</label><textarea id="description"></textarea><label for="photos">Fotos</label><input id="photos" type="file" multiple><button id="publish">Publicar</button><script>window.fixtureOrder=[];for(const id of ['title','price','description'])document.getElementById(id).addEventListener('input',()=>fixtureOrder.push('fill'));document.getElementById('photos').addEventListener('change',()=>fixtureOrder.push('upload'));document.getElementById('publish').addEventListener('click',()=>fixtureOrder.push('click'));</script>`}));
    await page.goto(url);
    const res=await replaySteps(page,{platform:'facebook',steps,params,engine:new HybridAutomationEngine(),authorizedPublish:true,beforeCommit:()=>page.evaluate(()=>fixtureOrder.push('ledger'))});
    assert.equal(res.status,'replayed');
    assert.deepEqual(await page.evaluate(()=>fixtureOrder),['fill','fill','fill','upload','ledger','click']);
  }finally{await browser.close();}
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
