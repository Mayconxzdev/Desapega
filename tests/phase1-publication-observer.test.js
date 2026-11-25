import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {getPlatform} from '../src/platforms/registry.js';
import {observePublicationField} from '../src/automation/publication-observer.js';
import {discoverPublishProcedure} from '../src/browser/discover-publish.js';

test('actual Chromium cooperates on id-less accessible publication controls without mutating the form',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  for(const platform of ['olx','facebook']){
   const ctx=await browser.newContext(),page=await ctx.newPage(),url=getPlatform(platform).publishUrl;
   await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<input aria-label="Título" required><input aria-label="Preço" required><textarea aria-label="Descrição" required></textarea><input type="file" aria-label="Fotos" required><button>Publicar</button>'}):r.abort());
   await page.goto(url);
   const found=await observePublicationField(page,platform,{kind:'fill',input:'title'});
   assert.ok(found);assert.ok(found.contributors.includes('testing_library_dom'),JSON.stringify(found.contributors));
   assert.ok(found.contributors.includes('chromium_cdp_accessibility'),JSON.stringify(found.contributors));
   const procedure=await discoverPublishProcedure(page,platform);
   assert.equal(procedure?.steps.length,5);
   assert.equal(await page.getByLabel('Título').inputValue(),'');
   assert.equal(await page.getByLabel('Fotos').evaluate(el=>el.files.length),0);
   await page.evaluate(()=>{const duplicate=document.createElement('input');duplicate.setAttribute('aria-label','Título');document.body.append(duplicate);});
   assert.equal(await discoverPublishProcedure(page,platform),null);
   await ctx.close();
  }
 }finally{await browser.close();}
});

test('native wrapping labels and aria-labelledby without field ids work and competing id-less controls block discovery',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  for(const platform of ['olx','facebook']){
   const ctx=await browser.newContext(),page=await ctx.newPage(),url=getPlatform(platform).publishUrl;
   await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<form><label>Título<input required></label><span id="price-label">Preço</span><input aria-labelledby="price-label" required><label>Descrição<textarea required></textarea></label><label>Fotos<input type="file" required></label><button>Publicar</button></form>'}):r.abort());
   await page.goto(url);
   const skill=await discoverPublishProcedure(page,platform);
   assert.equal(skill?.steps.length,5);
   for(const step of skill.steps.slice(0,-1))assert.equal(await page.locator(step.selector.css).count(),1);
   assert.equal(await page.getByLabel('Título',{exact:true}).inputValue(),'');
   // A second semantically identical field lacking technical identifiers is still ambiguity.
   await page.evaluate(()=>{document.querySelector('form').insertAdjacentHTML('beforeend','<label>Título<input></label>');});
   assert.equal(Boolean(await observePublicationField(page,platform,{kind:'fill',input:'title'})),false);
   assert.equal(await discoverPublishProcedure(page,platform),null);
   await ctx.close();
  }
 }finally{await browser.close();}
});
test('same-position replacement during cooperative observation invalidates the generation',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
  const ctx=await browser.newContext(),page=await ctx.newPage(),url=getPlatform('olx').publishUrl;
  await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<input id="title" aria-label="Título">'}):r.abort());await page.goto(url);
  const original=page.evaluate.bind(page);let replaced=false;
  page.evaluate=async(...args)=>{
   if(!replaced&&typeof args[0]==='string'&&args[0].includes('queryAllByLabelText')){
    replaced=true;
    await original(()=>{const x=document.querySelector('#title');x.replaceWith(x.cloneNode(true));});
   }
   return original(...args);
  };
  const result=await observePublicationField(page,'olx',{kind:'fill',input:'title'});
  assert.equal(replaced,true);assert.equal(Boolean(result),false);
  await ctx.close();
 }finally{await browser.close();}
});
