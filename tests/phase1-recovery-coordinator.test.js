import test from 'node:test';
import assert from 'node:assert/strict';
import { RecoveryCoordinator } from '../src/automation/recovery-coordinator.js';
const hit = { locator:{count:async()=>1} };
test('read-only executor failure selects independent fallback and learns its success',async()=>{
 const c=new RecoveryCoordinator(), order=[];
 const strategies=[
  {id:'first',tier:1,resolve:async()=>{order.push('first');throw Error('changed DOM');}},
  {id:'second',tier:1,resolve:async()=>{order.push('second');return hit;}},
  {id:'vision',tier:2,resolve:async()=>assert.fail('higher trust already succeeded')}
 ];
 assert.equal((await c.resolve(strategies,{platform:'lab'})).executor,'second');
 assert.deepEqual(order,['first','second']);
 order.length=0;
 assert.equal((await c.resolve(strategies,{platform:'lab'})).executor,'second');
 assert.deepEqual(order,['second']);
});
test('ambiguity is not success; security failure aborts rather than routing around it',async()=>{
 const c=new RecoveryCoordinator();
 assert.equal(await c.resolve([{id:'ambiguous',tier:1,resolve:async()=>({locator:{count:async()=>2}})}]),null);
 await assert.rejects(c.resolve([
  {id:'security',tier:1,resolve:async()=>{throw Object.assign(Error('challenge'),{code:'SECURITY_CHALLENGE'});}},
  {id:'fallback',tier:2,resolve:async()=>assert.fail('security must stop fallback')}
 ]),/challenge/);
});

test('failed locator verification is not accepted and next executor is called',async()=>{
 const c=new RecoveryCoordinator();
 const result=await c.resolve([
  {id:'broken',tier:1,resolve:async()=>({locator:{count:async()=>{throw Error('closed page');}}})},
  {id:'valid',tier:1,resolve:async()=>hit}
 ]);
 assert.equal(result.executor,'valid');
 assert.equal(await c.resolve([{id:'invalid',tier:1,resolve:async()=>({locator:{}})}]),null);
});
