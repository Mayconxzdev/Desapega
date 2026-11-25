import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';

test('reconciliation owns the platform until its read completes; other platform remains independent',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-reconcile-'));const store=new Store(dir),peer=new Store(dir);
 t.after(()=>{peer.close();store.close();rmSync(dir,{recursive:true,force:true});});
 const uncertain=store.addJob({platform:'olx',kind:'reply-buyer',idempotencyKey:'uncertain'});
 store.setJobStatus(uncertain.id,'awaiting_verification');
 const next=store.addJob({platform:'olx',kind:'sync-inbox',idempotencyKey:'next'});
 const other=store.addJob({platform:'facebook',kind:'sync-inbox',idempotencyKey:'other'});
 let started,release,calls=0;const began=new Promise(r=>started=r),hold=new Promise(r=>release=r);
 const a=new WorkerQueue({store,handlers:{verifyOperation:async()=>{calls++;started();await hold;return {verified:true};}}});
 const b=new WorkerQueue({store:peer,handlers:{verifyOperation:async()=>{calls++;return {verified:true};}}});
 const pending=a.reconcileAwaitingVerification();await began;
 try{
  assert.deepEqual(await b.reconcileAwaitingVerification(),[]);
  assert.equal(calls,1);
  const claimed=peer.claimNextJob({excludeRunningPlatforms:true});assert.equal(claimed.id,other.id);
  peer.setClaimedJobStatus(claimed,'completed');
  assert.equal(peer.claimNextJob({excludeRunningPlatforms:true}),null);
 }finally{release();await pending;}
 assert.equal(store.getJob(uncertain.id).status,'completed');
 assert.equal(peer.claimNextJob({excludeRunningPlatforms:true}).id,next.id);
});

test('obsolete reconciliation observation cannot requeue a job changed while the verifier awaited',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-reconcile-stale-'));const store=new Store(dir);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const job=store.addJob({platform:'olx',kind:'reply-buyer',idempotencyKey:'uncertain'});
 store.setJobStatus(job.id,'awaiting_verification');
 let started,release;const began=new Promise(r=>started=r),hold=new Promise(r=>release=r);
 const worker=new WorkerQueue({store,handlers:{verifyOperation:async()=>{started();await hold;return {confirmedAbsent:true};}}});
 const pending=worker.reconcileAwaitingVerification();await began;
 store.setJobStatus(job.id,'completed','Resolved independently');
 release();await pending;
 assert.equal(store.getJob(job.id).status,'completed');
});

test('restart clears interrupted reconciliation reservation without treating external action as absent',t=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-reconcile-recover-'));const store=new Store(dir);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const job=store.addJob({platform:'olx',kind:'publish-listing',idempotencyKey:'uncertain'});
 store.setJobStatus(job.id,'awaiting_verification');
 const claim=store.claimReconciliation(store.getJob(job.id));assert.ok(claim?.leaseToken);
 store.recoverInterruptedJobs();
 assert.equal(store.getJob(job.id).status,'awaiting_verification');
 assert.equal(store.getJob(job.id).leaseToken,null);
 assert.equal(store.releaseReconciliation(claim),false);
 assert.ok(store.claimReconciliation(store.getJob(job.id)));
});
