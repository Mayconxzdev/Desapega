import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('sonda Companion responde somente estados de leitura e não simula autenticação externa',async t=>{
 const dataDir=mkdtempSync(join(tmpdir(),'desapega-extension-probe-'));
 const app=createApplication(appConfig({dataDir,port:0,host:'127.0.0.1',disableBackgroundWorker:true,disableAutoRestore:true}));
 t.after(async()=>{await app.close();rmSync(dataDir,{recursive:true,force:true,maxRetries:3})});
 await app.listen();
 const base='http://127.0.0.1:'+app.server.address().port;
 const noAuth=await fetch(base+'/api/extension/probe',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.notEqual(noAuth.status,200);
 const home=await fetch(base+'/');
 const cookie=home.headers.get('set-cookie').split(';')[0];
 const headers={cookie,'content-type':'application/json'};
 const bad=await fetch(base+'/api/extension/probe',{method:'POST',headers,body:JSON.stringify({command:'send_message'})});
 assert.equal(bad.status,400);
 const response=await fetch(base+'/api/extension/probe',{method:'POST',headers,body:'{}'});
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.commercialProof,false);
 assert.deepEqual(result.checks,[{platform:'olx',state:'not_reachable',fieldCount:null},{platform:'facebook',state:'not_reachable',fieldCount:null}]);
});
