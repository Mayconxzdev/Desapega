import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
test('external commit is authorized once per current job attempt across SQLite connections',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-commit-fence-'));
 const first=new Store(dir),second=new Store(dir);
 try{
  const job=first.addJob({platform:'olx',kind:'publish-listing'});
  assert.throws(()=>first.beginJobCommit(job,{}));
  const attempt1=first.claimNextJob({excludeRunningPlatforms:true});
  const proof=first.beginJobCommit(attempt1,{listingId:'fixture'});
  assert.equal(proof.details.attempt,1);
  assert.equal(second.getJobCommit(attempt1).id,proof.id);
  assert.throws(()=>second.beginJobCommit(attempt1,{}));
  second.recoverInterruptedJobs();
  assert.equal(first.getJob(job.id).status,'awaiting_verification');
  assert.throws(()=>first.beginJobCommit(attempt1,{}));
  // Requeue only after a separate verifier has proved absence (represented here).
  second.setJobStatus(job.id,'queued','Fixture: confirmed absent');
  const attempt2=second.claimNextJob({excludeRunningPlatforms:true});
  assert.equal(attempt2.attempts,2);
  assert.equal(second.getJobCommit(attempt2),null);
  assert.throws(()=>first.beginJobCommit(attempt1,{}));
  const next=second.beginJobCommit(attempt2,{listingId:'fixture'});
  assert.equal(next.details.attempt,2);
  assert.equal(first.getJobCommit(attempt2).id,next.id);
  assert.throws(()=>first.beginJobCommit(attempt2,{}));
  assert.throws(()=>first.beginJobCommit({...attempt2,platform:'facebook'},{}));
  assert.equal(first.listEvidence({entityType:'job',entityId:job.id}).length,2);
 }finally{second.close();first.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('blocked result after durable commit stays uncertain rather than becoming retryable assistance',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-postcommit-'));const store=new Store(dir);
 try{const job=store.addJob({platform:'olx',kind:'reply-buyer'});const claimed=store.claimNextJob();store.beginJobCommit(claimed,{});const w=new WorkerQueue({store});const r=w._finishExternal(claimed,{status:'assisted_required',blocked:true},false);assert.equal(r.job.status,'awaiting_verification');assert.equal(store.getJob(job.id).status,'awaiting_verification');assert.equal(store.listEvidence({entityType:'job',entityId:job.id}).find(e=>e.action==='reply-buyer').details.attempt,1);}finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
