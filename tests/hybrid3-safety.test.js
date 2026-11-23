import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.js';
import { WorkerQueue } from '../src/worker.js';

async function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-safety-'));
  const store = new Store(dir);
  try { await fn(store); } finally { store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('resultado incerto de publicação não vira publicado nem é repetido sem prova', () => fixture(async store => {
  const p = store.addProduct({title:'iPhone 13', price:1900, description:'Usado'});
  const j = store.addJob({productId:p.id, platform:'lab', kind:'publish-listing'});
  let calls = 0;
  const worker = new WorkerQueue({store, handlers:{publishListing: async () => {
    calls++; return {status:'awaiting_verification',listingUrl:'http://127.0.0.1:4177/lab'};
  }}});
  assert.equal((await worker.processNext()).job.status, 'awaiting_verification');
  assert.equal((await worker.reconcileAwaitingVerification())[0].outcome, 'still_uncertain');
  assert.equal(store.getJob(j.id).status, 'awaiting_verification');
  assert.equal(await worker.processNext(), null);
  assert.equal(calls, 1);
  assert.notEqual(store.getListingByProductAndPlatform(p.id,'lab').status,'published');
}));

test('retomada após interrupção preserva incerteza de mutação externa', () => fixture(async store => {
  const p = store.addProduct({title:'Samsung S23', price:1600, description:'Usado'});
  const j = store.addJob({productId:p.id, platform:'olx', kind:'publish-listing'});
  store.claimNextJob();
  new WorkerQueue({store}).recoverOnStartup();
  assert.equal(store.getJob(j.id).status,'awaiting_verification');
}));

test('resposta sem confirmação ou atualização não implementada não vira sucesso', () => fixture(async store => {
  const p = store.addProduct({title:'Samsung S23', price:1600, description:'Usado'});
  store.addJob({productId:p.id, platform:'lab', kind:'reply-buyer'});
  store.addJob({productId:p.id, platform:'lab', kind:'update-listing'});
  const worker = new WorkerQueue({store, handlers:{
    replyBuyer:async()=>({status:'awaiting_verification',verified:false}),
    updateListing:async()=>({status:'not_implemented'})
  }});
  const results = await worker.processAll(5);
  assert.equal(results.find(r=>r.job.kind==='reply-buyer').job.status,'awaiting_verification');
  assert.equal(results.find(r=>r.job.kind==='update-listing').job.status,'needs_attention');
}));
