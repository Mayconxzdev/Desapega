import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('Groq voice configuration is local-only, authenticated and disabled by default',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-groq-route-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();
  const base='http://127.0.0.1:'+app.server.address().port;
  assert.equal((await fetch(base+'/api/ai/groq-speech/status')).status,401);
  const session=await fetch(base+'/'),cookie=session.headers.get('set-cookie').split(';')[0];
  const authorized=(url,body)=>fetch(base+url,body===undefined?
   {headers:{cookie}}:{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
  let status=await (await authorized('/api/ai/groq-speech/status')).json();
  assert.equal(status.configured,false);assert.equal(status.consent,false);
  assert.equal(status.freePlanVerified,false);
  const refused=await authorized('/api/ai/groq-speech/connect',{apiKey:'gsk_'+'a'.repeat(40),consent:false,freePlanAttested:false});
  assert.equal(refused.status,200);assert.equal((await refused.json()).state,'consent_required');
  assert.equal((await authorized('/api/ai/groq-speech/status').then(r=>r.json())).configured,false);
  assert.equal((await authorized('/api/ai/groq-speech/disconnect',{}).then(r=>r.json())).state,'disconnected');
  status=await (await authorized('/api/ai/groq-speech/status')).json();
  assert.equal(status.configured,false);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});}
});
