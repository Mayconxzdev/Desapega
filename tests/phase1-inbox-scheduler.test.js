import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.js';
import {WorkerQueue} from '../src/worker.js';
import {scheduleInboxPolls,inboxJobCurrent} from '../src/runtime/inbox-scheduler.js';

function fixture(t){
 const dataDir=mkdtempSync(join(tmpdir(),'desapega-inbox-poll-'));const store=new Store(dataDir);
 t.after(()=>{store.close();rmSync(dataDir,{recursive:true,force:true});});
 const config={dataDir,livePublishingEnabled:true,syncInboxIntervalMs:1000,inboxWakeOnHints:true},worker=new WorkerQueue({store,config});
 mkdirSync(join(dataDir,'sessions'));
 const product=store.addProduct({title:'Pixel 8',price:500,description:'Fixture'});
 for(const platform of ['olx','facebook']){
  writeFileSync(join(dataDir,'sessions',platform+'.state.enc'),'synthetic fixture '+platform);
  store.upsertAccount({platform,status:'connected',session:{storageStatePath:join(dataDir,'sessions',platform+'.state.enc')}});
  const listing=store.saveListingDraft(product.id,platform,{title:product.title,priceCents:50000});
  store.updateListingStatus(listing.id,'published',platform==='olx'?'https://www.olx.com.br/d/celular-123456789':'https://www.facebook.com/marketplace/item/123456789');
 }
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:['readInbox']},facebook:{homologatedOperations:['readInbox']}});
 const tick=(at=Date.now())=>scheduleInboxPolls({store,config,worker,authorize:()=>({allowed:true}),at});
 return {store,config,worker,tick,product,dataDir};
}

test('scheduler deduplicates and cancels an obsolete queued session without blocking the other platform',t=>{
 const {store,config,tick,dataDir}=fixture(t);const at=Date.now();
 const jobs=tick(at);assert.equal(jobs.length,2);assert.equal(tick(at+1000).length,0);
 const old=jobs.find(j=>j.platform==='olx');assert.equal(inboxJobCurrent(store,config,old),true);
 writeFileSync(join(dataDir,'sessions','olx.state.enc'),'rotated synthetic session');
 assert.equal(inboxJobCurrent(store,config,old),false);
 const fresh=tick(at+2000);assert.equal(fresh.length,1);assert.equal(fresh[0].platform,'olx');assert.notEqual(fresh[0].id,old.id);
 assert.equal(store.getJob(old.id).status,'cancelled');
});

test('ambiguous read is throttled per session, completed read can continue, and sold inventory stops scheduling',t=>{
 const {store,tick,product}=fixture(t);const at=Date.now();const jobs=tick(at);
 for(const job of jobs)store.setJobStatus(job.id,job.platform==='olx'?'needs_attention':'completed');
 const last=Date.parse(store.getJob(jobs.find(j=>j.platform==='facebook').id).updatedAt);
 const next=tick(last+1000);assert.equal(next.length,1);assert.equal(next[0].platform,'facebook');
 store.setSetting('sales.confirmed-sold.'+product.id,true);
 assert.equal(tick(last+2000).length,0);
 assert.equal(store.getJob(next[0].id).status,'cancelled');
 assert.equal(tick(at+120000).length,0);
});

test('disabled, paused, unauthorised or disconnected accounts cannot schedule reads',t=>{
 const {store,config,worker,tick}=fixture(t);
 worker.pause();assert.deepEqual(tick(),[]);worker.resume();
 config.livePublishingEnabled=false;assert.deepEqual(tick(),[]);config.livePublishingEnabled=true;
 assert.deepEqual(scheduleInboxPolls({store,config,worker,authorize:()=>({allowed:false})}),[]);
 store.upsertAccount({platform:'olx',status:'session_unverified'});
 const jobs=tick();assert.equal(jobs.length,1);assert.equal(jobs[0].platform,'facebook');
});

test('extension wake-up is scoped to one platform and still requires existing authorization',t=>{
 const {store,config,worker}=fixture(t);
 const at=Date.now();
 const wake=(authorize,when=at)=>scheduleInboxPolls({store,config,worker,authorize,at:when,onlyPlatform:'olx',trigger:'extension_push'});
 assert.deepEqual(wake(()=>({allowed:false})),[]);
 const jobs=wake(()=>({allowed:true}));
 assert.equal(jobs.length,1);assert.equal(jobs[0].platform,'olx');
 assert.equal(jobs[0].payload.trigger,'extension_push');
 assert.deepEqual(wake(()=>({allowed:true}),at+100),[]);
 store.setJobStatus(jobs[0].id,'completed');
 assert.deepEqual(wake(()=>({allowed:true}),at+1000),[]);
 assert.equal(wake(()=>({allowed:true}),at+12000).length,1);
 assert.equal(store.listJobs({platform:'facebook'}).length,0);
});

test('extension hints only schedule the selected authorised platform, bounded by interval and queue',t=>{
 const {store,config,worker}=fixture(t);config.syncInboxIntervalMs=45000;
 const at=Date.now(),hint=(time,platform='olx',allow=true)=>scheduleInboxPolls({store,config,worker,at:time,platformHint:platform,authorize:()=>({allowed:allow})});
 assert.deepEqual(hint(at,'invalid'),[]);assert.deepEqual(hint(at,'olx',false),[]);
 const first=hint(at);assert.equal(first.length,1);assert.equal(first[0].platform,'olx');assert.equal(first[0].payload.trigger,'extension_hint');
 assert.deepEqual(hint(at+20000),[]);store.setJobStatus(first[0].id,'completed');
 assert.deepEqual(hint(at+1000),[]);
 assert.equal(hint(at+20000).length,1);
 assert.equal(hint(at+20000,'facebook').length,1);
});

test('periodic preferences enforce elapsed time across bucket boundaries and suppress notification wake-ups',t=>{
 const {store,config,worker,tick}=fixture(t);
 config.inboxWakeOnHints=false;store.setSetting('sales.inbox-interval-minutes',20);
 const at=Date.now(),first=tick(at);
 assert.equal(first.length,2);
 for(const j of first)store.setJobStatus(j.id,'completed');
 const times=first.map(j=>Date.parse(store.getJob(j.id).updatedAt));
 const last=Math.max(...times),earliest=Math.min(...times);
 const wake=when=>scheduleInboxPolls({store,config,worker,authorize:()=>({allowed:true}),at:when,onlyPlatform:'olx',trigger:'extension_push'});
 assert.deepEqual(wake(last+1000),[]);
 assert.deepEqual(tick(earliest+1199999),[]);
 assert.equal(tick(last+1200000).length,2);
 assert.deepEqual(wake(last+1200001),[]);
});
test('changing the interval takes effect without restarting and no active inventory means no reads',t=>{
 const {store,config,tick,product}=fixture(t);config.inboxWakeOnHints=false;
 store.setSetting('sales.inbox-interval-minutes',30);
 const jobs=tick();for(const j of jobs)store.setJobStatus(j.id,'completed');
 const last=Math.max(...jobs.map(j=>Date.parse(store.getJob(j.id).updatedAt)));
 assert.deepEqual(tick(last+10*60000),[]);
 store.setSetting('sales.inbox-interval-minutes',10);
 const next=tick(last+10*60000);assert.equal(next.length,2);
 for(const j of next)store.setJobStatus(j.id,'completed');
 store.setSetting('sales.confirmed-sold.'+product.id,true);
 assert.deepEqual(tick(last+24*60*60000),[]);
});
