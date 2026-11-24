import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {SessionLock,runOwnedSession,closeInteractiveSession} from '../src/automation/session-runtime.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function fixture({launchGate=null,closeGate=null,closeError=false}={}){
 const ctx=new EventEmitter(),page={bringToFront:async()=>{}};let launches=0,closes=0,releases=0;
 ctx.pages=()=>[page];ctx.close=async()=>{closes++;if(closeGate)await closeGate.promise;if(closeError)throw Error('close failed');ctx.emit('close');};
 const engine={lock:new SessionLock(),activePageLeases:new Map(),openInteractiveSessions:new Map(),evidenceDir:'.',ensureEvidenceDir:()=>{},browserManager:{releaseActive:()=>{releases++;}},captureScreenshot:async()=>null,launchPersistentContext:async()=>{launches++;if(launchGate)await launchGate.promise;return {context:ctx,channel:'fixture'};}};
 return {ctx,engine,page,launches:()=>launches,closes:()=>closes,releases:()=>releases};
}
test('acquires the platform before asynchronous browser launch',async()=>{
 const gate=deferred(),f=fixture({launchGate:gate});const first=runOwnedSession(f.engine,'olx',async()=>42);
 await assert.rejects(runOwnedSession(f.engine,'olx',async()=>assert.fail('overlap')),/controlada/);assert.equal(f.launches(),1);gate.resolve();assert.equal((await first).result,42);assert.equal(f.engine.lock.busy('olx'),false);
});
test('external browser close does not release task ownership prematurely',async()=>{
 const task=deferred(),started=deferred(),f=fixture();const first=runOwnedSession(f.engine,'olx',async()=>{started.resolve();return task.promise;});await started.promise;
 f.ctx.emit('close');assert.equal(f.engine.lock.busy('olx'),true);await assert.rejects(runOwnedSession(f.engine,'olx',async()=>assert.fail()),/controlada/);task.resolve('done');await first;assert.equal(f.closes(),0);assert.equal(f.engine.lock.busy('olx'),false);
});
test('holds lock while context closes and releases exactly once after cleanup',async()=>{
 const gate=deferred(),f=fixture({closeGate:gate});const task=runOwnedSession(f.engine,'olx',async()=>1);
 while(!f.closes())await new Promise(r=>setImmediate(r));assert.equal(f.engine.lock.busy('olx'),true);
 await assert.rejects(closeInteractiveSession(f.engine,'olx'),/controlada/);gate.resolve();await task;assert.equal(f.releases(),1);assert.equal(f.engine.lock.busy('olx'),false);
});
test('retained session remains reachable; failed close retains profile; supplied context is not closed',async()=>{
 const f=fixture();await runOwnedSession(f.engine,'lab',async()=>1,{closeOnFinish:false});assert.equal(f.engine.openInteractiveSessions.get('lab').context,f.ctx);await runOwnedSession(f.engine,'lab',async()=>2,{closeOnFinish:false});assert.equal(f.launches(),1);assert.equal(await closeInteractiveSession(f.engine,'lab'),true);assert.equal(f.closes(),1);
 const g=fixture({closeError:true});await runOwnedSession(g.engine,'lab',async()=>3);assert.equal(g.engine.openInteractiveSessions.get('lab').context,g.ctx);await assert.rejects(closeInteractiveSession(g.engine,'lab'),/close failed/);assert.equal(g.engine.openInteractiveSessions.get('lab').context,g.ctx);assert.equal(g.releases(),0);
 const h=fixture();await runOwnedSession(h.engine,'lab',async()=>4,{context:h.ctx});assert.equal(h.closes(),0);assert.equal(h.launches(),0);
});
test('real-platform sessions do not capture private screenshots or traces by default',async()=>{
 const f=fixture();let captures=0,traces=0;f.engine.captureScreenshot=async()=>{captures++;return 'fixture';};f.ctx.tracing={start:async()=>{traces++;},stop:async()=>{traces++;}};
 await assert.rejects(runOwnedSession(f.engine,'facebook',async()=>{throw Error('failure');}),/failure/);assert.equal(captures,0);assert.equal(traces,0);
 const g=fixture();g.engine.captureScreenshot=async()=>{captures++;return 'fixture';};g.ctx.tracing=f.ctx.tracing;await runOwnedSession(g.engine,'lab',async()=>1,{captureSuccessScreenshot:true});assert.equal(captures,1);assert.equal(traces,2);
});
