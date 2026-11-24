import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {acquireProcessLease} from '../src/runtime/instance-lease.js';
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-lease-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('same process cannot acquire two leases; release is idempotent and token protected',t=>{
 const dir=temp(t),a=acquireProcessLease(dir);assert.equal(a.acquired,true);assert.equal(acquireProcessLease(dir).pid,process.pid);assert.equal(acquireProcessLease(dir).acquired,false);a.release();a.release();
 const b=acquireProcessLease(dir);assert.equal(b.acquired,true);a.release();assert.equal(acquireProcessLease(dir).acquired,false);b.release();assert.equal(fs.existsSync(path.join(dir,'desapega.lock.sqlite')),true);
});
test('real subprocess owns lease, crash releases kernel lock, successor recovers stale metadata', {timeout:10000},async t=>{
 const dir=temp(t);const mod=new URL('../src/runtime/instance-lease.js',import.meta.url).href;
 const code='import {acquireProcessLease} from '+JSON.stringify(mod)+'; const lock=acquireProcessLease('+JSON.stringify(dir)+'); console.log(lock.acquired); setInterval(()=>{},1000);';
 const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','ignore']});const exited=once(child,'exit');
 t.after(async()=>{if(child.exitCode===null&&!child.signalCode){child.kill();await exited;}});
 const [buf]=await once(child.stdout,'data');assert.match(buf.toString(),/true/);
 const blocked=acquireProcessLease(dir);assert.equal(blocked.acquired,false);assert.equal(blocked.pid,child.pid);
 child.kill();await exited;
 assert.equal(fs.existsSync(path.join(dir,'desapega.lock')),true);
 const successor=acquireProcessLease(dir);assert.equal(successor.acquired,true);successor.release();
});
test('legacy live/ambiguous lock is preserved; a confirmed dead PID can be recovered',t=>{
 const dir=temp(t),file=path.join(dir,'desapega.lock');fs.writeFileSync(file,JSON.stringify({pid:process.pid}));assert.equal(acquireProcessLease(dir).acquired,false);assert.equal(fs.existsSync(file),true);
 fs.writeFileSync(file,'{partial');assert.equal(acquireProcessLease(dir).acquired,false);assert.equal(fs.readFileSync(file,'utf8'),'{partial');
 fs.writeFileSync(file,JSON.stringify({pid:2147483647}));const recovered=acquireProcessLease(dir);assert.equal(recovered.acquired,true);recovered.release();
});
