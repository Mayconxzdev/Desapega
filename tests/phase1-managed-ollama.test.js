import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { ManagedOllama, downloadVerifiedRelease } from '../src/runtime/ollama-runtime.js';
const bytes=Buffer.from('fixture archive'),sha256=createHash('sha256').update(bytes).digest('hex');
const release={version:'1.2.3',asset:'ollama-windows-amd64.zip',sha256,maxBytes:100,minDiskBytes:200};
const response=()=>new Response(bytes);
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-runtime-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function fixture(t,options={}){
 const dataDir=temp(t);let spawned=0,killed=0,healthy=false,downloads=0,child;
 const runtime=new ManagedOllama({dataDir,release,platform:'win32',arch:'x64',fetcher:async()=>{downloads++;return response();},extract:async(archive,folder)=>{assert.deepEqual(fs.readFileSync(archive),bytes);fs.writeFileSync(path.join(folder,'ollama.exe'),'fixture executable');fs.mkdirSync(path.join(folder,'lib'));fs.writeFileSync(path.join(folder,'lib','runner.dll'),'fixture library');},spawnProcess:(exe,args,opts)=>{spawned++;assert.equal(path.basename(exe),'ollama.exe');assert.deepEqual(args,['serve']);assert.equal(opts.env.OLLAMA_HOST,'127.0.0.1:11434');assert.equal(opts.env.OLLAMA_NO_CLOUD,'1');assert.equal(opts.env.DESAPEGA_TEST_SECRET,undefined);child=new EventEmitter();child.kill=()=>{killed++;healthy=false;child.emit('exit');};healthy=true;return child;},probeRuntime:async()=>healthy?'fixture':null,isPortBusy:async()=>false,freeDisk:()=>1000,sleep:async()=>{},...options});
 t.after(()=>runtime.close());return {runtime,dataDir,spawned:()=>spawned,killed:()=>killed,downloads:()=>downloads,crash:()=>{healthy=false;child.emit('exit');}};
}
test('verified stream follows only approved release hosts and checks exact bytes',async t=>{
 const file=path.join(temp(t),'asset.zip');let calls=0;
 const result=await downloadVerifiedRelease(file,{release,fetcher:async url=>{calls++;if(calls===1){assert.equal(url.hostname,'github.com');return new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/asset'}});}return response();}});
 assert.equal(result.digest,sha256);assert.deepEqual(fs.readFileSync(file),bytes);assert.equal(calls,2);
 await assert.rejects(downloadVerifiedRelease(file,{release,fetcher:response}),/EEXIST/);assert.deepEqual(fs.readFileSync(file),bytes);
});
test('rejects untrusted redirect, oversized stream, incorrect digest and removes failed staging file',async t=>{
 const dir=temp(t);let calls=0;const file=path.join(dir,'asset.zip');
 await assert.rejects(downloadVerifiedRelease(file,{release,fetcher:async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://example.org/evil'}});}}),/não autorizada/);assert.equal(calls,1);
 await assert.rejects(downloadVerifiedRelease(file,{release:{...release,maxBytes:3},fetcher:response}),/limite/);assert.equal(fs.existsSync(file),false);
 await assert.rejects(downloadVerifiedRelease(file,{release:{...release,sha256:'a'.repeat(64)},fetcher:response}),/não confere/);assert.equal(fs.existsSync(file),false);
});
test('installation needs consent, then starts an owned runtime once and restores after crash with a bounded restart budget',async t=>{
 const f=fixture(t);assert.equal((await f.runtime.prepare()).state,'runtime_consent_required');assert.equal(f.downloads(),0);
 const [a,b]=await Promise.all([f.runtime.prepare({allowInstall:true}),f.runtime.prepare({allowInstall:true})]);assert.equal(a.state,'ready');assert.equal(b.state,'ready');assert.equal(f.downloads(),1);assert.equal(f.spawned(),1);
 f.crash();await f.runtime.tick();assert.equal(f.spawned(),2);f.crash();await f.runtime.tick();assert.equal(f.spawned(),3);f.crash();await f.runtime.tick();assert.equal(f.runtime.status().state,'restart_limit');assert.equal(f.spawned(),3);
});
test('external runtime is reused without install or kill; occupied port is left alone',async t=>{
 const f=fixture(t,{probeRuntime:async()=> 'external'});assert.equal((await f.runtime.prepare({allowInstall:true})).state,'external_ready');await f.runtime.close();assert.equal(f.killed(),0);assert.equal(f.downloads(),0);
 const g=fixture(t,{isPortBusy:async()=>true});assert.equal((await g.runtime.prepare({allowInstall:true})).state,'port_occupied');assert.equal(g.spawned(),0);
});
test('low disk, unsupported platform and tampered executable prevent launch',async t=>{
 const f=fixture(t,{freeDisk:()=>0});assert.equal((await f.runtime.prepare({allowInstall:true})).state,'insufficient_disk');assert.equal(f.downloads(),0);
 const g=fixture(t,{platform:'linux'});assert.equal((await g.runtime.prepare({allowInstall:true})).state,'unsupported_platform');assert.equal(g.downloads(),0);
 const h=fixture(t);await h.runtime.prepare({allowInstall:true});h.crash();fs.writeFileSync(path.join(h.runtime.folder,'ollama.exe'),'changed');assert.equal((await h.runtime.prepare({allowInstall:true})).state,'runtime_integrity_failed');assert.equal(h.spawned(),1);
});
test('runtime verifies its complete extracted tree and does not inherit unrelated secrets',async t=>{
 const old=process.env.DESAPEGA_TEST_SECRET;process.env.DESAPEGA_TEST_SECRET='synthetic';
 t.after(()=>{if(old===undefined)delete process.env.DESAPEGA_TEST_SECRET;else process.env.DESAPEGA_TEST_SECRET=old;});
 const f=fixture(t);assert.equal((await f.runtime.prepare({allowInstall:true})).state,'ready');f.crash();
 const lib=path.join(f.runtime.folder,'lib','runner.dll');fs.writeFileSync(lib,'changed');
 assert.equal(await f.runtime.verifiedExecutable(),null);assert.equal((await f.runtime.prepare({allowInstall:true})).state,'runtime_integrity_failed');assert.equal(f.spawned(),1);
 fs.writeFileSync(lib,'fixture library');assert.ok(await f.runtime.verifiedExecutable());
 fs.writeFileSync(path.join(f.runtime.folder,'unexpected.dll'),'new file');assert.equal(await f.runtime.verifiedExecutable(),null);
});
test('three failed probes terminate only the owned process and shutdown prevents respawn',async t=>{
 let healthy=false;const f=fixture(t,{probeRuntime:async()=>healthy?'fixture':null,sleep:async()=>{healthy=true;}});
 await f.runtime.prepare({allowInstall:true});healthy=false;await f.runtime.tick();await f.runtime.tick();assert.equal(f.killed(),0);await f.runtime.tick();assert.equal(f.killed(),1);await f.runtime.close();await f.runtime.tick();assert.equal(f.spawned(),1);
});
