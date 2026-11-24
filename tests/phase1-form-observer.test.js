import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chooseObservedField,locateWithFormObserver} from '../src/automation/form-observer.js';
import {verifyReplayTarget,verifyReplayResult} from '../src/browser/target-verifier.js';
const field=(css,human,technical=[])=>({css,human:[human],technical,tag:'input',type:'text'});
const title={kind:'fill',input:'title',selector:{label:'Título'}};
test('form observer rejects equal candidates, forbidden fields, unrelated inputs and critical actions',()=>{
 const a=field('#new','Nome do aparelho'),b=field('#other','Título');
 assert.equal(chooseObservedField([a],title),a);assert.equal(chooseObservedField([a,b],title),null);
 assert.equal(chooseObservedField([field('#pwd','Senha')],{kind:'fill',selector:{label:'Senha'}}),null);
 assert.equal(chooseObservedField([field('#other','Valor mínimo')],{kind:'fill',input:'price'}),null);
 assert.equal(chooseObservedField([a],{...title,critical:true}),null);
 assert.equal(chooseObservedField([field('#other','Informações adicionais')],title),null);
});
test('observer revalidates exact field metadata and refuses changed or duplicate locators',async()=>{
 const a=field('#new','Nome do aparelho');
 for(const [count,current,expected] of [[1,[a],true],[2,[a],false],[1,[field('#new','Outro campo')],false]]){
  const locator={count:async()=>count,evaluateAll:async()=>current};
  const page={locator:css=>css.startsWith('input,')?{evaluateAll:async()=>[a]}:locator};
  assert.equal(Boolean(await locateWithFormObserver(page,title)),expected);
 }
});
const executable=process.env.DESAPEGA_CHROMIUM_PATH,require=createRequire(import.meta.url);
test('real browser: shadow DOM observation, field-type verification and postconditions',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.setContent('<div id="host"></div><label for="price">Preço</label><input id="price" type="number"><label for="pwd">Senha</label><input id="pwd" type="password"><select id="state"><option>Usado</option><option>Novo</option></select><button type="submit" id="publish">Publicar</button><button type="button" id="next">Continuar</button>');
 await page.evaluate(()=>document.getElementById('host').attachShadow({mode:'open'}).innerHTML='<label for="renamed">Nome do aparelho</label><input id="renamed">');
 const found=await locateWithFormObserver(page,title);assert.equal(found?.descriptor.css,'#renamed');assert.equal(await verifyReplayTarget(found.locator,title),true);await found.locator.fill('Celular de teste');assert.equal(await verifyReplayResult(found.locator,title,'Celular de teste'),true);assert.equal(await verifyReplayResult(found.locator,title,'Outro'),false);
 assert.equal(await verifyReplayTarget(page.locator('#pwd'),title),false);assert.equal(await verifyReplayTarget(page.locator('#publish'),{kind:'click',critical:false}),false);assert.equal(await verifyReplayTarget(page.locator('#next'),{kind:'click'}),true);
 const price=page.locator('#price');await price.fill('1234.50');assert.equal(await verifyReplayResult(price,{kind:'fill',input:'price'},'1234.5'),true);
 const select=page.locator('#state');await select.selectOption({label:'Novo'});assert.equal(await verifyReplayResult(select,{kind:'select'},'Novo'),true);assert.equal(await verifyReplayResult(select,{kind:'select'},'Usado'),false);
 await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<label for="other">Título</label><input id="other">'));assert.equal(await locateWithFormObserver(page,title),null);
});
