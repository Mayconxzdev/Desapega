import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('text-only app has no voice transcription connection endpoints',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-groq-route-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();
  const base='http://127.0.0.1:'+app.server.address().port;
  const session=await fetch(base+'/'),cookie=session.headers.get('set-cookie').split(';')[0];
  const headers={cookie};
  assert.equal((await fetch(base+'/api/ai/groq-speech/status',{headers})).status,404);
  assert.equal((await fetch(base+'/api/ai/groq-speech/connect',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({apiKey:'gsk_'+'a'.repeat(40),consent:true})})).status,404);
  assert.equal((await fetch(base+'/api/ai/groq-speech/disconnect',{method:'POST',headers:{...headers,'content-type':'application/json'},body:'{}'})).status,404);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});}
});
