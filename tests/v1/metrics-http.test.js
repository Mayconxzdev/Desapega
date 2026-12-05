import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createApplication} from '../../src/server.js';
import {appConfig} from '../../src/config.js';

test('cooperative status exposes seven local metrics only behind authenticated same-origin session',async()=>{
 const dir=mkdtempSync(path.join(tmpdir(),'desapega-metrics-http-'));
 const app=createApplication(appConfig({port:0,dataDir:dir,disableBackgroundWorker:true,disableAutoRestore:true}));
 try{
  await app.listen();const base='http://127.0.0.1:'+app.server.address().port;
  assert.equal((await fetch(base+'/api/cooperative/status')).status,401);
  const cookie=(await fetch(base+'/')).headers.get('set-cookie').split(';')[0];
  const response=await fetch(base+'/api/cooperative/status',{headers:{cookie}});
  assert.equal(response.status,200);
  const data=await response.json(),metrics=data.commercialMetrics;
  assert.ok(metrics);
  assert.deepEqual(['publish_success_rate','reply_p95','guard_reject_rate','quota_burn_pct','draft_leak','false_sale_rate','autonomy_level'].filter(x=>Object.hasOwn(metrics,x)).length,7);
  assert.equal(metrics.publish_success_rate.value,null);
  assert.equal(metrics.draft_leak.value,null);
  assert.doesNotMatch(JSON.stringify(metrics),/secret|cookie|private.?key|buyer|minimum.?price/i);
 }finally{await app.close();rmSync(dir,{recursive:true,force:true,maxRetries:3});}
});
