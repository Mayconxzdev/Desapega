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

test('real browser: stale cached and recorded IDs cannot redirect a price into an unrelated or minimum-price field',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.setContent('<label for="oldPrice">Valor mínimo</label><input id="oldPrice"><label for="cachedPrice">Descrição</label><input id="cachedPrice"><label for="newPrice">Preço de venda</label><input id="newPrice">');
 const engine=new HybridAutomationEngine({aiRouter:{suggestSelector:async()=>({css:'#cachedPrice'})}});
 const step={kind:'fill',input:'price',selector:{css:'#oldPrice'},healedSelector:{css:'#cachedPrice'}};
 assert.equal(await verifyReplayTarget(page.locator('#oldPrice'),step),false);assert.equal(await verifyReplayTarget(page.locator('#cachedPrice'),step),false);
 const resolved=await engine.resolveWithRecovery(page,step,{platform:'unknown'});assert.equal(await resolved.locator.getAttribute('id'),'newPrice');
 await page.locator('#newPrice').evaluate(el=>el.remove());
 await assert.rejects(engine.resolveWithRecovery(page,{...step,healedSelector:{css:'#cachedPrice'}},{platform:'unknown'}),/não localizado/);
 assert.equal(await page.locator('#oldPrice').inputValue(),'');assert.equal(await page.locator('#cachedPrice').inputValue(),'');
});

test('real browser: cooperative router refuses same-position DOM replacement before final verification',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({executablePath:executable,headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.setContent('<label for="renamed">Nome do aparelho</label><input id="renamed">');
 const engine=new HybridAutomationEngine({aiRouter:{suggestSelector(){throw Error('AI must not be called after drift');}}});
 const actual=engine.recoveryCoordinator.resolve.bind(engine.recoveryCoordinator);let replaced=false,healed=0;
 engine.recoveryCoordinator.resolve=async (strategies,context)=>{
  if(!context.cooperative)return actual(strategies,context);
  const identify=context.identify;
  return actual(strategies,{...context,identify:async candidate=>{
    const result=await identify(candidate);
    if(result&&!replaced){replaced=true;await page.locator('#renamed').evaluate(el=>el.replaceWith(el.cloneNode(true)));}
    return result;
  }});
 };
 const step={kind:'fill',input:'title',selector:{css:'#missing'}};
 await assert.rejects(engine.resolveWithRecovery(page,step,{platform:'unknown',onSkillHealed:()=>{healed++;}}),{code:'OBSERVATION_DRIFT'});
 assert.equal(replaced,true);assert.equal(healed,0);assert.equal(step.healedSelector,undefined);assert.equal(await page.locator('#renamed').inputValue(),'');
});
