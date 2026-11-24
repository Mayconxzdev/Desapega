import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {allowedObserverUrl,ensureObserverExtension,observerScript,locateWithExtensionObserver} from '../src/automation/extension-observer.js';
import {BrowserCapabilityManager} from '../src/automation/browser-manager.js';

const field=(css,human)=>({css,human:[human],technical:[],tag:'input',type:'text'});
const title={kind:'fill',input:'title',selector:{label:'Título'}};
test('extension scope excludes accounts, inbox, profile, other hosts and credentials',()=>{
 for(const u of ['http://127.0.0.1:4177/lab','https://www.olx.com.br/anunciar','https://www.facebook.com/marketplace/create/item'])assert.equal(allowedObserverUrl(u),true);
 for(const u of ['https://www.facebook.com/login','https://www.facebook.com/marketplace/inbox','https://www.olx.com.br/anunciar-falso','https://olx.com.br.evil/anunciar','http://user@127.0.0.1/lab','http://127.0.0.1/'])assert.equal(allowedObserverUrl(u),false);
});
test('generates a deterministic unpacked MV3 extension without API permissions and rejects tampering',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-extension-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const root=ensureObserverExtension(dir);assert.equal(ensureObserverExtension(dir),root);
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));assert.equal(manifest.manifest_version,3);assert.equal(manifest.permissions,undefined);assert.equal(manifest.host_permissions,undefined);assert.equal(manifest.content_scripts[0].all_frames,false);
 new vm.Script(fs.readFileSync(path.join(root,'observer.js'),'utf8'));
 fs.appendFileSync(path.join(root,'observer.js'),'// changed');assert.throws(()=>ensureObserverExtension(dir),/Integridade/);
});
test('actual generated content script responds only on scoped top-level document, without reading field values',()=>{
 const handlers=new Map(),responses=[];const el={tagName:'INPUT',type:'text',id:'title',labels:[{textContent:'Título'}],get value(){assert.fail('must not read value');},getAttribute:()=>null,closest:()=>null,getClientRects:()=>[1],getRootNode:()=>({}),matches:()=>true};
 const document={addEventListener:(name,fn)=>handlers.set(name,fn),dispatchEvent:e=>responses.push(e),createTreeWalker:()=>{let first=true;return{nextNode:()=>first?(first=false,el):null};}};
 const window={};window.top=window;const location={href:'http://127.0.0.1:4177/lab'};
 vm.runInNewContext(observerScript(),{window,location,document,URL,NodeFilter:{SHOW_ELEMENT:1},CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail;}}});
 const handler=handlers.get('desapega-observer-request-v1');assert.ok(handler);
 handler({detail:JSON.stringify({nonce:'12345678-1234-1234-1234-123456789abc',kind:'fill'})});assert.equal(responses.length,1);const result=JSON.parse(responses[0].detail);assert.equal(result.complete,true);assert.equal(result.fields[0].css,'#title');
 handler({detail:JSON.stringify({nonce:'invalid',kind:'fill'})});location.href='https://www.facebook.com/login';handler({detail:JSON.stringify({nonce:'12345678-1234-1234-1234-123456789abc',kind:'fill'})});assert.equal(responses.length,1);
});
test('extension data is untrusted: independent live DOM must agree and be unambiguous',async()=>{
 const a=field('#new','Nome do aparelho'),b=field('#other','Título');
 for(const [snapshot,actual,expected] of [[[a],[a],true],[[a],[a,b],false],[[a],[b],false],[[a],[],false]]){
  const locator={count:async()=>1,evaluateAll:async()=>actual};const page={url:()=> 'http://127.0.0.1:4177/lab',locator:css=>css.startsWith('input,')?{count:async()=>actual.length,evaluateAll:async()=>actual}:locator};
  assert.equal(Boolean(await locateWithExtensionObserver(page,title,{requestSnapshot:async()=>({complete:true,fields:snapshot})})),expected);
 }
});
test('only app-managed bundled browser requests extension, not Chrome or headless shell',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-extension-launch-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));let launch;
 const manager=new BrowserCapabilityManager({dataDir:dir,extensionObserverEnabled:true,browserLoader:async()=>({chromium:{launchPersistentContext:async(_dir,opts)=>{launch=opts;return {close:async()=>{}};}}})});
 for(const [channels,headless,expected] of [[[null],false,true],[['chrome'],false,false],[[null],true,false]]){
  const session=await manager.launchPersistentContext('lab',{channels,headless});assert.equal(Boolean(launch.args?.some(x=>x.startsWith('--load-extension='))),expected);assert.equal(session.extensionObserverRequested,expected);await session.context.close();
 }
});
