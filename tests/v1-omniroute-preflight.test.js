import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectOmniRoute} from '../src/ai/omniroute-preflight.js';
const settings={freeAccessPolicy:'strict',hidePaidModels:true,excludeTosAvoid:true};
const candidate={provider:'fixture',modelStr:'fixture/free',connectionId:'fixture-account',freeAccessExclusion:null,excluded:false,reachable:true,connectionCooldown:false,modelLocked:false,breakerState:'CLOSED'};
const fixture=(policy=settings,candidates=[candidate])=>{const calls=[];return {calls,fetcher:async(url,opts)=>{calls.push({url,opts});return new Response(JSON.stringify(url.endsWith('/api/settings')?policy:{channel:'auto/fast',candidates}),{status:200});}};};
const options={managementToken:'fixture-admin',inferenceToken:'fixture-inference'};
test('read-only loopback preflight checks separate credentials and never enables dispatch',async()=>{
 const f=fixture();const result=await inspectOmniRoute({...options,fetcher:f.fetcher});assert.deepEqual(result,{status:'diagnostic_passed',reason:null,eligibleCandidates:1,dispatchEnabled:false});
 assert.deepEqual(f.calls.map(c=>[c.url,c.opts.method,c.opts.redirect,c.opts.headers.Authorization]),[['http://127.0.0.1:20128/api/settings','GET','error','Bearer fixture-admin'],['http://127.0.0.1:20128/v1/auto-combo/fast/candidates','GET','error','Bearer fixture-inference']]);
 assert.ok(!JSON.stringify(result).includes('fixture'));
});
test('any missing or weakened strict setting blocks before inspecting candidates',async()=>{
 for(const policy of [{...settings,freeAccessPolicy:'off'},{...settings,hidePaidModels:false},{...settings,excludeTosAvoid:false},{}]){const f=fixture(policy);assert.equal((await inspectOmniRoute({...options,fetcher:f.fetcher})).reason,'strict_policy_not_verified');assert.equal(f.calls.length,1);}
});
test('rejects unknown eligibility, exhausted or excluded accounts, missing fields and open circuit',async()=>{
 const f=fixture(settings,[{...candidate,freeAccessExclusion:'quota-exhausted'},{...candidate,freeAccessExclusion:undefined},{...candidate,excluded:true},{...candidate,reachable:false},{...candidate,connectionCooldown:true},{...candidate,modelLocked:true},{...candidate,breakerState:'OPEN'},{}]);assert.equal((await inspectOmniRoute({...options,fetcher:f.fetcher})).reason,'no_eligible_candidates_reported');
});
test('rejects invalid ports, absent credentials and transport failure without secret details',async()=>{
 assert.equal((await inspectOmniRoute({...options,port:80})).reason,'invalid_loopback_port');assert.equal((await inspectOmniRoute({})).reason,'credentials_required');
 const r=await inspectOmniRoute({...options,fetcher:async()=>{throw Error('fixture-admin');}});assert.equal(r.reason,'diagnostic_unavailable');assert.ok(!JSON.stringify(r).includes('fixture-admin'));
});
