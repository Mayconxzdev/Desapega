import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserCapabilityManager } from '../src/automation/browser-manager.js';
import { HybridAutomationEngine } from '../src/automation/router.js';

test('profile lock rejects two managers in the same process; foreign token cannot release', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-lock-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const a = new BrowserCapabilityManager(), b = new BrowserCapabilityManager();
  const first = a.acquireProfileLock('lab',dir);
  assert.throws(() => b.acquireProfileLock('lab',dir), /bloqueado/);
  assert.equal(b.releaseProfileLock(dir,first.fencingToken+1),false);
  assert.equal(a.releaseProfileLock(dir,first.fencingToken),true);
  const second = b.acquireProfileLock('lab',dir);
  assert.notEqual(second.fencingToken,first.fencingToken);
  assert.equal(a.releaseProfileLock(dir,first.fencingToken),false);
  assert.equal(b.releaseProfileLock(dir,second.fencingToken),true);
});

test('8GB profile refuses a second concurrent browser and retains lock until close', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desapega-limit-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  let close;
  const engine = new HybridAutomationEngine({config:{dataDir:dir,ramGb:8},browserLoader:async()=>({chromium:{
    launchPersistentContext:async()=>({close:()=>new Promise(resolve=>{close=resolve;})})
  }})});
  const first = await engine.launchPersistentContext('olx');
  await assert.rejects(engine.launchPersistentContext('facebook'),/Limite/);
  const closing=first.context.close();
  await assert.rejects(engine.launchPersistentContext('facebook'),/Limite/);
  close(); await closing;
  const next=await engine.launchPersistentContext('facebook');
  const end=next.context.close();close();await end;
});
