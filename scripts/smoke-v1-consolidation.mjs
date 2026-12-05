import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
const sidecar=path.resolve(process.argv[2]||'src-tauri/sidecar');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-v1-package-smoke-'));
const listen=createServer();await new Promise((resolve,reject)=>{listen.once('error',reject);listen.listen(0,'127.0.0.1',resolve)});
const port=listen.address().port;await new Promise(resolve=>listen.close(resolve));
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^DESAPEGA_/i.test(key)));
Object.assign(env,{DESAPEGA_DATA_DIR:temp,DESAPEGA_HOST:'127.0.0.1',DESAPEGA_PORT:String(port),DESAPEGA_LIVE_PUBLISHING:'false',DESAPEGA_PACKAGED:'1'});
const binary=path.join(sidecar,process.platform==='win32'?'node.exe':'node');
const child=spawn(binary,[path.join(sidecar,'server.mjs')],{cwd:sidecar,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
const exited=new Promise(resolve=>child.once('close',resolve));let browser;let diagnostics='';
child.stdout.on('data',x=>diagnostics+=x.toString());child.stderr.on('data',x=>diagnostics+=x.toString());
const base='http://127.0.0.1:'+port;

async function smokePackagedMcp(){
 const home=path.join(temp,'mcp-fixture');fs.mkdirSync(home);
 const db=new DatabaseSync(path.join(home,'desapega.sqlite'));
 db.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,product_id TEXT,platform TEXT,kind TEXT,status TEXT,attempts INTEGER); INSERT INTO jobs VALUES('fixture-job','fixture-product','olx','publish-listing','awaiting_verification',1); CREATE TABLE listings(product_id TEXT,platform TEXT,status TEXT,external_url TEXT); INSERT INTO listings VALUES('fixture-product','olx','prepared',NULL); CREATE TABLE accounts(platform TEXT,status TEXT,last_checked_at TEXT);");
 db.close();
 const proc=spawn(binary,[path.join(sidecar,'mcp-server.mjs')],{cwd:sidecar,env:{...env,DESAPEGA_HOME:home,DESAPEGA_ACTION_ROLE:'supervisor',DESAPEGA_ACTION_JOB_ID:'fixture-job'},stdio:['pipe','pipe','pipe'],windowsHide:true});
 let out='',err='';
 proc.stdout.on('data',d=>out+=String(d));proc.stderr.on('data',d=>err+=String(d));
 const done=new Promise((resolve,reject)=>{proc.once('error',reject);proc.once('close',resolve);});
 const requests=[
 {jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}},
 {jsonrpc:'2.0',method:'notifications/initialized'},
 {jsonrpc:'2.0',id:2,method:'tools/list'},
 {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'task.status',arguments:{}}},
 {jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'listing.status',arguments:{}}},
 {jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'publish',arguments:{}}}
 ];
 proc.stdin.end(requests.map(r=>JSON.stringify(r)).join('\n')+'\n');
 const timeout=setTimeout(()=>proc.kill(),8000);
 try{assert.equal(await done,0,err);}finally{clearTimeout(timeout);}
 const lines=out.trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
 const byId=id=>lines.find(r=>r.id===id);
 assert.equal(byId(1).result.protocolVersion,'2025-11-25');
 assert.deepEqual(byId(2).result.tools.map(t=>t.name),['task.status','listing.status','session.health']);
 assert.equal(JSON.parse(byId(3).result.content[0].text).status,'awaiting_verification');
 assert.equal(JSON.parse(byId(4).result.content[0].text).externalVerification,false);
 assert.equal(byId(5).result.isError,true);
 return true;
}

try{
 let landing;const deadline=Date.now()+30000;
 while(Date.now()<deadline){if(child.exitCode!==null)throw Error('sidecar exited: '+diagnostics);try{landing=await fetch(base);if(landing.ok)break;}catch{}await new Promise(r=>setTimeout(r,250));}
 assert.equal(landing?.status,200);
 assert.match(landing.headers.get('content-type')||'',/text\/html/);
 assert.equal((await fetch(base+'/api/agents/status')).status,401);
 const cookie=landing.headers.get('set-cookie').split(';')[0];
 const api=async p=>{const res=await fetch(base+p,{headers:{cookie}});assert.equal(res.status,200,p);return res.json();};
 const health=await api('/api/health'),team=await api('/api/agents/status'),cooperative=await api('/api/cooperative/status');
 assert.equal(health.mode,'draft-only');assert.equal(team.roles.length,7);
 assert.equal(team.actionHub,'lease-scoped-read-only');
 assert.equal(team.commercialProof,false);assert.equal(cooperative.agentTeam.roles.length,7);
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto(base,{waitUntil:'networkidle'});
 const later=page.getByRole('button',{name:'Concluir depois'});if(await later.isVisible())await later.click();
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await page.getByText('Suporte e manutenção',{exact:true}).click();
 await page.getByText('Diagnóstico e ferramentas avançadas',{exact:true}).click();
 const panel=page.getByRole('region',{name:'Equipe cooperativa'});await panel.waitFor({state:'visible',timeout:15000});
 for(const role of ['vendedor','produtor','publicador','negociador','vigia','supervisor','auditor'])assert.match(await panel.innerText(),new RegExp(role,'i'));
 assert.deepEqual(errors,[]);
 const mcpVerified=await smokePackagedMcp();
 const result={ok:true,mode:health.mode,agents:team.roles.length,authRequired:true,uiVerified:true,mcpVerified,commercialProof:false};
 console.log(JSON.stringify(result));
}finally{
 await browser?.close().catch(()=>{});
 if(child.exitCode===null)child.kill();
 await exited;
 fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
}
