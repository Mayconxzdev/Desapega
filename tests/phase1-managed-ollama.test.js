import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { ManagedOllama, downloadVerifiedRelease, tcpListenerOwnedBy } from '../src/runtime/ollama-runtime.js';
import { createVerifiedLoopbackFetch } from '../src/runtime/managed-http.js';
import { tcpConnectionOwnedBy } from '../src/runtime/windows-tcp-owner.js';
const bytes=Buffer.from('fixture archive'),sha256=createHash('sha256').update(bytes).digest('hex');
const release={version:'1.2.3',asset:'ollama-windows-amd64.zip',sha256,maxBytes:100,minDiskBytes:200};
const response=()=>new Response(bytes);
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-runtime-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
function fixture(t,options={}){
 const dataDir=temp(t);let spawned=0,killed=0,healthy=false,downloads=0,child;
 const runtime=new ManagedOllama({dataDir,release,platform:'win32',arch:'x64',fetcher:async()=>{downloads++;return response();},extract:async(archive,folder)=>{assert.deepEqual(fs.readFileSync(archive),bytes);fs.writeFileSync(path.join(folder,'ollama.exe'),'fixture executable');fs.mkdirSync(path.join(folder,'lib'));fs.writeFileSync(path.join(folder,'lib','runner.dll'),'fixture library');},spawnProcess:(exe,args,opts)=>{spawned++;assert.equal(path.basename(exe),'ollama.exe');assert.deepEqual(args,['serve']);assert.equal(opts.env.OLLAMA_HOST,'127.0.0.1:11434');assert.equal(opts.env.OLLAMA_NO_CLOUD,'1');assert.equal(opts.env.DESAPEGA_TEST_SECRET,undefined);child=new EventEmitter();child.pid=4242;child.kill=()=>{killed++;healthy=false;child.emit('exit');};healthy=true;return child;},probeRuntime:async()=>healthy?'fixture':null,isPortBusy:async()=>false,isListenerOwnedBy:async pid=>pid===4242,freeDisk:()=>1000,sleep:async()=>{},...options});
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
test('startup refuses a responsive port owned by a different process',async t=>{
 const f=fixture(t,{isListenerOwnedBy:async pid=>pid===9999});
 const result=await f.runtime.prepare({allowInstall:true});
 assert.equal(result.owned,false);assert.notEqual(result.state,'ready');assert.equal(f.spawned(),1);assert.equal(f.killed(),1);
});
test('runtime ownership is rechecked against the listener PID after startup',async t=>{
 let ownerPid=4242;const f=fixture(t,{isListenerOwnedBy:async pid=>pid===ownerPid});
 const result=await f.runtime.prepare({allowInstall:true});assert.equal(result.owned,true);
 ownerPid=9999;assert.equal(await f.runtime.ownsEndpoint(),false);assert.equal(f.runtime.status().owned,false);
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

if(process.platform==='win32')test('Windows listener ownership resolves the PID for an isolated loopback port',async t=>{
 const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 assert.equal(await tcpListenerOwnedBy(process.pid,port),true);
 assert.equal(await tcpListenerOwnedBy(process.pid+1,port),false);
});

test('verified loopback fetch sends no HTTP bytes until the established connection owner is accepted',async t=>{
 let requests=0;
 const server=http.createServer((req,res)=>{requests++;req.resume();res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 const fetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:pid=>pid===4242,verifyConnection:async()=>false});
 await assert.rejects(fetcher('http://127.0.0.1:'+port+'/api/pull',{method:'POST',body:'{"model":"fixture"}'}),/owner|propriet|runtime/i);
 assert.equal(requests,0);
});

test('verified loopback fetch sends request bytes over the socket that passed PID verification',async t=>{
 const received=[];
 const server=http.createServer((req,res)=>{let body='';req.setEncoding('utf8');req.on('data',chunk=>body+=chunk);req.on('end',()=>{received.push(body);res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true}');});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;let checked=null;
 const fetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:pid=>pid===4242,verifyConnection:async(pid,tuple)=>{checked={pid,...tuple};return true;}});
 const response=await fetcher('http://127.0.0.1:'+port+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:'{"prompt":"fixture"}'});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true});
 assert.equal(checked.pid,4242);assert.equal(checked.localPort,port);assert.ok(checked.remotePort>0);
 assert.deepEqual(received,['{"prompt":"fixture"}']);
});

test('verified loopback fetch applies request and response byte limits',async t=>{
 let connections=0;
 const server=http.createServer((req,res)=>{connections++;res.writeHead(200,{'content-type':'application/json','content-length':String(33*1024)});res.flushHeaders();setTimeout(()=>res.destroy(),100);});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const port=server.address().port;
 const fetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:pid=>pid===4242,verifyConnection:async()=>true,maxRequestBytes:4});
 await assert.rejects(fetcher('http://127.0.0.1:'+port+'/api/chat',{method:'POST',body:'too-large'}),/request_too_large/);
 assert.equal(connections,0);
 const responseFetcher=createVerifiedLoopbackFetch({port,platform:'win32',getOwnerPid:()=>4242,isOwnerCurrent:pid=>pid===4242,verifyConnection:async()=>true});
 await assert.rejects(responseFetcher('http://127.0.0.1:'+port+'/api/version'),/response_too_large/);
 assert.equal(connections,1);
});

if(process.platform==='win32')test('Windows resolves the PID on the server side of an established loopback connection',async t=>{
 const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 let accepted;
 const connected=new Promise(resolve=>server.once('connection',socket=>{accepted=socket;resolve(socket);}));
 const port=server.address().port;
 const child=spawn(process.execPath,['-e',"const s=require('node:net').connect("+port+",'127.0.0.1');s.on('error',()=>process.exit(2));s.on('close',()=>process.exit(0));"],{stdio:'ignore',windowsHide:true});
 t.after(()=>{accepted?.destroy();if(child.exitCode===null)child.kill();});
 const socket=await connected;
 const tuple={localAddress:'127.0.0.1',localPort:port,remoteAddress:'127.0.0.1',remotePort:socket.remotePort};
 assert.equal(await tcpConnectionOwnedBy(process.pid,tuple),true);
 assert.equal(await tcpConnectionOwnedBy(child.pid,tuple),false);
 socket.destroy();await new Promise(resolve=>child.once('exit',resolve));
});

test('a verified archive survives extraction failure and is reused without another download',async t=>{
 let extracts=0;const f=fixture(t,{extract:async(archive,folder)=>{
  assert.deepEqual(fs.readFileSync(archive),bytes);if(++extracts===1)throw Error('fixture extraction interrupted');
  fs.writeFileSync(path.join(folder,'ollama.exe'),'fixture executable');
 }});
 assert.equal((await f.runtime.prepare({allowInstall:true})).state,'runtime_install_failed');
 assert.equal(f.downloads(),1);assert.equal(f.spawned(),0);
 assert.equal((await f.runtime.prepare({allowInstall:true})).state,'ready');
 assert.equal(f.downloads(),1);assert.equal(f.spawned(),1);assert.equal(extracts,2);
 assert.equal(f.runtime.status().download,null);
});
test('a tampered complete cached archive cannot be extracted or launch a runtime',async t=>{
 let extracts=0;const f=fixture(t,{extract:async()=>{extracts++;throw Error('fixture extraction interrupted');}});
 assert.equal((await f.runtime.prepare({allowInstall:true})).state,'runtime_install_failed');
 const part=fs.readdirSync(f.runtime.downloadCache).find(n=>n.endsWith('.part'));
 assert.ok(part);fs.writeFileSync(path.join(f.runtime.downloadCache,part),Buffer.alloc(bytes.length,0x61));
 assert.equal((await f.runtime.prepare({allowInstall:true})).state,'runtime_install_failed');
 assert.equal(extracts,1);assert.equal(f.spawned(),0);assert.equal(f.runtime.status().download,null);
});
