import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createAdapter} from '../src/platforms/adapters.js';
import {getPlatform} from '../src/platforms/registry.js';

test('multi-stage wizard carries explicit fields, supports conditional SPA and blocks loops or missing intermediate data',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-stages-'));
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);
  const photo=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');
  fs.writeFileSync(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=','base64'));
  for(const platform of ['olx','facebook']){
   const p=getPlatform(platform),second=p.publishUrl+'?step=2',third=p.publishUrl+'?step=3',final=p.publishUrl+'?step=4';
   const listing=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const ctx=await browser.newContext(),page=await ctx.newPage();let mode='multi',submits=0,commits=0,visits=0;
   const sel=(id,label,value,selected=false)=>'<label for="'+id+'">'+label+'</label><select id="'+id+'" required><option value="">Escolha</option><option value="ok" '+(selected?'selected':'')+'>'+value+'</option></select>';
   const cat=(selected=false)=>sel('cat','Categoria','Celulares',selected);
   const condition=(selected=false)=>sel('condition','Condição','Usado',selected);
   const brand=(selected=false)=>sel('brand','Marca','Apple',selected);
   const next=url=>'<button type="button" onclick="location.href=\''+url+'\'">Continuar</button>';
   const form='<label for="a">Título</label><input id="a" required><label for="b">Preço</label><input id="b" required><label for="c">Descrição</label><textarea id="c" required></textarea><label for="d">Fotos</label><input id="d" type="file" required><button type="button" onclick="location.href=\''+listing+'\'">Publicar</button>';
   await ctx.route('**/*',r=>{
    const u=r.request().url();let body;
    if(u===p.publishUrl)body=mode==='spa'?cat()+ '<template id="rest">'+condition(true)+brand(true)+form+'</template><script>document.querySelector("#cat").addEventListener("change",()=>document.body.append(document.querySelector("#rest").content.cloneNode(true)),{once:true})</script>':cat()+next(second);
    else if(u===second){visits++;body=mode==='loop'?cat()+next(second):mode==='unknown'?'<input required aria-label="Código">':condition()+next(third);}
    else if(u===third){visits++;body=brand()+next(final);}
    else if(u===final){visits++;body=cat(true)+condition(mode!=='wrong-final')+brand(true)+form;}
    else if(u===listing){submits++;body='<p>Fixture</p>';}
    else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a><div data-testid="listing-item" data-status="active"><a href="'+listing+'"><h2>Celular QA</h2></a><span>R$ 3.000,00</span></div>';
    else return r.abort();
    return r.fulfill({contentType:'text/html; charset=utf-8',body});
   });
   const a=createAdapter(platform,{dataDir:dir,config:{dataDir:dir},operationAuthorizationPolicy:(id,o)=>({allowed:id===platform&&['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage'].includes(o),mode:'intercepted-fixture'})});
   const auth={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
   const draft={title:'Celular QA',description:'Fixture',priceCents:300000,photos:[photo],category:'celulares',condition:'usado',brand:'apple'};
   for(const bad of ['loop','unknown','missing','wrong-final']){
    mode=bad;await page.goto(p.publishUrl);
    const r=await a.publish({page,draft:bad==='missing'?{...draft,condition:undefined}:draft,...auth,beforeCommit:()=>assert.fail('blocked must never commit')});
    assert.equal(r.status,'assisted_required',bad+JSON.stringify(r));assert.equal(submits,0);
   }
   for(const good of ['multi','spa']){
    mode=good;await page.goto(p.publishUrl);
    const r=await a.publish({page,draft,...auth,beforeCommit:async()=>{commits++;for(const id of ['cat','condition','brand'])assert.equal(await page.locator('#'+id).inputValue(),'ok');}});
    assert.equal(r.status,'published',good+JSON.stringify(r));assert.equal(r.procedureSource,'discovered-wizard');
   }
   assert.equal(submits,2);assert.equal(commits,2);assert.ok(visits<12);
   await ctx.close();
  }
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
});
