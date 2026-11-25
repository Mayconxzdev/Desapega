import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';

test('expired claim fences commit and late completion, never starts a second same-platform owner before reconciliation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-lease-'));
 const first=new Store(dir),second=new Store(dir);
 try{
  const job=first.addJob({platform:'olx',kind:'publish-listing'});
  const t=Date.now();
  const claim=first.claimNextJob({leaseAt:t,leaseMs:1000,excludeRunningPlatforms:true});
  assert.ok(claim.leaseToken);assert.equal(claim.leaseExpiresAt,t+1000);
  assert.equal(second.renewJobLease(claim,{at:t+500,leaseMs:1000}),true);
  assert.equal(first.getJob(job.id).leaseExpiresAt,t+1500);
  assert.equal(first.renewJobLease(claim,{at:t+1500,leaseMs:1000}),false);
  assert.throws(()=>first.assertJobLease(claim,{at:t+1500}),/lease|expir/i);
  const next=second.addJob({platform:'olx',kind:'sync-inbox'});
  assert.equal(second.claimNextJob({excludeRunningPlatforms:true,leaseAt:t+1501}),null);
  const other=second.addJob({platform:'facebook',kind:'sync-inbox'});
  assert.equal(second.claimNextJob({excludeRunningPlatforms:true,leaseAt:t+1501}).id,other.id);
  assert.equal(second.abandonExpiredJob(claim,{at:t+1501}).status,'awaiting_verification');
  assert.equal(second.getJob(job.id).leaseToken,null);
  assert.throws(()=>first.setClaimedJobStatus(claim,'published'),/lease|obsoleta/i);
  const nextClaim=second.claimNextJob({excludeRunningPlatforms:true});
  assert.equal(nextClaim.id,next.id);
  assert.throws(()=>first.beginJobCommit(claim,{}));
  assert.equal(first.getJob(job.id).status,'awaiting_verification');
 }finally{first.close();second.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('worker does not persist stale external result after claim is revoked while handler awaits',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-lease-worker-'));
 const store=new Store(dir),other=new Store(dir);
 try{
  const p=store.addProduct({title:'Celular QA',price:500});
  const listing=store.saveListingDraft(p.id,'olx',{title:p.title,priceCents:p.priceCents});
  const job=store.addJob({productId:p.id,platform:'olx',kind:'update-listing',payload:{listingId:listing.id,availability:'sold'}});
  const worker=new WorkerQueue({store,handlers:{updateListing:async j=>{
   other.recoverInterruptedJobs();
   return {status:'availability_updated',verified:true};
  }}});
  const result=await worker.processNext();
  assert.equal(result.staleClaim,true);
  assert.equal(store.getJob(job.id).status,'awaiting_verification');
  assert.notEqual(store.getListing(listing.id).status,'sold');
 }finally{other.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('expired lease is rejected at external commit even before the owner returns',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-lease-expired-'));
 const store=new Store(dir);
 try{
  const job=store.addJob({platform:'olx',kind:'publish-listing'});
  const claim=store.claimNextJob({leaseAt:Date.now()-2000,leaseMs:1000,excludeRunningPlatforms:true});
  assert.equal(claim.id,job.id);
  assert.throws(()=>store.beginJobCommit(claim,{}),/lease|expir/i);
  assert.equal(store.getJob(job.id).status,'running');
  assert.equal(store.abandonExpiredJob(claim).status,'awaiting_verification');
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
