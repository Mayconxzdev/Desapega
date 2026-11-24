import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApplication} from '../src/server.js';
import {appConfig} from '../src/config.js';

test('API local: produto, fila, rascunhos e bloqueio de origem externa',async()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-http-'));
  const app=createApplication(appConfig({port:0,dataDir:dir}));
  try{
    await app.listen();
    const port=app.server.address().port;
    const base=`http://127.0.0.1:${port}`;
    const unauth=await fetch(base+'/api/health');
    assert.equal(unauth.status,401);
    const init=await fetch(base+'/');
    const cookie=init.headers.get('set-cookie').split(';')[0];
    const fetchAuth=(route,opts={})=>fetch(base+route,{...opts,headers:{...opts.headers,cookie}});
    const health=await(await fetchAuth('/api/health')).json();
    assert.equal(health.ok,true);
    assert.equal(health.version,'0.2.1');
    assert.equal(health.mode,'draft-only');
    const create=await fetchAuth('/api/products',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'Moto G84 256GB',price:1250})});
    assert.equal(create.status,201);
    const product=await create.json();
    const prep=await fetchAuth('/api/jobs/prepare',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({productId:product.id})});
    assert.equal(prep.status,201);
    const done=await fetchAuth('/api/jobs/run',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    assert.equal(done.status,200);
    assert.equal((await done.json()).length,2);
    const overview=await (await fetchAuth('/api/overview')).json();
    assert.equal(overview.listings.length,2);
    assert.equal(overview.livePublishingEnabled,false);
    const csrf=await fetchAuth('/api/products',{method:'POST',headers:{'origin':'https://malicious.example','content-type':'application/json'},body:'{}'});
    assert.equal(csrf.status,403);
  }finally {await app.close();rmSync(dir,{recursive:true,force:true});}
});
