import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';

test('parallel scheduler runs independent platforms, never two jobs on the same platform',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-parallel-'));
 const store=new Store(dir);
 try{
  for(const p of ['olx','olx','facebook'])store.addJob({platform:p,kind:'sync-inbox'});
  const active=new Set(),seen=[];let peak=0;
  let release;const barrier=new Promise(r=>release=r);
  const worker=new WorkerQueue({store,handlers:{syncInbox:async job=>{
    assert.equal(active.has(job.platform),false);
    active.add(job.platform);peak=Math.max(peak,active.size);seen.push(job.id);
    if(seen.length<=2){if(active.size===2)release();await Promise.race([barrier,new Promise(r=>setTimeout(r,150))]);}
    active.delete(job.platform);return {synced:0,verified:true};
  }}});
  const result=await worker.processAll(3,{concurrency:2});
  assert.equal(peak,2);assert.equal(seen.length,3);assert.equal(new Set(seen).size,3);
  assert.equal(result.length,3);assert.equal(store.listJobs({status:'completed'}).length,3);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('running platform is not claimed by another worker; other platform advances',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-parallel-claim-'));
 const store=new Store(dir);
 try{
  const a=store.addJob({platform:'olx',kind:'sync-inbox'});
  let release;const barrier=new Promise(r=>release=r);
  const first=new WorkerQueue({store,handlers:{syncInbox:async()=>{await barrier;return {synced:0,verified:true};}}});
  const otherStore=new Store(dir);const second=new WorkerQueue({store:otherStore,handlers:{syncInbox:async()=>({synced:0,verified:true})}});
  const pending=first.processNext();
  const b=store.addJob({platform:'olx',kind:'sync-inbox'}),c=store.addJob({platform:'facebook',kind:'sync-inbox'});
  try{assert.equal((await second.processNext()).job.id,c.id);assert.equal(store.getJob(b.id).status,'queued');}
  finally{release();await pending;}
  try{assert.equal((await second.processNext()).job.id,b.id);assert.equal(store.getJob(a.id).status,'completed');}finally{otherStore.close();}
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
