import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {NativeFileDialog,validateNativePhotos,WINDOWS_DIALOG_SCRIPT} from '../src/automation/native-file-dialog.js';
import {uploadWithChooser} from '../src/browser/upload-executor.js';

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-native-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const uploads=path.join(dir,'uploads');fs.mkdirSync(uploads);const file=path.join(uploads,'12345678-1234-1234-1234-123456789abc.png');fs.writeFileSync(file,'fixture');
 return {dir,uploads,file,browser:{channel:'chromium',headless:false,launchStartedAt:Date.now()-1000,launchDir:path.join(dir,'profiles','lab'),fencingToken:123}};
}
test('native dialog only receives verified local uploads and a managed headed browser',async t=>{
 const f=fixture(t);const calls=[];const native=new NativeFileDialog({dataDir:f.dir,platform:'win32',runner:async req=>{calls.push(req);return {state:'invoked'};}});
 assert.equal(await native.select({browser:f.browser,photos:[f.file]}),true);assert.equal(calls.length,1);assert.deepEqual(calls[0].files,[fs.realpathSync(f.file)]);
 for(const browser of [{...f.browser,headless:true},{...f.browser,channel:'brave'},{...f.browser,launchDir:f.dir},{...f.browser,fencingToken:0},{...f.browser,launchStartedAt:0}])assert.equal(await native.select({browser,photos:[f.file]}),false);
 assert.equal(await native.select({browser:f.browser,photos:[f.file,f.file]}),false);assert.equal(calls.length,1);
 const outside=path.join(f.dir,path.basename(f.file));fs.writeFileSync(outside,'fixture');assert.equal(validateNativePhotos([outside],f.uploads),null);
});
test('native dialog excludes unsupported OS and concurrent attempts; script uses UIA patterns rather than keyboard or arbitrary clicks',async t=>{
 const f=fixture(t);let finish;const native=new NativeFileDialog({dataDir:f.dir,platform:'win32',runner:()=>new Promise(r=>{finish=r;})});
 const first=native.select({browser:f.browser,photos:[f.file]});assert.equal(await native.select({browser:f.browser,photos:[f.file]}),false);finish({state:'blocked'});assert.equal(await first,false);
 const other=new NativeFileDialog({dataDir:f.dir,platform:'linux',runner:()=>assert.fail('must not run')});assert.equal(await other.select({browser:f.browser,photos:[f.file]}),false);
 assert.match(WINDOWS_DIALOG_SCRIPT,/ValuePattern/);assert.match(WINDOWS_DIALOG_SCRIPT,/InvokePattern/);assert.match(WINDOWS_DIALOG_SCRIPT,/DialogOwner\]::Owned/);assert.doesNotMatch(WINDOWS_DIALOG_SCRIPT,/SendKeys|mouse_event|keybd_event/);
});
function browserFixture({clickError=false,chooserError=true,uploadError=false,wrong=false}={}){
 const calls=[];const timeout=Object.assign(Error('timeout'),{name:'TimeoutError'});
 const trigger={count:async()=>1,evaluate:async()=>true,click:async()=>{calls.push('click');if(clickError)throw Error('click failed');}};
 const element={evaluate:async()=>wrong?[]:['a.png']};
 const page={getByRole:()=>trigger,waitForEvent:async()=>{calls.push('armed');if(chooserError)throw timeout;return {isMultiple:()=>true,setFiles:async()=>{calls.push('setFiles');if(uploadError)throw Error('upload uncertain');},element:()=>element};},locator:()=>({...element,count:async()=>1})};
 return {page,calls,native:async()=>{calls.push('native');return true;}};
}
test('native file selection is only attempted after a successful picker click and a browser-event timeout',async()=>{
 const f=browserFixture();assert.equal((await uploadWithChooser(f.page,{role:'button',name:'Adicionar fotos'},['/tmp/a.png'],{nativeFallback:f.native})).executor,'windows-native-file-dialog');assert.deepEqual(f.calls,['armed','click','native']);
 const broken=browserFixture({clickError:true});await assert.rejects(uploadWithChooser(broken.page,{role:'button',name:'Adicionar fotos'},['/tmp/a.png'],{nativeFallback:broken.native}),/click failed/);assert.deepEqual(broken.calls,['armed','click']);
 const uncertain=browserFixture({chooserError:false,uploadError:true});await assert.rejects(uploadWithChooser(uncertain.page,{role:'button',name:'Adicionar fotos'},['/tmp/a.png'],{nativeFallback:uncertain.native}),/upload uncertain/);assert.deepEqual(uncertain.calls,['armed','click','setFiles']);
 const wrong=browserFixture({wrong:true});await assert.rejects(uploadWithChooser(wrong.page,{role:'button',name:'Adicionar fotos'},['/tmp/a.png'],{nativeFallback:wrong.native}),/incerto/);assert.deepEqual(wrong.calls,['armed','click','native']);
});

test('FlaUI is explicitly selected and only a hash-verified helper is passed to the owner-checking script',async t=>{
 const f=fixture(t),calls=[];const native=new NativeFileDialog({dataDir:f.dir,platform:'win32',runner:async req=>{calls.push(req);return {state:'invoked'};}});
 const args={browser:f.browser,photos:[f.file],useFlaUi:true};assert.equal(await native.select(args),false);
 const root=path.join(f.dir,'external-flaui');fs.mkdirSync(root);const exe=path.join(root,'Desapega.FlaUI.exe');fs.writeFileSync(exe,'fixture');const {createHash}=await import('node:crypto');fs.writeFileSync(path.join(root,'verified.json'),JSON.stringify({version:'5.0.0',protocol:2,sha256:createHash('sha256').update('fixture').digest('hex')}));
 assert.equal(await native.select(args),true);assert.equal(calls[0].flauiHelper,exe);fs.appendFileSync(exe,'tampered');assert.equal(await native.select(args),false);assert.equal(calls.length,1);
});

test('native diagnostic is bounded and does not expose paths or raw process errors',async t=>{
 const f=fixture(t);
 const native=new NativeFileDialog({dataDir:f.dir,platform:'win32',runner:async()=>({state:'blocked',reason:'file_dialog_not_unique'})});
 assert.equal(await native.select({browser:f.browser,photos:[f.file]}),false);
 assert.equal(native.lastDiagnostic,'file_dialog_not_unique');
 native.runner=async()=>({state:'blocked',reason:f.file});
 assert.equal(await native.select({browser:f.browser,photos:[f.file]}),false);
 assert.equal(native.lastDiagnostic,'blocked');
});
