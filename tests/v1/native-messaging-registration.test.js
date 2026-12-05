import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  COMPANION_BROWSER_REGISTRY_KEYS,
  inspectAllNativeMessagingRegistrations,
  registerNativeMessagingHost,
} from '../../src/integrations/native-messaging-registration.js';

const firstId='abcdefghijklmnopabcdefghijklmnop';
const secondId='bcdefghijklmnopabcdefghijklmnopa';

function fixture(t) {
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-native-registration-'));
  const extensionDir=path.join(dataDir,'extension');
  fs.mkdirSync(extensionDir);
  for(const file of ['manifest.json','background.js','content.js','popup.html','popup.js'])fs.writeFileSync(path.join(extensionDir,file),'fixture');
  const registry=new Map();
  const writes=[];
  function execFile(exe,args){
    assert.equal(exe,'reg.exe');
    const command=args[0];
    const key=args[1];
    if(command==='query'){
      const value=registry.get(key);
      if(!value){const error=new Error('registry key not found');error.status=1;error.stderr=Buffer.from('ERROR: The system was unable to find the specified registry key or value.');throw error;}
      return key+'\n    (Default)    REG_SZ    '+value+'\n';
    }
    if(command==='add'){
      const next=args[args.indexOf('/d')+1];
      registry.set(key,next);
      writes.push({key,value:next});
      return 'The operation completed successfully.';
    }
    throw Error('unexpected registry operation');
  }
  function materialize({chromeExtensionIds}){
    const nativeDir=path.join(dataDir,'native-messaging');
    fs.mkdirSync(nativeDir,{recursive:true});
    const launcherPath=path.join(nativeDir,'desapega-native-host.cmd');
    const chromiumManifestPath=path.join(nativeDir,'br.com.desapega.companion.chromium.json');
    fs.writeFileSync(launcherPath,'@echo off\r\n');
    fs.writeFileSync(chromiumManifestPath,JSON.stringify({
      name:'br.com.desapega.companion',type:'stdio',path:launcherPath,
      allowed_origins:chromeExtensionIds.map(id=>'chrome-extension://'+id+'/'),
    }));
    return {launcherPath,chromiumManifestPath};
  }
  t.after(()=>fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3}));
  return {dataDir,extensionDir,registry,writes,execFile,materialize};
}

test('Native Messaging registration writes only the chosen browser HKCU key for the real extension ID',t=>{
  const f=fixture(t);
  const result=registerNativeMessagingHost({browser:'Brave',extensionId:firstId,confirmed:true,
    dataDir:f.dataDir,extensionDir:f.extensionDir,materialize:f.materialize,exec:f.execFile,platform:'win32'});
  assert.equal(result.connection,'registered_not_verified');
  assert.deepEqual(f.writes.map(x=>x.key),[COMPANION_BROWSER_REGISTRY_KEYS.Brave]);
  const registrations=inspectAllNativeMessagingRegistrations({dataDir:f.dataDir,exec:f.execFile,platform:'win32'});
  assert.equal(registrations.find(x=>x.browser==='Brave').manifestExists,true);
  assert.equal(registrations.find(x=>x.browser==='Brave').manifestValid,true);
  assert.equal(registrations.find(x=>x.browser==='Chrome').registered,false);
});

test('Native Messaging registration preserves third-party keys and refuses missing or placeholder extension IDs',t=>{
  const f=fixture(t);
  const thirdParty='C:\\\\Program Files\\\\Other\\\\host.json';
  f.registry.set(COMPANION_BROWSER_REGISTRY_KEYS.Edge,thirdParty);
  assert.throws(()=>registerNativeMessagingHost({browser:'Edge',extensionId:firstId,confirmed:true,
    dataDir:f.dataDir,extensionDir:f.extensionDir,materialize:f.materialize,exec:f.execFile,platform:'win32'}),/terceiros/);
  assert.throws(()=>registerNativeMessagingHost({browser:'Chrome',extensionId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',confirmed:true,
    dataDir:f.dataDir,extensionDir:f.extensionDir,materialize:f.materialize,exec:f.execFile,platform:'win32'}),/ID da extensão inválido/);
  assert.equal(f.writes.length,0);
  assert.equal(f.registry.get(COMPANION_BROWSER_REGISTRY_KEYS.Edge),thirdParty);
});

test('Native Messaging registration keeps already registered same-extension IDs in the shared manifest',t=>{
  const f=fixture(t);
  const manifestDir=path.join(f.dataDir,'native-messaging');
  fs.mkdirSync(manifestDir,{recursive:true});
  const priorPath=path.join(manifestDir,'br.com.desapega.companion.chromium.json');
  fs.writeFileSync(path.join(manifestDir,'desapega-native-host.cmd'),'@echo off\r\n');
  fs.writeFileSync(priorPath,JSON.stringify({name:'br.com.desapega.companion',type:'stdio',
    path:path.join(manifestDir,'desapega-native-host.cmd'),allowed_origins:['chrome-extension://'+firstId+'/']}));
  f.registry.set(COMPANION_BROWSER_REGISTRY_KEYS.Brave,priorPath);
  const captured=[];
  const materialize=({chromeExtensionIds})=>{captured.push(chromeExtensionIds);return f.materialize({chromeExtensionIds});};
  registerNativeMessagingHost({browser:'Edge',extensionId:secondId,confirmed:true,
    dataDir:f.dataDir,extensionDir:f.extensionDir,materialize,exec:f.execFile,platform:'win32'});
  assert.deepEqual(captured,[[secondId,firstId]]);
  assert.equal(f.registry.get(COMPANION_BROWSER_REGISTRY_KEYS.Brave),priorPath);
  assert.equal(f.registry.get(COMPANION_BROWSER_REGISTRY_KEYS.Edge),priorPath);
});
