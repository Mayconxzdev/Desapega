import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createScopedActionHub, createMcpHandler } from '../src/runtime/mcp-server.mjs';

function fixture(db){
 db.exec(`CREATE TABLE jobs(id TEXT,product_id TEXT,platform TEXT,kind TEXT,status TEXT,attempts INTEGER,payload TEXT);
 CREATE TABLE listings(product_id TEXT,platform TEXT,status TEXT,external_url TEXT);
 CREATE TABLE accounts(platform TEXT,status TEXT,last_checked_at TEXT,encrypted_session TEXT);
 INSERT INTO jobs VALUES('job-a','p-a','olx','publish-listing','queued',0,'private-floor'),('job-b','p-b','facebook','publish-listing','completed',1,'private-b');
 INSERT INTO listings VALUES('p-a','olx','draft',NULL),('p-b','facebook','published','https://example.invalid');
 INSERT INTO accounts VALUES('olx','connected','2026-12-02T00:00:00Z','secret-cookie');`);
}
test('Action Hub tools are role and job scoped, with no arbitrary queries or secrets',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  fixture(db);
  const hub=createScopedActionHub({db,role:'publicador',jobId:'job-a'});
  assert.deepEqual(hub.list().map(t=>t.name),['task.status','listing.status','session.health']);
  const result=JSON.parse(hub.call('listing.status').content[0].text);
  assert.equal(result.status,'draft');assert.equal(result.externalVerification,false);
  assert.doesNotMatch(JSON.stringify(hub.call('session.health')),/secret-cookie/);
  assert.doesNotMatch(JSON.stringify(hub.call('task.status')),/private-floor/);
  assert.throws(()=>hub.call('listing.status',{jobId:'job-b'}),/scope_denied/);
  assert.throws(()=>hub.call('olx.publish'),/scope_denied/);
  assert.throws(()=>createScopedActionHub({db,role:'admin',jobId:'job-a'}),/invalid_scope/);
  const auditor=createScopedActionHub({db,role:'auditor',jobId:'job-a'});
  assert.throws(()=>auditor.call('session.health'),/scope_denied/);
 }finally{db.close();}
});

test('MCP protocol enforces initialization and handles restricted tools',()=>{
 const db=new DatabaseSync(':memory:');try{
  fixture(db);
  const handler=createMcpHandler(createScopedActionHub({db,role:'vendedor',jobId:'job-a'}));
  const send=(method,params={},id=1)=>handler({jsonrpc:'2.0',id,method,params});
  assert.equal(send('tools/list').error.code,-32000);
  assert.equal(send('initialize',{protocolVersion:'2024-11-05'}).result.protocolVersion,'2024-11-05');
  handler({jsonrpc:'2.0',method:'notifications/initialized'});
  assert.equal(send('tools/list').result.tools.length,2);
  assert.equal(send('tools/call',{name:'exec',arguments:{}}).result.isError,true);
  assert.equal(send('tools/call',{name:'task.status'}).result.content[0].type,'text');
 }finally{db.close();}
});

test('packaged-style stdio MCP child reads a real SQLite database with scoped results',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-action-hub-'));
 try{
  const db=new DatabaseSync(path.join(dir,'desapega.sqlite'));fixture(db);db.close();
  const script=fileURLToPath(new URL('../src/runtime/mcp-server.mjs',import.meta.url));
  const child=spawn(process.execPath,[script],{env:{...process.env,DESAPEGA_HOME:dir,DESAPEGA_ACTION_ROLE:'publicador',DESAPEGA_ACTION_JOB_ID:'job-a'},stdio:['pipe','pipe','pipe']});
  const requests=[
   {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05'}},
   {jsonrpc:'2.0',method:'notifications/initialized'},
   {jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'listing.status',arguments:{}}},
  ];
  let stdout='',stderr='';
  child.stdout.on('data',c=>stdout+=c);child.stderr.on('data',c=>stderr+=c);
  const result=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code));});
  child.stdin.end(requests.map(r=>JSON.stringify(r)).join('\n')+'\n');
  assert.equal(await result,0,stderr);
  const responses=stdout.trim().split('\n').map(JSON.parse);
  assert.equal(responses.length,2);
  assert.equal(JSON.parse(responses[1].result.content[0].text).status,'draft');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
