import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RuntimeHeartbeat } from '../src/runtime/heartbeat.js';

test('heartbeat publishes monotonic sequence and removes its own files on shutdown',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-heartbeat-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const h=new RuntimeHeartbeat({dataDir:dir,pid:1234,intervalMs:60000});
 const other=new RuntimeHeartbeat({dataDir:dir,pid:1235,intervalMs:60000});
 t.after(()=>{h.stop();other.stop();});
 h.start();other.start();
 assert.equal(fs.readFileSync(h.path,'utf8'),'1');
 h.start();
 assert.equal(fs.readFileSync(h.path,'utf8'),'1');
 assert.equal(h.pulse(),true);
 assert.equal(fs.readFileSync(h.path,'utf8'),'2');
 h.stop();
 assert.equal(fs.existsSync(h.path),false);
 assert.equal(fs.existsSync(other.path),true);
});
test('heartbeat write failure does not crash commercial worker',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-heartbeat-fault-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'file');fs.writeFileSync(file,'x');
 const faults=[];
 const h=new RuntimeHeartbeat({dataDir:file,onError:e=>faults.push(e)});
 assert.equal(h.pulse(),false);
 assert.deepEqual(faults,['heartbeat_write_failed']);
});
