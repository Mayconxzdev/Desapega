// Compatibility lab only. Never uses accounts, credentials, commercial data or real inference.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {OpenClawSupervisor} from '../src/runtime/openclaw-supervisor.js';
import {buyerClassificationMessages} from '../src/ai/buyer-agent-contract.js';
const [nodePath,cliPath]=process.argv.slice(2);
if(!path.isAbsolute(nodePath||'')||!path.isAbsolute(cliPath||''))throw Error('Usage: node scripts/smoke-managed-openclaw.mjs <node> <openclaw.mjs>');
const root=await mkdtemp(path.join(tmpdir(),'desapega-managed-claw-lab-'));
let calls=0;
const runtime=new OpenClawSupervisor({nodePath,cliPath,dataDir:root,heartbeatMs:500,backoffMs:[250,500,1000],infer:async()=>{calls++;return {provider:'lab-fixture',text:'condition'};}});
try{
 assert.equal(await runtime.start(),true,JSON.stringify(runtime.status()));
 assert.equal(calls,0);
 const oldPid=runtime.slot.child.pid;
 const msg=buyerClassificationMessages('Qual a condição?');
 const first=await runtime.classify(msg,{timeoutMs:30000});
 assert.equal(first.result?.text,'condition');assert.equal(first.result.route,'openclaw');assert.equal(calls,1);
 // Inject failure only into the child started by this lab.
 runtime.slot.child.kill();
 const deadline=Date.now()+90000;
 while(Date.now()<deadline&&(!runtime.status().ready||runtime.slot.child.pid===oldPid))await delay(300);
 assert.equal(runtime.status().ready,true,JSON.stringify(runtime.status()));
 assert.notEqual(runtime.slot.child.pid,oldPid);
 const second=await runtime.classify(msg,{timeoutMs:30000});
 assert.equal(second.result?.text,'condition');assert.equal(second.result.route,'openclaw');assert.equal(calls,2);
 await runtime.close();assert.equal(runtime.status().state,'stopped');
 console.log(JSON.stringify({status:'passed',fixture:true,commercialReady:false,restarted:true,calls,cleanShutdown:true}));
}finally{await runtime.close();await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
