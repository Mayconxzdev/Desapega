import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {downloadVerifiedRelease} from '../src/runtime/ollama-runtime.js';
const bytes=Buffer.alloc(65536,0x5a);
const release={version:'1.2.3',asset:'ollama-windows-amd64.zip',sha256:createHash('sha256').update(bytes).digest('hex'),maxBytes:100000,minDiskBytes:200000};
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-resume-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return {root,cacheDir:path.join(root,'cache'),destination:path.join(root,'stage.zip')};
}

test('real interrupted HTTP transfer resumes from retained bytes and publishes only the pinned SHA-256 archive',async t=>{
 const f=fixture(t);let calls=0,receivedRange=null;
 const server=http.createServer((req,res)=>{
  calls++;
  if(calls===1){
   res.writeHead(200,{'content-length':bytes.length,etag:'"fixture-v1"'});res.flushHeaders();res.write(bytes.subarray(0,16384));setTimeout(()=>res.destroy(),100);return;
  }
  receivedRange=req.headers.range;
  const match=/^bytes=(\d+)-$/.exec(receivedRange||'');if(!match||req.headers['if-range']!=='"fixture-v1"'){res.writeHead(400);res.end();return;}
  const start=Number(match[1]);res.writeHead(206,{'content-range':`bytes ${start}-${bytes.length-1}/${bytes.length}`,'content-length':bytes.length-start,etag:'"fixture-v1"'});res.end(bytes.subarray(start));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const fetcher=(_url,init)=>fetch('http://127.0.0.1:'+server.address().port+'/',init);
 await assert.rejects(downloadVerifiedRelease(f.destination,{release,fetcher,cacheDir:f.cacheDir}));
 assert.equal(fs.existsSync(f.destination),false);
 const result=await downloadVerifiedRelease(f.destination,{release,fetcher,cacheDir:f.cacheDir});
 assert.equal(result.digest,release.sha256);assert.deepEqual(fs.readFileSync(f.destination),bytes);assert.equal(calls,2);assert.equal(receivedRange,'bytes=16384-');
});

test('changed validator and complete 200 response replace, never append to, the old partial file',async t=>{
 const f=fixture(t);let calls=0;
 const fetcher=async(_url,init)=>{
  calls++;
  if(calls===1)return new Response(bytes.subarray(0,1000),{headers:{'content-length':String(bytes.length),etag:'"old"'}});
  assert.equal(init.headers.get('range'),'bytes=1000-');assert.equal(init.headers.get('if-range'),'"old"');
  return new Response(bytes,{headers:{'content-length':String(bytes.length),etag:'"new"'}});
 };
 await assert.rejects(downloadVerifiedRelease(f.destination,{release,fetcher,cacheDir:f.cacheDir}));
 assert.equal(fs.existsSync(f.destination),false);
 await downloadVerifiedRelease(f.destination,{release,fetcher,cacheDir:f.cacheDir});
 assert.deepEqual(fs.readFileSync(f.destination),bytes);
});

test('wrong range, untrusted redirect and incorrect full hash never expose an archive for extraction',async t=>{
 const f=fixture(t);let calls=0;
 const fetcher=async(_url,init)=>{
  calls++;
  if(calls===1)return new Response(bytes.subarray(0,1000),{headers:{'content-length':String(bytes.length),etag:'"v1"'}});
  if(calls===2)return new Response(bytes.subarray(1001),{status:206,headers:{'content-range':`bytes 1001-${bytes.length-1}/${bytes.length}`,'content-length':String(bytes.length-1001),etag:'"v1"'}});
  if(calls===3)return new Response(null,{status:302,headers:{location:'https://example.org/not-authorised'}});
  return new Response(Buffer.alloc(bytes.length,1),{headers:{'content-length':String(bytes.length),etag:'"v1"'}});
 };
 for(let i=0;i<4;i++){await assert.rejects(downloadVerifiedRelease(f.destination,{release,fetcher,cacheDir:f.cacheDir}));assert.equal(fs.existsSync(f.destination),false);}
 assert.equal(calls,4);
});
