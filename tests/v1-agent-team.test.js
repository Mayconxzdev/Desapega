import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {AgentTeam} from '../src/runtime/agent-team.js';
const fixture=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-agents-'));const store=new Store(dir);t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});return store;};
const action=(team,role,name)=>team.status().roles.find(r=>r.role===role).actions.find(a=>a.action===name);
test('agent dispatch serializes seller operations, reports only metadata, drains on close and rejects new work',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r),order=[];
 const first=team.run('seller.command',async()=>{order.push('first');entered();await gate;return {secret:'PRIVATE-FIXTURE',status:'completed'};});
 await ready;
 const second=team.run('seller.command',()=>{order.push('second');return {status:'prepared'};});
 assert.deepEqual(order,['first']);
 assert.equal(team.status().roles.find(r=>r.role==='vendedor').queued,1);
 const closing=team.close();
 await assert.rejects(team.run('seller.command',()=>{}),/scope_denied/);
 release();await Promise.all([first,second,closing]);
 assert.deepEqual(order,['first','second']);
 assert.equal(action(team,'vendedor','seller.command').returned,2);
 assert.equal(JSON.stringify(team.status()).includes('PRIVATE-FIXTURE'),false);
 await assert.rejects(team.run('toString',()=>{}),/scope_denied/);
});
test('agent scope and lease are checked before invoking trusted effect handler',async t=>{
 const team=new AgentTeam({store:fixture(t)});let called=0;
 await assert.rejects(team.run('listing.publish',()=>called++,{platform:'olx',job:{kind:'reply-buyer',platform:'olx'}}),/scope_mismatch/);
 await assert.rejects(team.runJob({kind:'publish-listing',platform:'olx',id:'unknown'},()=>called++));
 assert.equal(called,0);
 await assert.rejects(team.run('buyer.reply',()=>{throw Error('PRIVATE-ERROR');}),/PRIVATE-ERROR/);
 assert.equal(action(team,'negociador','buyer.reply').failed,1);
 assert.equal(JSON.stringify(team.status()).includes('PRIVATE-ERROR'),false);
 await team.close();
});
test('receipts survive a new runtime and recovery records interruption without replay',async t=>{
 const store=fixture(t);const previous=new AgentTeam({store});
 previous.start('listing.publish','olx');
 const resumed=new AgentTeam({store});resumed.recover();resumed.recover();
 const total=action(resumed,'publicador','listing.publish');
 assert.equal(total.started,1);assert.equal(total.interrupted,1);assert.equal(total.returned,0);
 assert.equal(resumed.status().recent.at(-1).execution,'interrupted');
 const audit=resumed.audit();assert.equal(audit.scope,'local_records_only');assert.equal(audit.jobsAwaitingVerification,0);
 assert.equal(resumed.status().lastAudit.listingsMissingExternalIdentity,0);
 assert.equal(resumed.status().commercialProof,false);
 await Promise.all([previous.close(),resumed.close()]);
});

test('real leased job receives scoped MCP context and cannot use it after the claim ends',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'sync-inbox',platform:'olx',idempotencyKey:'agent-mcp-fixture'});
 const job=store.claimNextJob();
 assert.ok(job);
 let retained;
 const outcome=await team.runJob(job,context=>{
   retained=context;
   assert.equal(context.scope,'leased-job');
   assert.deepEqual(context.tools,['task.status','session.health']);
   assert.deepEqual(context.task,{status:'running',kind:'sync-inbox',platform:'olx',attempts:1});
   assert.equal(context.read('session.health').status,'disconnected');
   assert.throws(()=>context.read('listing.status'),/scope_denied/);
   assert.throws(()=>context.read('msg.send'),/scope_denied/);
   store.setClaimedJobStatus(job,'completed');
   return {status:'completed'};
 });
 assert.equal(outcome.status,'completed');
 assert.throws(()=>retained.read('task.status'),/scope_denied/);
 assert.equal(team.status().actionHub,'lease-scoped-read-only');
 assert.equal(action(team,'vigia','inbox.sync').returned,1);
 assert.ok(!JSON.stringify(team.status()).includes(job.leaseToken));
 await team.close();
});
test('a queued agent cannot obtain MCP context for a superseded lease',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'sync-inbox',platform:'olx',idempotencyKey:'agent-mcp-stale'});
 const job=store.claimNextJob();
 const ctx=team.jobContext('vigia',job);
 store.setClaimedJobStatus(job,'queued');
 const next=store.claimNextJob();
 assert.notEqual(next.leaseToken,job.leaseToken);
 assert.throws(()=>ctx.read('task.status'),/scope_denied/);
 await assert.rejects(team.runJob(job,()=>assert.fail('stale handler executed')));
 await team.runJob(next,c=>{assert.equal(c.task.attempts,2);store.setClaimedJobStatus(next,'completed');});
 await team.close();
});

test('supervisor MCP scope is bound to the reconciliation lease and never implies external proof',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'publish-listing',platform:'olx',idempotencyKey:'supervisor-mcp'});
 const job=store.claimNextJob();
 store.setClaimedJobStatus(job,'awaiting_verification');
 const candidate=store.getJob(job.id);
 assert.throws(()=>team.reconciliationContext(candidate),/scope_denied/);
 const claim=store.claimReconciliation(candidate);
 const context=team.reconciliationContext(claim);
 assert.equal(context.scope,'leased-reconciliation');
 assert.equal(context.task.status,'awaiting_verification');
 assert.equal(context.read('listing.status').externalVerification,false);
 assert.throws(()=>context.read('publish'),/scope_denied/);
 store.releaseReconciliation(claim);
 assert.throws(()=>context.read('task.status'),/scope_denied/);
 const next=store.claimReconciliation(store.getJob(job.id));
 assert.notEqual(next.leaseToken,claim.leaseToken);
 assert.equal(team.reconciliationContext(next).task.status,'awaiting_verification');
 store.releaseReconciliation(next);
 await team.close();
});

test('same durable claim dispatched twice executes only once, including after handler returns',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'sync-inbox',platform:'olx',idempotencyKey:'duplicate-agent-claim'});
 const job=store.claimNextJob();let calls=0,release,entered;
 const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 const handler=async()=>{calls++;entered();await gate;return {status:'completed'};};
 const first=team.runJob(job,handler);await ready;
 const second=team.runJob(job,()=>assert.fail('duplicate handler'));
 release();assert.deepEqual(await first,await second);
 assert.deepEqual(await team.runJob(job,()=>assert.fail('replayed handler')),{status:'completed'});
 assert.equal(calls,1);
 store.setClaimedJobStatus(job,'completed');
 await assert.rejects(team.runJob(job,()=>assert.fail('stale handler')));
 await team.close();
});
test('a failed handler cannot be retried on the same claim',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'sync-inbox',platform:'olx',idempotencyKey:'agent-claim-failure'});
 const job=store.claimNextJob();let calls=0;
 await assert.rejects(team.runJob(job,()=>{calls++;throw Error('fixture failure');}),/fixture failure/);
 await assert.rejects(team.runJob(job,()=>assert.fail('blind retry')),/fixture failure/);
 assert.equal(calls,1);store.setClaimedJobStatus(job,'queued');
 const next=store.claimNextJob();
 await team.runJob(next,()=>store.setClaimedJobStatus(next,'completed'));
 await team.close();
});
test('abrupt child death preserves commit and receipt; restart reconciles without replay', {timeout:30000}, async t=>{
 const {spawn}=await import('node:child_process');
 const {once}=await import('node:events');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-agent-crash-'));
 const code="import {Store} from './src/store.js';import {AgentTeam} from './src/runtime/agent-team.js';const s=new Store(process.env.QA_DIR);const a=new AgentTeam({store:s});s.addJob({kind:'publish-listing',platform:'olx',idempotencyKey:'crash-proof'});const j=s.claimNextJob();await a.runJob(j,async()=>{s.beginJobCommit(j,{});console.log('COMMIT_READY');await new Promise(()=>{setInterval(()=>{},1000)});});";
 const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd:process.cwd(),env:{...process.env,QA_DIR:dir},stdio:['ignore','pipe','pipe']});
 const exited=once(child,'exit');let stderr='',stdout='';
 child.stderr.on('data',c=>stderr+=c);
 let store;
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('child readiness timeout: '+stderr)),15000);
   const done=()=>{clearTimeout(timer);resolve();};
   child.stdout.on('data',c=>{stdout+=c;if(stdout.includes('COMMIT_READY'))done();});
   child.once('error',e=>{clearTimeout(timer);reject(e);});
   child.once('exit',()=>{clearTimeout(timer);if(!stdout.includes('COMMIT_READY'))reject(Error('child exited: '+stderr));});
  });
  child.kill('SIGKILL');await exited;
  store=new Store(dir);const team=new AgentTeam({store});
  const j=store.getJobByIdempotencyKey('crash-proof');
  assert.equal(j.status,'running');assert.ok(store.getJobCommit(j));
  team.recover();store.recoverInterruptedJobs();team.recover();
  assert.equal(store.getJob(j.id).status,'awaiting_verification');
  assert.equal(store.claimNextJob(),null);
  assert.equal(action(team,'publicador','listing.publish').interrupted,1);
  assert.equal(store.listJobs({kind:'publish-listing'}).length,1);
  await team.close();
 }finally{if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited;}store?.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('synchronous reentrant dispatch shares the claim before invoking a handler',async t=>{
 const store=fixture(t),team=new AgentTeam({store});
 store.addJob({kind:'sync-inbox',platform:'olx',idempotencyKey:'agent-reentrant'});
 const job=store.claimNextJob();let nested;
 const result=await team.runJob(job,()=>{nested=team.runJob(job,()=>assert.fail('reentrant duplicate'));return {status:'completed'};});
 assert.deepEqual(await nested,result);
 store.setClaimedJobStatus(job,'completed');await team.close();
});
