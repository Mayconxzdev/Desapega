import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('busca de anúncios manuais: autenticada, sem efeitos externos arbitrários e resposta por plataforma', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-own-listings-http-'));
  const expected={platforms:[{platform:'olx',status:'login_required',imported:0},
    {platform:'facebook',status:'login_required',imported:0}],suggested:0};
  let calls=0;
  const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}),
    {ownListings:{sync:async()=>{calls++;return expected;}}});
  try {
    await app.listen();
    const base='http://127.0.0.1:'+app.server.address().port;
    const post=(cookie,body)=>fetch(base+'/api/listings/discover',{method:'POST',
      headers:{...(cookie?{cookie}:{}),'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal((await post(null,{})).status,401);
    assert.equal(calls,0);
    const cookie=(await fetch(base+'/')).headers.get('set-cookie').split(';')[0];
    assert.equal((await post(cookie,{platform:'olx',sendMessage:true})).status,400);
    assert.equal(calls,0);
    const result=await post(cookie,{});
    assert.equal(result.status,200);
    assert.deepEqual(await result.json(),expected);
    assert.equal(calls,1);
  } finally {await app.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});}
});
