import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { HybridAutomationEngine } from '../src/automation/router.js';
import { verifyReplayTarget, verifyReplayResult } from '../src/browser/target-verifier.js';

const executable=process.env.DESAPEGA_CHROMIUM_PATH;
const require=createRequire(import.meta.url);

test('production hybrid router recovers a renamed field in Chromium without invoking AI', {skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
 const browser=await chromium.launch({executablePath:executable,headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.setContent('<label for="renamed">Nome do aparelho</label><input id="renamed">');
 const healed=[];
 const engine=new HybridAutomationEngine({aiRouter:{suggestSelector(){throw Error('AI should not be called');}}});
 const step={kind:'fill',input:'title',selector:{css:'#obsolete',label:'Título'}};
 const result=await engine.resolveWithRecovery(page,step,{platform:'unknown',onSkillHealed:(_step,descriptor)=>healed.push(descriptor)});
 assert.equal(result.tier,'semantic');
 assert.equal(result.usedAi,false);
 assert.equal(healed.length,1);
 assert.equal(await verifyReplayTarget(result.locator,step),true);
 await result.locator.fill('Aparelho de teste');
 assert.equal(await verifyReplayResult(result.locator,step,'Aparelho de teste'),true);
 assert.equal(await page.locator('#renamed').inputValue(),'Aparelho de teste');
 assert.equal(engine.getRuntimeStatus().recovery.some(x=>x.successes>0),true);
 const cached=await engine.resolveWithRecovery(page,step,{platform:'unknown'});
 assert.equal(cached.source,'cached_healed');
});

test('production hybrid router stops for security challenge and missing critical target', {skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
 const browser=await chromium.launch({executablePath:executable,headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.setContent('<label for="title">Título</label><input id="title">');
 let calls=0;
 const engine=new HybridAutomationEngine({aiRouter:{suggestSelector(){calls++;return {css:'#title'};}}});
 await assert.rejects(engine.resolveWithRecovery(page,{kind:'click',critical:true,selector:{css:'#missing'}},{platform:'unknown'}),/Elemento crítico/);
 await page.setContent('<p>Verifique que você é humano</p><input id="title">');
 await assert.rejects(engine.resolveWithRecovery(page,{kind:'fill',input:'title',selector:{css:'#title'}},{platform:'unknown'}),{code:'SECURITY_CHALLENGE'});
 assert.equal(calls,0);
});
