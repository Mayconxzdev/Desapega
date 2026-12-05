import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ExtensionBridgeManager,NATIVE_HOST_NAME} from '../../src/integrations/extension-bridge.js';

test('diagnóstico da extensão diferencia arquivos presentes de host preparado e ponte conectada', t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-companion-health-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const bridge=new ExtensionBridgeManager({dataDir:dir});
  const before=bridge.status();
  assert.equal(before.nativeHostFilesPrepared,false);
  assert.equal(before.connected,false);
  assert.deepEqual(before.activeClients,[]);
  const hostDir=path.join(dir,'native-messaging');
  fs.mkdirSync(hostDir,{recursive:true});
  fs.writeFileSync(path.join(hostDir,NATIVE_HOST_NAME+'.chromium.json'),'{}');
  assert.equal(bridge.status().nativeHostFilesPrepared,false);
  fs.writeFileSync(path.join(hostDir,'desapega-native-host.cmd'),'@echo off');
  fs.writeFileSync(path.join(hostDir,NATIVE_HOST_NAME+'.chromium.json'),JSON.stringify({
    name:NATIVE_HOST_NAME,
    type:'stdio',
    path:path.join(hostDir,'desapega-native-host.cmd'),
    allowed_origins:['chrome-extension://abcdefghijklmnopabcdefghijklmnop/'],
  }));
  assert.equal(bridge.status().nativeHostFilesPrepared,true);
  assert.equal(bridge.status().connected,false);
});
