import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {Store} from '../../src/store.js';
import {computeCommercialMetrics} from '../../src/runtime/metrics.js';

function fixture(t){
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-metrics-'));
 const store=new Store(dir);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});});
 return store;
}
test('all seven metrics are returned without customer details or fabricated success on empty database',t=>{
 const store=fixture(t),s=computeCommercialMetrics(store);
 assert.equal(s.publish_success_rate.value,null);
 assert.equal(s.reply_p95.ms,null);
 assert.equal(s.guard_reject_rate.value,null);
 assert.equal(s.quota_burn_pct.openrouter.value,null);
 assert.equal(s.draft_leak.value,null);
 assert.equal(s.false_sale_rate.value,null);
 assert.equal(s.autonomy_level,'A0');
 assert.doesNotMatch(JSON.stringify(s),/priceCents|externalUrl|buyerText|secret/i);
});
test('only confirmed real-platform effects count; lab fixture does not elevate commercial success',t=>{
 const store=fixture(t);
 for(const platform of ['lab','olx']){
  const j=store.addJob({platform,kind:'publish-listing',idempotencyKey:'publish-'+platform});
  const claimed=store.claimNextJob();
  assert.equal(claimed.id,j.id);
  store.setClaimedJobStatus(claimed,'completed');
  store.recordEvidence({entityType:'job',entityId:j.id,action:'publish-listing',status:'completed',
   details:{verified:true,externalUrl:platform==='olx'?'https://www.olx.com.br/d/celular-123456789':'http://127.0.0.1:4177/lab',listingStatus:'active'}});
 }
 let s=computeCommercialMetrics(store);
 assert.equal(s.publish_success_rate.value,100);
 assert.equal(s.publish_success_rate.total,1);
 assert.equal(s.draft_leak.value,0);assert.equal(s.draft_leak.observed,1);
 store.addJob({platform:'facebook',kind:'publish-listing',idempotencyKey:'unverified'});
 const claim=store.claimNextJob();store.setClaimedJobStatus(claim,'awaiting_verification');
 s=computeCommercialMetrics(store);
 assert.equal(s.publish_success_rate.total,2);assert.equal(s.publish_success_rate.value,50);
});
test('quota, guard, reply and sale metrics state their denominator and time window',t=>{
 const store=fixture(t),day=new Date().toISOString().slice(0,10);
 store.setSetting('ai.freeCloud.openrouter.key','encrypted-placeholder');
 store.setSetting('ai.freeCloud.ledger',{day,count:22});
 store.setSetting('ai.groq.speech.key','encrypted-placeholder');
 store.setSetting('ai.groq.speech.ledger',{day,requests:4,seconds:100});
 store.setSetting('autonomy.level','A2');
 store.setSetting('autonomy.incidents.v1',[{type:'false_sale',ref:'test',at:Date.now()}]);
 const j=store.addJob({platform:'facebook',kind:'reply-buyer',idempotencyKey:'reply-1'});
 const claimed=store.claimNextJob();store.setClaimedJobStatus(claimed,'completed');
 store.audit('reply.guard_fallback',{reason:'mismatch'});
 const s=computeCommercialMetrics(store);
 assert.equal(s.reply_p95.sample,1);assert.ok(s.reply_p95.ms>=0);
 assert.equal(s.guard_reject_rate.value,100);
 assert.equal(s.quota_burn_pct.openrouter.value,48.9);
 assert.equal(s.quota_burn_pct.groq.value,20);
 assert.equal(s.false_sale_rate.value,100);
 assert.equal(s.autonomy_level,'A2');
 assert.equal(s.window.days,30);
});
test('invalid time windows are rejected',t=>{
 const store=fixture(t);
 for(const opts of [{at:-1},{days:0},{days:91},{at:1.2}])assert.throws(()=>computeCommercialMetrics(store,opts),/window/);
});
