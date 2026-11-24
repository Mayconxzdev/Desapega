import test from 'node:test';
import assert from 'node:assert/strict';
import {RecoveryCoordinator} from '../src/automation/recovery-coordinator.js';
const hit={locator:{count:async()=>1}};
test('persists measured executor history by operation and restores adaptive order',async()=>{
 let saved=[];const order=[];const strategies=[{id:'a',tier:1,resolve:async()=>{order.push('a');return null;}},{id:'b',tier:1,resolve:async()=>{order.push('b');return hit;}}];
 const c=new RecoveryCoordinator({save:s=>{saved=s;}});assert.equal((await c.resolve(strategies,{platform:'lab',kind:'fill'})).executor,'b');assert.deepEqual(order,['a','b']);
 const next=new RecoveryCoordinator({load:()=>saved});order.length=0;assert.equal((await next.resolve(strategies,{platform:'lab',kind:'fill'})).executor,'b');assert.deepEqual(order,['b']);
 order.length=0;await next.resolve(strategies,{platform:'lab',kind:'select'});assert.deepEqual(order,['a','b']);
});
test('hung read-only executor times out and late resolution is not accepted',async()=>{
 let finish;const c=new RecoveryCoordinator({strategyTimeoutMs:20,budgetMs:100});
 const result=await c.resolve([{id:'slow',tier:1,resolve:()=>new Promise(r=>{finish=r;})},{id:'fast',tier:1,resolve:async()=>hit}],{platform:'lab'});
 assert.equal(result.executor,'fast');finish(hit);await Promise.resolve();const slow=c.snapshot().find(x=>x.id==='lab:slow');assert.equal(slow.timeouts,1);assert.equal(slow.successes,0);
});
test('repeated errors trigger cooldown, ordinary no-match does not; challenge aborts all fallbacks',async()=>{
 let now=1000,calls=0;const c=new RecoveryCoordinator({clock:()=>now});const bad={id:'bad',tier:1,resolve:async()=>{calls++;throw Error('offline');}};
 for(let i=0;i<4;i++)await c.resolve([bad]);assert.equal(calls,3);now+=30001;await c.resolve([bad]);assert.equal(calls,4);
 const empty={id:'empty',tier:1,resolve:async()=>null};for(let i=0;i<5;i++)await c.resolve([empty]);assert.equal(c.snapshot().find(x=>x.id==='unknown:empty').attempts,5);
 await assert.rejects(c.resolve([{id:'blocked',tier:1,resolve:async()=>assert.fail()}],{beforeAttempt:()=>{throw Object.assign(Error('challenge'),{code:'SECURITY_CHALLENGE'});}}),/challenge/);
});
