import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {BrowserCapabilityManager} from '../src/automation/browser-manager.js';
import {NativeFileDialog,verifiedFlaUiHelper} from '../src/automation/native-file-dialog.js';
import {verifyReplayResult} from '../src/browser/target-verifier.js';

for(const useFlaUi of [false,true]){
 test('real managed Windows browser file dialog: '+(useFlaUi?'FlaUI hybrid with verified Win32 fallback':'UI Automation with verified Win32 fallback'),{skip:process.platform!=='win32',timeout:60000},async t=>{
  const require=createRequire(import.meta.url),playwright=require('playwright');
  const executable=process.env.DESAPEGA_CHROMIUM_PATH||playwright.chromium.executablePath();
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-native-real-'));
  const uploads=path.join(root,'uploads');fs.mkdirSync(uploads);
  const files=['12345678-1234-1234-1234-123456789abc.png','22345678-1234-1234-1234-123456789abc.png'].map(x=>path.join(uploads,x));
  for(const file of files)fs.writeFileSync(file,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X+1EAAAAASUVORK5CYII=','base64'));
  let session;t.after(async()=>{try{await session?.context.close();}finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:3});}});
  if(useFlaUi){
   const helperRoot=process.env.DESAPEGA_FLAUI_TEST_ROOT;
   assert.ok(helperRoot,'Build the verified FlaUI helper before Windows homologation');
   fs.cpSync(path.join(helperRoot,'external-flaui'),path.join(root,'external-flaui'),{recursive:true});
   assert.ok(verifiedFlaUiHelper(root),'FlaUI helper integrity failed');
  }
  const manager=new BrowserCapabilityManager({dataDir:root,browserLoader:async()=>playwright});
  session=await manager.launchPersistentContext('lab',{channels:[null],headless:false,launchOptions:{executablePath:executable}});
  // Use a distinct navigated QA document: the initial persistent-context tab
  // may still be replaced by the browser's startup page.
  const page=await session.context.newPage();
  const fixture='data:text/html;charset=utf-8,'+encodeURIComponent('<button id="pick" onclick="document.getElementById(&quot;photos&quot;).click()">Adicionar fotos</button><input type="file" id="photos" multiple accept="image/png">');
  await page.goto(fixture,{waitUntil:'load'});
  await page.bringToFront();
  const native=new NativeFileDialog({dataDir:root});
  const browser=manager.activeBrowsers.get('lab');assert.ok(browser);
  // Deliberately do not register a Playwright filechooser listener: this is an OS dialog test.
  await page.locator('#pick').click({timeout:10000});
  await new Promise(r=>setTimeout(r,1000));
  // A valid-looking but nonexistent profile must not touch the actual open dialog.
  const other={...browser,launchDir:path.join(root,'profiles','unrelated')};
  assert.equal(await native.select({browser:other,photos:files,useFlaUi}),false);
  assert.equal(native.lastDiagnostic,'browser_not_unique');
  assert.equal(await page.locator('#photos').evaluate(el=>el.files.length),0);
  assert.equal(await native.select({browser,photos:files,useFlaUi}),true,'Owned Windows dialog was not confirmed: '+native.lastDiagnostic);
  // Both supported FlaUI execution paths must still pass actual file readback below.
  assert.ok((useFlaUi?['flaui','flaui-win32-exact-controls']:['windows-uia','win32-exact-controls']).includes(native.lastExecutor),`Unexpected native dialog executor: ${native.lastExecutor}; diagnostic=${native.lastDiagnostic}`);
  t.diagnostic('Actual executor: '+native.lastExecutor);
  assert.equal(page.url(),fixture,'The verified file dialog must return to the same QA document.');
  await page.waitForFunction(()=>document.getElementById('photos')?.files?.length===2,null,{timeout:10000});
  assert.equal(await verifyReplayResult(page.locator('#photos'),{kind:'upload'},files),true);
  await session.context.close();session=null;assert.equal(manager.activeBrowsers.size,0);
 });
}
