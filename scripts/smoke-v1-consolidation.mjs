import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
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
 assert.equal(team.commercialProof,false);assert.equal(cooperative.agentTeam.roles.length,7);
 browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1366,height:768}});
 const errors=[];page.on('pageerror',err=>errors.push(err.message));
 await page.goto(base,{waitUntil:'networkidle'});
 const later=page.getByRole('button',{name:'Concluir depois'});if(await later.isVisible())await later.click();
 await page.getByRole('button',{name:/Ferramentas avan.adas/i}).click();
 const panel=page.getByRole('region',{name:'Equipe cooperativa'});await panel.waitFor({state:'visible',timeout:15000});
 for(const role of ['vendedor','produtor','publicador','negociador','vigia','supervisor','auditor'])assert.match(await panel.innerText(),new RegExp(role,'i'));
 assert.deepEqual(errors,[]);
 const result={ok:true,mode:health.mode,agents:team.roles.length,authRequired:true,uiVerified:true,commercialProof:false};
 console.log(JSON.stringify(result));
}finally{
 await browser?.close().catch(()=>{});
 if(child.exitCode===null)child.kill();
 await exited;
 fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
}
