import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {locateWithTestingLibrary} from '../src/automation/semantic-library.js';
import {HybridAutomationEngine} from '../src/automation/router.js';
test('recuperação semântica independente atua em DOM real e rejeita campos ambíguos',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
 const page=await browser.newPage();
 await page.route('http://127.0.0.1:4177/lab',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:'<label for="new-amount">Preço de venda</label><input id="new-amount" type="number">'}));
 await page.goto('http://127.0.0.1:4177/lab');
 const step={kind:'fill',input:'price',selector:{css:'#old-price'}};
 const direct=await locateWithTestingLibrary(page,step,'lab');
 assert.ok(direct);
 assert.equal(direct.source,'testing_library_dom');
 const engine=new HybridAutomationEngine({config:{}});
 const recovered=await engine.resolveWithRecovery(page,step,{platform:'lab'});
 assert.equal(recovered.source,'testing_library_dom');
 await recovered.locator.fill('3000');
 assert.equal(await page.locator('#new-amount').inputValue(),'3000');
 await page.setContent('<label for="a">Preço</label><input id="a"><label for="b">Preço</label><input id="b">');
 assert.equal(await locateWithTestingLibrary(page,step,'lab'),null);
 assert.equal(await locateWithTestingLibrary(page,{...step,critical:true},'lab'),null);
 }finally{await browser.close();}
});
