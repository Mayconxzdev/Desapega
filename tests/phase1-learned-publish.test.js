import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {Store} from '../src/store.js';
import {createAdapter} from '../src/platforms/adapters.js';
import {getPlatform} from '../src/platforms/registry.js';
import {PublishProcedureMemory} from '../src/browser/publish-procedure-memory.js';

test('verified publication compiles reusable parameterized procedure; cache survives restart and rejects drift',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-procedure-'));
 let store,browser;
 try{
  store=new Store(dir);
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);
  const photo=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');
  fs.writeFileSync(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=','base64'));
  for(const platform of ['olx','facebook']){
   const p=getPlatform(platform),ctx=await browser.newContext(),page=await ctx.newPage();
   let draft,submitted=0,revision=0,mode='valid',listing,titleLabel='Título';
   const form=()=>['title','price','description','photos'].map((key,i)=>{
    const id='field'+revision+i,label=[titleLabel,'Preço','Descrição','Fotos'][i];
    return '<label for="'+id+'">'+label+'</label>'+(i===2?'<textarea id="'+id+'" required></textarea>':'<input id="'+id+'" '+(i===3?'type="file" ':'')+'required>');
   }).join('');
   await ctx.route('**/*',r=>{
    const u=r.request().url();let body;
    if(u===p.publishUrl)body=form()+(mode==='unknown'?'<label for="other">Categoria</label><select id="other" required><option></option></select>':'')+'<button onclick="location.href='+ "'"+listing+"'"+'">Publicar</button>';
    else if(u===listing){submitted++;body='<p>Fixture</p>';}
    else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a>'+(mode==='uncertain'?'':'<div data-testid="listing-item" data-status="active"><a href="'+listing+'"><h2>'+draft.title+'</h2></a><span>R$ '+draft.priceCents/100+',00</span></div>');
    else return r.abort();
    return r.fulfill({contentType:'text/html; charset=utf-8',body});
   });
   const auth={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
   const adapter=()=>createAdapter(platform,{store,dataDir:dir,config:{dataDir:dir},operationAuthorizationPolicy:(id,o)=>({allowed:id===platform&&['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage'].includes(o),mode:'intercepted-fixture'})});
   const run=async n=>{
    draft={title:'Celular QA exclusivo '+n,priceCents:(2000+n)*100,description:'Descrição privada QA '+n,photos:[photo]};
    listing=platform==='facebook'?'https://www.facebook.com/marketplace/item/'+(123456780+n):'https://www.olx.com.br/d/celular-'+(123456780+n);
    await page.goto(p.publishUrl);
    return adapter().publish({page,draft,...auth,fallbackToAssisted:true,beforeCommit:async()=>{}});
   };
   let result=await run(1);assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'discovered');
   let rows=store.getSetting('automation.publish-procedures.v1',[]).filter(x=>x.platform===platform);
   assert.equal(rows.length,1);assert.equal(rows[0].state,'qualified');assert.equal(rows[0].revision,1);
   assert.doesNotMatch(JSON.stringify(rows),/Celular QA|Descrição privada|2001|12345678-1234/);
   store.close();store=new Store(dir);
   result=await run(2);assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'learned');
   mode='unknown';result=await run(3);assert.equal(result.status,'assisted_required');assert.equal(submitted,2);
   rows=store.getSetting('automation.publish-procedures.v1',[]).filter(x=>x.platform===platform);
   assert.equal(rows[0].state,'quarantined');
   mode='uncertain';revision=1;result=await run(4);assert.equal(result.status,'awaiting_verification');assert.equal(submitted,3);
   rows=store.getSetting('automation.publish-procedures.v1',[]).filter(x=>x.platform===platform);assert.equal(rows.length,1);
   mode='valid';result=await run(5);assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'discovered');
   rows=store.getSetting('automation.publish-procedures.v1',[]).filter(x=>x.platform===platform);assert.deepEqual(rows.map(x=>[x.revision,x.state]),[[1,'quarantined'],[2,'qualified']]);assert.equal(submitted,4);
   titleLabel='Title';
   result=await run(6);assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'discovered');
   titleLabel='Título';
   result=await run(7);assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'learned-rollback');
   rows=store.getSetting('automation.publish-procedures.v1',[]).filter(x=>x.platform===platform);
   assert.equal(rows.at(-1).state,'qualified');assert.equal(rows.at(-1).revision,4);assert.equal(submitted,6);
   await ctx.close();
  }
 }finally{await browser?.close();store?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('procedure memory accepts only bounded declarative fields and verified effects',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-procedure-negative-'));const store=new Store(dir);
 try{const memory=new PublishProcedureMemory(store);const ir={schemaVersion:1,operation:'publish',platform:'olx',fields:[{input:'title',kind:'fill',label:'Título'},{input:'price',kind:'fill',label:'Preço'},{input:'description',kind:'fill',label:'Descrição'},{input:'photos',kind:'upload',label:'Fotos'}],commitLabel:'Publicar',secret:'ignore this field'};
 const evidence={verified:true,listingId:'123456789',listingUrl:'https://www.olx.com.br/d/test-123456789'};
 assert.equal(memory.remember(ir,{verified:false}),false);
 assert.equal(memory.remember(ir,{...evidence,listingId:'different'}),false);
 assert.equal(memory.remember({...ir,commitLabel:'Comprar'},evidence),false);
 assert.equal(memory.remember({...ir,fields:ir.fields.map((f,i)=>i===1?{...f,label:'Preço mínimo'}:f)},evidence),false);
 assert.equal(memory.remember(ir,evidence),true);
 const saved=store.getSetting('automation.publish-procedures.v1',[]);assert.equal(saved.length,1);assert.doesNotMatch(JSON.stringify(saved),/ignore this field|fixture|123456789/);
 assert.equal(memory.latest(memory.rows(),'facebook'),null);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
