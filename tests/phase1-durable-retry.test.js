import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
import {createBackup,restoreBackup} from '../src/backup.js';

test('retry deadlines persist across connections and restart, without blocking another platform',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-durable-retry-'));
 let store=new Store(dir),other;
 let time=Date.now(),calls=0;
 const handlers={syncInbox:async job=>{if(job.platform==='olx'&&++calls===1)throw Error('ECONNRESET network');return {synced:0,verified:true};}};
 const worker=()=>new WorkerQueue({store,handlers,clock:()=>time,random:()=>0.5});
 try{
  const olx=store.addJob({platform:'olx',kind:'sync-inbox'});
  const result=await worker().processNext();
  assert.equal(result.job.status,'queued');assert.equal(result.job.nextAttemptAt,time+1000);
  assert.equal(await worker().processNext(),null);
  const fb=store.addJob({platform:'facebook',kind:'sync-inbox'});
  assert.equal((await worker().processNext()).job.id,fb.id);
  store.close();store=new Store(dir);other=new Store(dir);
  assert.equal(other.claimNextJob({at:time}),null);
  time+=999;assert.equal(await worker().processNext(),null);
  time++;assert.equal((await worker().processNext()).job.id,olx.id);
  assert.equal(store.getJob(olx.id).attempts,2);assert.equal(store.getJob(olx.id).nextAttemptAt,0);
  assert.equal(calls,2);
 }finally{other?.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('retry scheduling fences stale attempts and excludes external mutations; backup preserves deadlines',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-durable-retry-backup-'));
 const store=new Store(dir),other=new Store(path.join(dir,'restore'));
 try{
  const j=store.addJob({platform:'olx',kind:'sync-inbox'});
  const attempt=store.claimNextJob(),deadline=Date.now()+30000;
  assert.equal(store.scheduleJobRetry(attempt,deadline,'fixture').nextAttemptAt,deadline);
  assert.throws(()=>store.scheduleJobRetry(attempt,deadline,'stale'));
  const external=store.addJob({platform:'facebook',kind:'publish-listing'});
  const claimed=store.claimNextJob();
  assert.equal(claimed.id,external.id);
  assert.throws(()=>store.scheduleJobRetry(claimed,deadline,'uncertain'));
  store.recoverInterruptedJobs();
  assert.equal(store.getJob(external.id).status,'awaiting_verification');
  const backup=createBackup({store,dataDir:dir});
  restoreBackup(backup.filePath,{store:other});
  assert.equal(other.getJob(j.id).nextAttemptAt,deadline);
  assert.equal(other.claimNextJob(),null);
 }finally{store.close();other.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('circuit cooldown survives restart and a failed half-open probe reopens it',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-circuit-durable-'));
 let store=new Store(dir),time=Date.now(),calls=0,fail=true;
 const worker=()=>new WorkerQueue({store,clock:()=>time,random:()=>0.5,circuitBreakerThreshold:1,circuitCooldownMs:30000,handlers:{syncInbox:async job=>{
  if(job.platform==='olx'){calls++;if(fail)throw Error('ECONNRESET network');}
  return {synced:0,verified:true};
 }}});
 try{
  const olx=store.addJob({platform:'olx',kind:'sync-inbox'});
  await worker().processNext();
  store.close();store=new Store(dir);
  assert.equal(worker().isCircuitOpen('olx','sync-inbox'),true);
  time+=1000;
  const fb=store.addJob({platform:'facebook',kind:'sync-inbox'});
  assert.equal((await worker().processNext()).job.id,fb.id);
  assert.equal((await worker().processNext()).circuitOpen,true);
  assert.equal(calls,1);
  time+=29000;
  assert.equal((await worker().processNext()).job.id,olx.id);
  assert.equal(worker().isCircuitOpen('olx','sync-inbox'),true);
  time+=30000;fail=false;
  assert.equal((await worker().processNext()).job.status,'completed');
  assert.equal(worker().isCircuitOpen('olx','sync-inbox'),false);
  assert.equal(calls,3);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
