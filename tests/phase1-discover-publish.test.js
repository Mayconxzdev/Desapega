import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createAdapter} from '../src/platforms/adapters.js';
import {getPlatform} from '../src/platforms/registry.js';
import {discoverPublishProcedure} from '../src/browser/discover-publish.js';

test('browser discovers and publishes a complete authorized simple form without taught skill on both intercepted platforms',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-discovery-'));
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);
  const photo=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');
  fs.writeFileSync(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=','base64'));
  for(const platform of ['olx','facebook']){
   const p=getPlatform(platform),listing=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const ctx=await browser.newContext(),page=await ctx.newPage();let submitted=0,ledger=0,variant='valid';
   const form='<label for="a">Título</label><input id="a" required><label for="b">Preço</label><input id="b" required><label for="c">Descrição</label><textarea id="c" required></textarea><label for="d">Fotos</label><input id="d" type="file" required>';
   const button='<button id="publish" onclick="location.href='+ "'" +listing+"'"+'">Publicar</button>';
   await ctx.route('**/*',r=>{
    const u=r.request().url();let body;
    if(u===p.publishUrl)body=(variant==='accessible'?'<input aria-label="Título" required><input aria-label="Preço" required><textarea aria-label="Descrição" required></textarea><input type="file" aria-label="Fotos" required>':form)+(variant==='unknown'?'<label for="other">Categoria</label><select id="other" required><option></option></select>':variant==='ambiguous'?'<label for="x">Preço</label><input id="x">':variant.startsWith('condition')?'<label for="state">Condição</label><select id="state" required><option value="">Escolha</option><option value="used">Usado</option>'+(variant==='condition-duplicate'?'<option value="other">Usado</option>':'')+'</select>':'')+button;
    else if(u===listing){submitted++;body='<p>Fixture publicada</p>'; }
    else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a><div data-testid="listing-item" data-status="active"><a href="'+listing+'"><h2>Celular de laboratório</h2></a><span>R$ 3.000,00</span></div>';
    else return r.abort();
    return r.fulfill({contentType:'text/html; charset=utf-8',body});
   });
   const auth={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
   const a=createAdapter(platform,{dataDir:dir,config:{dataDir:dir},operationAuthorizationPolicy:(id,o)=>({allowed:id===platform&&['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage'].includes(o),mode:'intercepted-fixture'})});
   const draft={title:'Celular de laboratório',priceCents:300000,description:'Teste isolado',photos:[photo]};
   for(const bad of ['unknown','ambiguous']){
    variant=bad;await page.goto(p.publishUrl);
    assert.equal(await discoverPublishProcedure(page,platform),null);
    const result=await a.publish({page,draft,...auth,fallbackToAssisted:true,beforeCommit:()=>assert.fail('must not commit')});
    assert.equal(result.status,'assisted_required');assert.equal(await page.locator('#a').inputValue(),'');assert.equal(submitted,0);
   }
   variant='valid';await page.goto(p.publishUrl);
   const plan=await discoverPublishProcedure(page,platform);assert.equal(plan.status,'discovered');assert.equal(plan.steps.length,5);
   assert.equal(await page.locator('#a').inputValue(),'');
   const result=await a.publish({page,draft,...auth,beforeCommit:async()=>{ledger++;assert.equal(submitted,0);assert.equal(await page.locator('#a').inputValue(),draft.title);assert.equal(await page.locator('#b').inputValue(),'3000');assert.equal(await page.locator('#c').inputValue(),draft.description);assert.equal(await page.locator('#d').evaluate(el=>el.files.length),1);}});
   assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.evidence.verified,true);assert.equal(ledger,1);assert.equal(submitted,1);
   for(const [bad,condition] of [['condition',undefined],['condition','Novo'],['condition-duplicate','Usado']]){
    variant=bad;await page.goto(p.publishUrl);
    assert.equal(await discoverPublishProcedure(page,platform,{condition}),null);
    const denied=await a.publish({page,draft:{...draft,condition},...auth,fallbackToAssisted:true,beforeCommit:()=>assert.fail('must not commit')});
    assert.equal(denied.status,'assisted_required');assert.equal(await page.locator('#a').inputValue(),'');assert.equal(submitted,1);
   }
   variant='condition';await page.goto(p.publishUrl);
   const expanded=await discoverPublishProcedure(page,platform,{condition:'Usado'});assert.equal(expanded?.steps.length,6);
   const extra=await a.publish({page,draft:{...draft,condition:'Usado'},...auth,beforeCommit:async()=>{ledger++;assert.equal(await page.locator('#state').inputValue(),'used');}});
   assert.equal(extra.status,'published',JSON.stringify(extra));assert.equal(ledger,2);assert.equal(submitted,2);
   variant='accessible';await page.goto(p.publishUrl);
   const accessible=await a.publish({page,draft,...auth,beforeCommit:async()=>{ledger++;assert.equal(await page.getByLabel('Título').inputValue(),draft.title);assert.equal(await page.getByLabel('Preço').inputValue(),'3000');assert.equal(await page.getByLabel('Descrição').inputValue(),draft.description);assert.equal(await page.getByLabel('Fotos').evaluate(el=>el.files.length),1);}});
   assert.equal(accessible.status,'published',JSON.stringify(accessible));assert.equal(ledger,3);assert.equal(submitted,3);
   await ctx.close();
  }
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
});
