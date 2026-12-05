import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('Companion setup API is authenticated, read-only until consent, returns fixed ID and rejects unsafe browsers',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-companion-http-'));
 const app=createApplication(appConfig({dataDir:dir,port:0,host:'127.0.0.1',disableBackgroundWorker:true,disableAutoRestore:true}));
 t.after(async()=>{await app.close();fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})});
 await app.listen();
 const base='http://127.0.0.1:'+app.server.address().port;
 const denied=await fetch(base+'/api/extension/setup');
 assert.notEqual(denied.status,200);
 const home=await fetch(base+'/');
 const cookie=home.headers.get('set-cookie')?.split(';')[0];
 assert.ok(cookie);
 const headers={cookie,'content-type':'application/json'};
 const status=await fetch(base+'/api/extension/setup',{headers});
 assert.equal(status.status,200);
 const data=await status.json();
 assert.equal(data.expectedExtensionId,'mmgfcmjffmmedlccbcbjgakpmlgljdmh');
 assert.equal(data.installationRequiresApproval,true);
 assert.equal(data.choices.olx,null);
 assert.equal(data.choices.facebook,null);
 assert.ok(Array.isArray(data.detectedBrowsers));
 assert.ok(data.detectedBrowsers.every(x=>['brave','chrome','msedge'].includes(x.id)));
 const invalid=await fetch(base+'/api/extension/setup',{method:'POST',headers,
   body:JSON.stringify({olx:'opera',facebook:'brave',autoOpen:true,confirm:true})});
 assert.equal(invalid.status,400);
 assert.equal(app.store.getSetting('extension.browserAssignments',null),null);
 const unauthorized=await fetch(base+'/api/extension/open-browser',{method:'POST',headers,
   body:JSON.stringify({browser:'brave',kind:'https://evil.example',confirm:true})});
 assert.equal(unauthorized.status,400);
 const noChoice=await fetch(base+'/api/extension/open-browser',{method:'POST',headers,
   body:JSON.stringify({browser:'brave',kind:'olx',confirm:true})});
 assert.equal(noChoice.status,409);
});
