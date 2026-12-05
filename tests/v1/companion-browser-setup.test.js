import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {companionExtensionIdentity} from '../../src/integrations/companion-identity.js';
import {companionBrowserChoices,companionSetupState,registerChosenCompanion,launchSelectedCompanionBrowser,COMPANION_BROWSER_SETTING} from '../../src/integrations/companion-setup.js';

const extensionDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../extensions/desapega-companion');
const ID='mmgfcmjffmmedlccbcbjgakpmlgljdmh';
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-browser-onboarding-'));
  const browser=path.join(dir,'brave.exe');
  const chrome=path.join(dir,'chrome.exe');
  fs.writeFileSync(browser,'fixture');
  fs.writeFileSync(chrome,'fixture');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const map=new Map();
  const store={getSetting:(k,otherwise)=>map.has(k)?map.get(k):otherwise,setSetting:(k,v)=>map.set(k,v)};
  const inventory={browsers:[
    {id:'brave',label:'Brave',detectedOnDisk:true,executablePath:browser},
    {id:'chrome',label:'Chrome',detectedOnDisk:true,executablePath:chrome},
    {id:'msedge',label:'Edge',detectedOnDisk:false,executablePath:null},
    {id:'opera',label:'Opera',detectedOnDisk:true,executablePath:chrome},
  ]};
  return {store,map,inventory,browser,chrome};
}
test('Companion has a deterministic public ID across directories without a private key',t=>{
  const original=companionExtensionIdentity(extensionDir);
  assert.equal(original.id,ID);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-public-id-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const manifest=fs.readFileSync(path.join(extensionDir,'manifest.json'));
  fs.writeFileSync(path.join(dir,'manifest.json'),manifest);
  assert.equal(companionExtensionIdentity(dir).id,ID);
  assert.equal(typeof JSON.parse(manifest).key,'string');
  assert.equal(JSON.stringify(JSON.parse(manifest)).includes('PRIVATE KEY'),false);
});
test('Detect only installed supported browsers, and never guess authentication',t=>{
  const f=fixture(t);
  assert.deepEqual(companionBrowserChoices(f.inventory).map(x=>x.id),['brave','chrome']);
  const state=companionSetupState({store:f.store,inventory:f.inventory,extensionDir,registrations:[]});
  assert.equal(state.expectedExtensionId,ID);
  assert.equal(state.choices.olx,null);
  assert.equal(state.choices.facebook,null);
  assert.equal(state.choices.autoOpen,false);
  assert.equal(state.installationRequiresApproval,true);
});
test('Store selections only after explicit and successful host registration',t=>{
  const f=fixture(t);
  const registered=[];
  const args={store:f.store,inventory:f.inventory,extensionDir,registrations:[],materialize:()=>{},
    registerHost:x=>{registered.push(x.browser);return {registered:true};}};
  assert.throws(()=>registerChosenCompanion({...args,choice:{olx:'msedge',facebook:'brave',autoOpen:false}}),/instalados/);
  assert.throws(()=>registerChosenCompanion({...args,choice:{olx:'brave',facebook:'chrome',autoOpen:'yes'}}),/instalados/);
  assert.equal(f.map.has(COMPANION_BROWSER_SETTING),false);
  const state=registerChosenCompanion({...args,choice:{olx:'brave',facebook:'chrome',autoOpen:true}});
  assert.equal(state.expectedExtensionId,ID);
  assert.deepEqual(registered,['Brave','Chrome']);
  assert.deepEqual(f.store.getSetting(COMPANION_BROWSER_SETTING),{olx:'brave',facebook:'chrome',autoOpen:true});
  registered.length=0;
  registerChosenCompanion({...args,choice:{olx:'brave',facebook:'brave',autoOpen:false}});
  assert.deepEqual(registered,['Brave']);
});
test('Do not persist partially prepared browsers after second registration fails',t=>{
  const f=fixture(t);
  let called=0;
  assert.throws(()=>registerChosenCompanion({store:f.store,inventory:f.inventory,extensionDir,registrations:[],
    choice:{olx:'brave',facebook:'chrome',autoOpen:true},materialize:()=>{},
    registerHost:()=>{called++;if(called===2)throw Error('denied');return {registered:true};}}),/denied/);
  assert.equal(f.map.has(COMPANION_BROWSER_SETTING),false);
});
test('Only launch allowlisted official URLs with the chosen executable',t=>{
  const f=fixture(t);const opened=[];
  const launcher=(exe,args,options)=>{opened.push({exe,url:args[0],options});return {unref(){}}};
  launchSelectedCompanionBrowser({browser:'brave',kind:'extensions',inventory:f.inventory,launcher});
  launchSelectedCompanionBrowser({browser:'chrome',kind:'facebook',inventory:f.inventory,launcher});
  assert.equal(opened[0].url,'brave://extensions/');
  assert.equal(opened[1].url,'https://www.facebook.com/marketplace/');
  assert.equal(opened[1].exe,f.chrome);
  assert.throws(()=>launchSelectedCompanionBrowser({browser:'opera',kind:'olx',inventory:f.inventory,launcher}),/autorizado/);
  assert.throws(()=>launchSelectedCompanionBrowser({browser:'brave',kind:'https://evil.site',inventory:f.inventory,launcher}),/autorizado/);
  assert.equal(opened.length,2);
});
