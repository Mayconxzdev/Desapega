import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {createAdapter} from '../src/platforms/adapters.js';
import {getPlatform} from '../src/platforms/registry.js';
test('publicação e verificação independente de OLX e Facebook em Chromium real com páginas de teste interceptadas',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-publish-browser-'));
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);
  const photo=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');
  fs.writeFileSync(photo,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1cAAAAASUVORK5CYII=','base64'));
  for(const platform of ['olx','facebook']){
   const p=getPlatform(platform),listing=platform==='facebook'?'https://www.facebook.com/marketplace/item/123456789':'https://www.olx.com.br/d/celular-123456789';
   const ctx=await browser.newContext();
   const page=await ctx.newPage();let submitted=0,ledger=0;
   await ctx.route('**/*',r=>{
    const u=r.request().url();
    let body;
    if(u===p.publishUrl) body='<input id="title"><input id="price"><textarea id="description"></textarea><input id="photos" type="file"><button id="publish" onclick="location.href='+ "'" +listing+"'"+'">Publicar</button>';
    else if(u===listing){submitted++;body='<p>Publicado na fixture</p>';}
    else if(u===p.sellingUrl)body='<div data-testid="user-menu"></div><a href="/marketplace/you/selling">Meus anúncios</a><div data-testid="listing-item" data-status="active"><a href="'+listing+'"><h2>Celular de laboratório</h2></a><span>R$ 3.000,00</span></div>';
    else return r.abort();
    return r.fulfill({contentType:'text/html; charset=utf-8',body});
   });
   const auth={approved:true,validatedAdapter:true,complianceApproved:true,livePublishingEnabled:true,homologatedOperations:['publish','uploadPhotos']};
   const skill={platform,operation:'publish',status:'reviewed',steps:['title','price','description','photos'].map(input=>({input,kind:input==='photos'?'upload':'fill',selector:{css:'#'+input},url:p.publishUrl}))};
   skill.steps.push({kind:'click',critical:true,selector:{name:'Publicar',css:'#publish'},url:p.publishUrl});
   await page.goto(p.publishUrl);
   const a=createAdapter(platform,{dataDir:dir,config:{dataDir:dir},operationAuthorizationPolicy:(p,o)=>({allowed:p===platform&&['publish','uploadPhotos','prepareForm','listListings','verifyOperation','inspectCurrentPage'].includes(o),mode:'intercepted-fixture'})});
   const result=await a.publish({page,skill,draft:{title:'Celular de laboratório',priceCents:300000,description:'Teste isolado',photos:[photo]},...auth,beforeCommit:()=>{ledger++;assert.equal(submitted,0);}});
   assert.equal(result.status,'published',JSON.stringify(result));
   assert.equal(result.evidence.verified,true);assert.equal(result.listingUrl,listing);assert.equal(ledger,1);assert.equal(submitted,1);
   await ctx.close();
  }
 }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
});
