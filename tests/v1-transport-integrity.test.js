import test from 'node:test';
import assert from 'node:assert/strict';
import {TransportFailoverOrchestrator} from '../src/automation/transport-failover.js';
const make=()=>new TransportFailoverOrchestrator({transports:['one','two'].map(id=>({id,dependencyGroup:id,platforms:['olx'],operations:['publish','readInbox']}))});
test('structured technical failure uses a distinct qualified transport and diagnostics omit content',async()=>{
 const o=make();
 const record=await o.executeWithFailover({platform:'olx',operation:'readInbox',onlyProvided:true,validateResult:r=>r.verified===true,executors:{one:async()=>({ok:false,errorClass:'dependency_unhealthy'}),two:async()=>({verified:true,messages:['PRIVATE-FIXTURE']})}});
 assert.equal(record.ok,true);assert.equal(record.selectedTransport,'two');assert.equal(record.attempted.length,2);
 assert.equal(JSON.stringify(o.independenceMatrix()).includes('PRIVATE-FIXTURE'),false);
});
test('external restriction returned rather than thrown stops all fallback',async()=>{
 const o=make();let calls=0;
 const record=await o.executeWithFailover({platform:'olx',operation:'readInbox',executors:{one:async()=>({status:'assisted_required',reason:'CAPTCHA required'}),two:async()=>{calls++;return {verified:true};}}});
 assert.equal(record.externalRestriction,true);assert.equal(calls,0);assert.equal(record.attempted.length,1);
});
test('post-commit technical failure never retries through another transport',async()=>{
 const o=make();let committed=false,calls=0;
 const record=await o.executeWithFailover({platform:'olx',operation:'publish',commitStarted:()=>committed,strictPreCommit:true,executors:{one:async()=>{committed=true;throw Error('network');},two:async()=>{calls++;return {verified:true};}}});
 assert.equal(record.requiresReconciliation,true);assert.equal(calls,0);assert.equal(record.status,'awaiting_verification');
});
test('unverified mutation and unknown error do not qualify as safe precommit fallback',async()=>{
 const o=make();let calls=0;
 const r=await o.executeWithFailover({platform:'olx',operation:'publish',strictPreCommit:true,validateResult:r=>r.verified===true,executors:{one:async()=>({status:'published',verified:false}),two:async()=>{calls++;return {verified:true};}}});
 assert.equal(r.ok,false);assert.equal(r.status,'assisted_required');assert.equal(calls,0);
});
