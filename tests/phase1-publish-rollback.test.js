import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';
import {Store} from '../src/store.js';
import {PublishProcedureMemory} from '../src/browser/publish-procedure-memory.js';
import {getPlatform} from '../src/platforms/registry.js';

test('a previous qualified IR is revalidated after drift, never promoted before independent effect evidence',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-rollback-'));
 let store,browser;
 try{
  store=new Store(dir);
  browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
  const memory=new PublishProcedureMemory(store);
  for(const platform of ['olx','facebook']){
   const ctx=await browser.newContext(),page=await ctx.newPage(),url=getPlatform(platform).publishUrl;
   let titleLabel='Title',extra='';
   await ctx.route('**/*',r=>r.request().url()===url?r.fulfill({contentType:'text/html; charset=utf-8',body:'<label for="t">'+titleLabel+'</label><input id="t" required><label for="p">Price</label><input id="p" required><label for="d">Description</label><textarea id="d" required></textarea><label for="f">Photos</label><input id="f" type="file" required>'+extra+'<button>Publish</button>'}):r.abort());
   const ir=label=>({schemaVersion:1,operation:'publish',platform,fields:[{input:'title',kind:'fill',label},{input:'price',kind:'fill',label:'Price'},{input:'description',kind:'fill',label:'Description'},{input:'photos',kind:'upload',label:'Photos'}],commitLabel:'Publish'});
   const evidence={verified:true,listingId:'123456789',listingUrl:platform==='olx'?'https://www.olx.com.br/d/test-123456789':'https://www.facebook.com/marketplace/item/123456789'};
   assert.equal(memory.remember(ir('Title'),evidence),true);
   assert.equal(memory.remember(ir('Nome do produto'),evidence),true);
   await page.goto(url);
   const rollback=await memory.lookup(page,platform);
   assert.ok(rollback,'previous qualified procedure should be reusable after revalidation');
   assert.equal(rollback.rollbackRevision,1);
   const rows=()=>memory.rows().filter(x=>x.platform===platform).map(x=>[x.revision,x.state]);
   assert.deepEqual(rows(),[[1,'superseded'],[2,'quarantined']]);
   extra='<input aria-label="Category" required id="extra">';
   await page.reload();
   assert.equal(await memory.lookup(page,platform),null,'unknown required field blocks rollback');
   assert.deepEqual(rows(),[[1,'superseded'],[2,'quarantined']]);
   extra='';await page.reload();
   const valid=await memory.lookup(page,platform);
   const captured=await memory.capture(page,platform,valid);
   assert.equal(memory.remember(captured,{verified:false}),false);
   assert.deepEqual(rows(),[[1,'superseded'],[2,'quarantined']]);
   assert.equal(memory.remember(captured,evidence),true);
   assert.deepEqual(rows(),[[1,'superseded'],[2,'quarantined'],[3,'qualified']]);
   assert.equal((await memory.lookup(page,platform)).rollbackRevision,undefined);
   await ctx.close();
  }
 }finally{await browser?.close();store?.close();fs.rmSync(dir,{recursive:true,force:true});}
});
