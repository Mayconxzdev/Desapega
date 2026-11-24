import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
import {BrowserCapabilityManager} from '../src/automation/browser-manager.js';

test('inbox externa sem prova de leitura não vira sincronizada',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-inbox-'));
 const store=new Store(dir);
 try {
  const job=store.addJob({platform:'facebook',kind:'sync-inbox',idempotencyKey:'audit-inbox'});
  const worker=new WorkerQueue({store,handlers:{syncInbox:async()=>({synced:0})}});
  await worker.processNext();
  assert.notEqual(store.getJob(job.id).status,'completed');
 } finally {store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('falha técnica do navegador tem cooldown persistente por plataforma',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-health-'));
 const attempts=[];
 const loader=async()=>({chromium:{launchPersistentContext:async(_dir,opts)=>{
   attempts.push(opts.channel||'chromium');
   if(opts.channel==='chrome') throw new Error('Executable does not exist');
   return {pages:()=>[],close:async()=>{}};
 }}});
 try {
  const first=new BrowserCapabilityManager({dataDir:dir,browserLoader:loader});
  const a=await first.launchPersistentContext('olx',{channels:['chrome','msedge']});
  await a.context.close();
  assert.deepEqual(attempts,['chrome','msedge']);
  attempts.length=0;
  const second=new BrowserCapabilityManager({dataDir:dir,browserLoader:loader});
  const b=await second.launchPersistentContext('olx',{channels:['chrome','msedge']});
  await b.context.close();
  assert.deepEqual(attempts,['msedge']);
  attempts.length=0;
  const third=new BrowserCapabilityManager({dataDir:dir,browserLoader:loader});
  const c=await third.launchPersistentContext('facebook',{channels:['chrome','msedge']});
  await c.context.close();
  assert.deepEqual(attempts,['chrome','msedge']);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
