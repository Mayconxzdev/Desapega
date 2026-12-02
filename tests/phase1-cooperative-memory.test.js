import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {Store} from '../src/store.js';
import {HybridAutomationEngine} from '../src/automation/router.js';
import {replaySteps} from '../src/browser/replay.js';
import {RecoveryCoordinator} from '../src/automation/recovery-coordinator.js';

test('cooperative read-only observers run concurrently and reject conflicting candidates',async()=>{
 const c=new RecoveryCoordinator({budgetMs:1000,strategyTimeoutMs:500});
 let entered=0, release;
 const barrier=new Promise(r=>release=r);
 const candidate=key=>({locator:{count:async()=>1},descriptor:{label:key},key});
 const strategies=['one','two'].map(id=>({id,tier:1,resolve:async()=>{entered++;if(entered===2)release();await barrier;return candidate('same');}}));
 const result=await c.resolve(strategies,{platform:'lab',kind:'fill',cooperative:true,identify:async r=>r.key});
 assert.equal(entered,2);assert.equal(result.key,'same');assert.equal(result.contributors.length,2);
 const conflict=await c.resolve([{id:'one',tier:1,resolve:async()=>candidate('a')},{id:'two',tier:1,resolve:async()=>candidate('b')}],{platform:'lab',kind:'fill',cooperative:true,identify:async r=>r.key});
 assert.equal(conflict,null);
});
function assertMemoryHasNoParameterValues(rows,values){
 const expected=['input','key','kind','label','revision','state','verifiedAt'];
 for(const row of rows){
  assert.deepEqual(Object.keys(row).sort(),expected);
  assert.match(row.key,/^[a-f0-9]{64}$/);
  assert.equal(row.input,'price');assert.equal(row.kind,'fill');
  assert.ok(['Price','Preço'].includes(row.label));
  assert.ok(Number.isFinite(row.verifiedAt)&&Number.isSafeInteger(row.revision));
  for(const value of values)assert.ok(![row.input,row.kind,row.label,row.state].includes(String(value)));
 }
}
test('verified replay learns a field across sessions, with parameter values excluded and drift rejected',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-shared-memory-'));
 let store,browser;
 try{
  store=new Store(dir);
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  const page=await browser.newPage();
  await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<label for="a">Price</label><input id="a" type="text">'}));
  await page.goto('http://127.0.0.1:4177/lab');
  const engine=new HybridAutomationEngine({config:{dataDir:dir},store});
  const step={kind:'fill',input:'price',selector:{css:'#old'}};
  await replaySteps(page,{platform:'lab',steps:[step],params:{price:1900},engine});
  assert.equal(await page.locator('#a').inputValue(),'1900');
  const entries=store.getSetting('automation.shared-fields.v1',[]);
  assert.equal(entries.length,1);assertMemoryHasNoParameterValues(entries,[1900]);
  const stats=engine.recoveryCoordinator.snapshot();assert.ok(stats.filter(x=>x.successes>0).length>=2,JSON.stringify(stats));
  store.close();store=new Store(dir);
  const e2=new HybridAutomationEngine({config:{dataDir:dir},store});
  await page.setContent('<label for="b">Price</label><input id="b" type="text">');
  const fresh={kind:'fill',input:'price',selector:{css:'#old'}};
  const found=await e2.resolveWithRecovery(page,fresh,{platform:'lab'});
  assert.equal(found.source,'shared_verified_field');
  await replaySteps(page,{platform:'lab',steps:[fresh],params:{price:1750},engine:e2});
  assert.equal(await page.locator('#b').inputValue(),'1750');
  await page.setContent('<label for="b">Price</label><input id="b" type="text"><label for="c">Preço de venda</label><input id="c" type="text">');
  assert.equal(await e2.sharedFieldMemory.lookup(page,'lab',fresh),null);
  await page.setContent('<label for="b">Preço mínimo</label><input id="b" type="text">');
  await assert.rejects(e2.resolveWithRecovery(page,{kind:'fill',input:'price',selector:{css:'#old'}},{platform:'lab'}));
  const quarantined=store.getSetting('automation.shared-fields.v1',[]);assert.equal(quarantined.length,1);assert.equal(quarantined[0].state,'quarantined');assert.equal(quarantined[0].revision,1);
  await page.setContent('<label for="c">Preço</label><input id="c" type="text">');
  await replaySteps(page,{platform:'lab',steps:[{kind:'fill',input:'price',selector:{css:'#old'}}],params:{price:1600},engine:e2});
  const history=store.getSetting('automation.shared-fields.v1',[]);
  assert.deepEqual(history.map(x=>[x.revision,x.state]),[[1,'quarantined'],[2,'qualified']]);
  assertMemoryHasNoParameterValues(history,[1900,1750,1600]);
  assert.deepEqual(e2.sharedFieldMemory.status(),{qualified:1,quarantined:1,superseded:0});
 }finally{await browser?.close();store?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
