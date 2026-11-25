import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
import {createBackup,restoreBackup,computeSha256} from '../src/backup.js';

test('durable job graph blocks a successor until the exact parent succeeds, permits independent work and survives backup',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-dag-'));
 let store=new Store(dir),other;
 try{
  const p=store.addProduct({title:'Celular QA',price:500});
  const prep=store.addPrepareJob(p.id,'olx');
  const child=store.addJob({productId:p.id,platform:'olx',kind:'publish-listing',idempotencyKey:'dag-child',dependencies:[{jobId:prep.id,requiredStatus:'prepared'}]});
  assert.equal(store.getJobDependencies(child.id).length,1);
  assert.throws(()=>store.addJob({productId:p.id,platform:'olx',kind:'publish-listing',idempotencyKey:'dag-child',dependencies:[]}),/depend/i);
  assert.throws(()=>store.addJob({platform:'olx',kind:'sync-inbox',dependencies:[{jobId:prep.id,requiredStatus:'prepared'}]}),/depend/i);
  assert.equal(store.claimNextJob({kinds:['publish-listing']}),null);
  assert.equal(store.claimNextJob().id,prep.id);
  const fb=store.addJob({platform:'facebook',kind:'sync-inbox'});
  assert.equal(store.claimNextJob({excludeRunningPlatforms:true}).id,fb.id);
  store.setJobStatus(fb.id,'completed');store.setJobStatus(prep.id,'failed');
  assert.equal(store.claimNextJob(),null);
  store.setJobStatus(prep.id,'queued');
  const backup=createBackup({store,dataDir:dir});
  other=new Store(path.join(dir,'restore'));restoreBackup(backup.filePath,{store:other});
  assert.equal(other.getJobDependencies(child.id)[0].jobId,prep.id);
  assert.equal(other.getJob(child.id).status,'awaiting_verification');
  store.close();store=new Store(dir);
  assert.equal(store.claimNextJob().id,prep.id);store.setJobStatus(prep.id,'prepared');
  assert.equal(store.claimNextJob().id,child.id);
 }finally{other?.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('urgent verified-sale updates have priority, but aged work cannot starve',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-priority-'));
 const store=new Store(dir);
 try{
  const p=store.addProduct({title:'Celular QA',price:500});
  const older=store.addPrepareJob(p.id,'olx');
  const urgent=store.addJob({productId:p.id,platform:'olx',kind:'update-listing',payload:{availability:'sold'}});
  assert.equal(store.claimNextJob({prioritize:true}).id,urgent.id);store.setJobStatus(urgent.id,'completed');
  store.db.prepare('UPDATE jobs SET created_at=? WHERE id=?').run(new Date(Date.now()-600001).toISOString(),older.id);
  const another=store.addJob({productId:p.id,platform:'olx',kind:'update-listing',payload:{availability:'sold'}});
  assert.equal(store.claimNextJob({prioritize:true}).id,older.id);
  store.setJobStatus(older.id,'prepared');assert.equal(store.claimNextJob({prioritize:true}).id,another.id);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

 test('cyclic imported graph is refused without modifying the destination',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-dag-cycle-'));
 const store=new Store(dir);
 try{
  const p=store.addProduct({title:'Celular QA',price:500});
  const parent=store.addPrepareJob(p.id,'olx');
  const child=store.addJob({productId:p.id,platform:'olx',kind:'publish-listing',dependencies:[{jobId:parent.id,requiredStatus:'prepared'}]});
  assert.throws(()=>store.db.prepare('DELETE FROM jobs WHERE id=?').run(parent.id));
  const backup=createBackup({store,dataDir:dir});const bundle=JSON.parse(fs.readFileSync(backup.filePath,'utf8'));
  bundle.payload.job_dependencies.push({job_id:parent.id,depends_on_job_id:child.id,required_status:'published'});
  bundle.payloadSha256=computeSha256(JSON.stringify(bundle.payload));
  const tampered=path.join(dir,'cycle.json');fs.writeFileSync(tampered,JSON.stringify(bundle));
  assert.throws(()=>restoreBackup(tampered,{store}),/cíclico/i);
  assert.equal(store.getJob(parent.id).status,'queued');assert.equal(store.getJobDependencies(child.id).length,1);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
