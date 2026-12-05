import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {encodeNativeMessage,createNativeMessageDecoder} from '../src/integrations/native-messaging-host.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

test('Windows native messaging .cmd launcher passes unmodified binary frames to portable Node host',{timeout:12000},async t=>{
  if(process.platform!=='win32'){
    assert.equal(typeof encodeNativeMessage,'function');
    return;
  }
  const sidecar=process.env.DESAPEGA_NATIVE_TEST_SIDECAR || path.join(root,'src-tauri','sidecar');
  const bundledNode=path.join(sidecar,'node.exe');
  const bundledHost=path.join(sidecar,'native-messaging-host.mjs');
  const hasBundle=fs.existsSync(bundledNode)&&fs.existsSync(bundledHost);
  // During source tests the sidecar may not be built yet; run the same wire
  // protocol with installed Node and the unbundled native host. The extracted
  // NSIS gate sets DESAPEGA_NATIVE_TEST_SIDECAR to prove the bundled copy.
  if(process.env.DESAPEGA_NATIVE_TEST_SIDECAR && !hasBundle){
    throw new Error('Expected bundled Node/native host missing in extracted installer');
  }
  const node=hasBundle?bundledNode:process.execPath;
  const host=hasBundle?bundledHost:path.join(root,'src','integrations','native-messaging-host.mjs');
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-native-ping-'));
  const launcher=path.join(folder,'desapega-native-host.cmd');
  fs.writeFileSync(launcher,'@echo off\r\n"'+node+'" "'+host+'"\r\n','ascii');
  let child;
  try{
    child=spawn('cmd.exe',['/d','/c',launcher],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,DESAPEGA_PORT:'4177'}});
    let stderr='';
    child.stderr.on('data',b=>{stderr+=b.toString().slice(0,256)});
    const response=new Promise((resolve,reject)=>{
      const decode=createNativeMessageDecoder(resolve,reject);
      child.stdout.on('data',decode);
      child.once('error',reject);
      child.once('exit',code=>reject(new Error('Host exited without response '+code+': '+stderr)));
    });
    child.stdin.write(encodeNativeMessage({type:'ping'}));
    const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error('Native host ping timed out')),8000));
    const pong=await Promise.race([response,timeout]);
    assert.equal(pong.ok,true);
    assert.equal(pong.type,'pong');
    assert.equal(pong.host,'br.com.desapega.companion');
    assert.equal(pong.protocolVersion,1);
  }finally{
    if(child&&!child.killed){
      try{child.stdin.end()}catch{}
      child.kill();
    }
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:3});
  }
});
