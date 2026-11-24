import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { locateWithCdp } from '../src/automation/cdp-recovery.js';
import { uploadWithChooser } from '../src/browser/upload-executor.js';
import { colorFixture } from '../src/ai/visual-eval.js';

const executable=process.env.DESAPEGA_CHROMIUM_PATH;
const require=createRequire(import.meta.url);

test('real Playwright and Chromium recover renamed field and select two local fixture photos',{skip:!executable,timeout:30000},async t=>{
 const {chromium}=require(process.env.DESAPEGA_PLAYWRIGHT_MODULE || 'playwright');
 const browser=await chromium.launch({executablePath:executable,headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 assert.equal(page.url(),'about:blank');
 await page.setContent('<label for="renamed">Nome do aparelho</label><input id="renamed"><input id="files" type="file" accept="image/*" multiple hidden><button type="button" onclick="window.clicks=(window.clicks||0)+1;document.getElementById(\'files\').click()">Adicionar fotos</button>');
 const found=await locateWithCdp(page,{kind:'fill',input:'title',selector:{css:'#old',label:'Título'}});
 assert.equal(found?.descriptor.css,'#renamed');
 await found.locator.fill('iPhone de laboratório');
 assert.equal(await page.locator('#renamed').inputValue(),'iPhone de laboratório');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-chooser-live-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const files=['red','blue'].map(name=>{const f=path.join(dir,name+'.png');fs.writeFileSync(f,colorFixture(name));return f;});
 const descriptor={role:'button',name:'Adicionar fotos'};
 assert.equal((await uploadWithChooser(page,descriptor,files,{dryRun:true})).status,'dry_run_ok');
 assert.equal(await page.evaluate(()=>window.clicks||0),0);
 assert.equal((await uploadWithChooser(page,descriptor,files)).status,'verified');
 assert.equal(await page.evaluate(()=>window.clicks),1);
 assert.deepEqual(await page.locator('#files').evaluate(el=>Array.from(el.files,f=>f.name)),['red.png','blue.png']);
 await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<button type="button">Adicionar fotos</button>'));
 await assert.rejects(uploadWithChooser(page,descriptor,files),/não confirmado/);
 assert.equal(await page.evaluate(()=>window.clicks),1);
});
