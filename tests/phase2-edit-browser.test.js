import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {getPlatform} from '../src/platforms/registry.js';
import {listingIdentity} from '../src/platforms/listing-evidence.js';
import {safeEditUrl,editPatch,updateVerifiedEdit,inspectVerifiedEdit} from '../src/platforms/edit-runtime.js';
const require=createRequire(import.meta.url);
const executable=process.env.DESAPEGA_CHROMIUM_PATH;
const cases=[['olx','https://www.olx.com.br/d/celular-123456789','https://www.olx.com.br/editar/123456789'],['facebook','https://www.facebook.com/marketplace/item/123456789','https://www.facebook.com/marketplace/edit/123456789']];
test('edit refuses cross-domain, mismatched listing identity and sensitive patches',()=>{
 for(const [platform,listing,edit] of cases){assert.equal(safeEditUrl(platform,edit,listing),edit);assert.equal(safeEditUrl(platform,edit.replace('123456789','987654321'),listing),null);assert.equal(safeEditUrl(platform,'https://example.test/editar/123456789',listing),null);assert.equal(safeEditUrl(platform,edit+'?id=987654321',listing),null);assert.equal(listingIdentity(platform,edit),null);}
 assert.throws(()=>editPatch({priceCents:1.5}),/Preço inválido/);assert.throws(()=>editPatch({boost:true}),/Campos/);assert.throws(()=>editPatch({description:'Rua Exemplo 12'}),/Dados pessoais/);
});
async function fakeSite(browser,platform,listing,editor,{persist=true,ambiguous=false,wrongLink=false}={}){
 const page=await browser.newPage();const home=getPlatform(platform).sellingUrl;let current=home,price='1800.00',saves=0;
 const card=(id,link)=>'<div data-listing-id="'+id+'"><a href="'+listing+'">iPhone 13</a><a href="'+link+'">Editar</a></div>';
 const homeMarkup=()=>card('123456789',wrongLink?editor.replace('123456789','987654321'):editor)+(ambiguous?card('copy',editor):'');
 const form=()=>'<label>Preço<input type="number" id="price" value="'+price+'"></label><button onclick="window.saved=document.getElementById(\'price\').value">Salvar alterações</button>';
 await page.setContent(homeMarkup());
 const facade={url:()=>current,title:()=>page.title(),locator:(...a)=>page.locator(...a),getByLabel:(...a)=>page.getByLabel(...a),getByRole:(...a)=>page.getByRole(...a),async goto(url){assert.ok([home,editor].includes(url));if(current===editor){const saved=await page.evaluate(()=>window.saved);if(saved!==undefined){saves++;if(persist)price=saved;await page.evaluate(()=>{delete window.saved;});}}current=url;await page.setContent(url===home?homeMarkup():form());}};
 return {page:facade,actual:page,get price(){return price;},get saves(){return saves;}};
}
test('real Chromium edits fixture forms on both platforms and independently reopens them',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());
 for(const [platform,listing,editor] of cases){const site=await fakeSite(browser,platform,listing,editor);let commits=0;
  const result=await updateVerifiedEdit({page:site.page,platform,listingUrl:listing,listingId:'a',patch:{priceCents:165050},beforeCommit:async()=>{commits++;}});
  assert.equal(result.verified,true);assert.equal(site.price,'1650.50');assert.equal(site.saves,1);assert.equal(commits,1);
  await site.page.goto(getPlatform(platform).sellingUrl);assert.equal((await inspectVerifiedEdit({page:site.page,platform,listingUrl:listing,patch:{priceCents:165050}})).verified,true);
  await site.page.goto(getPlatform(platform).sellingUrl);const repeat=await updateVerifiedEdit({page:site.page,platform,listingUrl:listing,listingId:'a',patch:{priceCents:165050},beforeCommit:async()=>assert.fail('no second save')});assert.equal(repeat.deduplicated,true);assert.equal(site.saves,1);await site.actual.close();
 }
});
test('real Chromium blocks duplicate or wrong card, and reports unpersisted edit as uncertain',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());
 for(const [platform,listing,editor] of cases){for(const options of [{ambiguous:true},{wrongLink:true},{persist:false}]){const site=await fakeSite(browser,platform,listing,editor,options);let commits=0;const result=await updateVerifiedEdit({page:site.page,platform,listingUrl:listing,listingId:'a',patch:{priceCents:150000},beforeCommit:async()=>{commits++;}});assert.equal(result.verified,false);assert.equal(result.status,options.persist===false?'awaiting_verification':'assisted_required');assert.equal(commits,options.persist===false?1:0);assert.equal(site.saves,options.persist===false?1:0);assert.equal(site.price,'1800.00');await site.actual.close();}}
});
