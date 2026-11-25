import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createAdapter} from '../src/platforms/adapters.js';
import {getPlatform} from '../src/platforms/registry.js';
import {Store} from '../src/store.js';

test('category prelude transitions to a complete verified publication form, rejecting unsafe or ambiguous routes on both platforms',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-wizard-'));
 let store=new Store(dir);
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);
  const photo=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');
  fs.writeFileSync(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=','base64'));
  for(const platform of ['olx','facebook']){
   const p=getPlatform(platform),details=p.publishUrl+'?step=details',wrong=p.homepage+'?wrong=1';
   const listing=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const ctx=await browser.newContext(),page=await ctx.newPage();
   let variant='valid',transitions=0,submits=0,commits=0,categoryLabel='Categoria',title='Celular QA',price='3.000,00';
   const category=(selected=false)=>'<label for="cat">'+categoryLabel+'</label><select id="cat" required><option value="">Escolha</option><option value="phone" '+(selected?'selected':'')+'>Celulares</option><option value="other">Outros</option>'+(variant==='duplicate-category'?'<option value="dup">Celulares</option>':'')+'</select>';
   const form='<label for="a">Título</label><input id="a" required><label for="b">Preço</label><input id="b" required><label for="c">Descrição</label><textarea id="c" required></textarea><label for="d">Fotos</label><input id="d" type="file" required>';
   const button=(label,url,type='button')=>'<button type="'+type+'" onclick="location.href=\''+url+'\'">'+label+'</button>';
   await ctx.route('**/*',r=>{
    const u=r.request().url();let body;
    if(u===p.publishUrl)body=category()+ (variant==='unknown'?'<input required aria-label="Código">':'')+button('Avançar',variant==='wrong-route'?wrong:details,variant==='submit'?'submit':'button')+(variant==='duplicate-next'?button('Continuar',details):'');
    else if(u===details){transitions++;body=category(variant!=='wrong-category')+form+button('Publicar',listing);}
    else if(u===wrong){transitions++;body=category(true)+form+button('Publicar',listing);}
    else if(u===listing){submits++;body='<p>Fixture publicada</p>';}
    else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a><div data-testid="listing-item" data-status="active"><a href="'+listing+'"><h2>'+title+'</h2></a><span>R$ '+price+'</span></div>';
    else return r.abort();
    return r.fulfill({contentType:'text/html; charset=utf-8',body});
   });
   const auth={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
   const adapter=()=>createAdapter(platform,{store,dataDir:dir,config:{dataDir:dir},operationAuthorizationPolicy:(id,o)=>({allowed:id===platform&&['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage'].includes(o),mode:'intercepted-fixture'})});
   const draft={title:'Celular QA',priceCents:300000,description:'Teste isolado',photos:[photo],category:'Celulares'};
   for(const bad of ['duplicate-category','unknown','submit','duplicate-next','missing','invalid-photo','no-callback','wrong-category','wrong-route']){
    variant=bad;await page.goto(p.publishUrl);
    const input=bad==='missing'?{...draft,category:undefined}:bad==='invalid-photo'?{...draft,photos:['invalid']}:draft;
    const r=await adapter().publish({page,draft:input,...auth,fallbackToAssisted:true,...(bad==='no-callback'?{}:{beforeCommit:()=>assert.fail('must not commit')})});
    assert.equal(r.status,'assisted_required',bad+JSON.stringify(r));assert.equal(submits,0);
    if(!['wrong-category','wrong-route'].includes(bad))assert.equal(await page.locator('#cat').inputValue(),'');
   }
   assert.equal(transitions,2);
   variant='valid';await page.goto(p.publishUrl);
   const result=await adapter().publish({page,draft,...auth,beforeCommit:async()=>{commits++;assert.equal(await page.locator('#cat').inputValue(),'phone');assert.equal(await page.locator('#a').inputValue(),draft.title);assert.equal(await page.locator('#b').inputValue(),'3000');assert.equal(await page.locator('#d').evaluate(e=>e.files.length),1);}});
   assert.equal(result.status,'published',JSON.stringify(result));assert.equal(result.procedureSource,'discovered-wizard');assert.equal(result.evidence.verified,true);assert.equal(commits,1);assert.equal(submits,1);assert.equal(transitions,3);
   let rows=store.getSetting('automation.publish-wizards.v2',[]).filter(r=>r.platform===platform);
   assert.equal(rows.length,1);assert.equal(rows[0].state,'qualified');assert.doesNotMatch(JSON.stringify(rows),/Celular QA|Celulares|3000|123456789|step=details/);
   store.close();store=new Store(dir);
   title='Outro aparelho QA';price='2.500,00';await page.goto(p.publishUrl);
   const second=await adapter().publish({page,draft:{...draft,title,priceCents:250000,description:'Outro texto privado'},...auth,beforeCommit:async()=>{commits++;assert.equal(await page.locator('#a').inputValue(),title);assert.equal(await page.locator('#b').inputValue(),'2500');}});
   assert.equal(second.status,'published',JSON.stringify(second));assert.equal(second.procedureSource,'learned-wizard');assert.equal(commits,2);assert.equal(submits,2);
   categoryLabel='Category';await page.goto(p.publishUrl);
   const changed=await adapter().publish({page,draft:{...draft,title,priceCents:250000},...auth,beforeCommit:async()=>{commits++;}});
   assert.equal(changed.status,'published',JSON.stringify(changed));assert.equal(changed.procedureSource,'discovered-wizard');
   categoryLabel='Categoria';await page.goto(p.publishUrl);
   const rollback=await adapter().publish({page,draft:{...draft,title,priceCents:250000},...auth,beforeCommit:async()=>{commits++;}});
   assert.equal(rollback.status,'published',JSON.stringify(rollback));assert.equal(rollback.procedureSource,'learned-wizard-rollback');assert.equal(commits,4);assert.equal(submits,4);
   await ctx.close();
  }
 }finally{await browser.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
