import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { locateWithCdp } from '../src/automation/cdp-recovery.js';

// Uses a real Chromium instance on a throwaway profile and local fixture only.
const executable=process.env.DESAPEGA_CHROMIUM_PATH;
test('live Chromium CDP recovers changed form and refuses ambiguous or sensitive fields',{skip:!executable,timeout:30000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-cdp-live-'));
 const args=['--headless','--disable-background-networking','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'];
 if(process.platform==='linux'&&process.getuid?.()===0)args.unshift('--no-sandbox'); // isolated CI fixture only
 const browser=spawn(executable,args,{stdio:'ignore',windowsHide:true});
 const exited=new Promise(resolve=>{browser.once('exit',resolve);browser.once('error',resolve);});
 let browserSocket;
 t.after(async()=>{
   try{if(browserSocket?.readyState===WebSocket.OPEN){browserSocket.send(JSON.stringify({id:1,method:'Browser.close'}));await Promise.race([exited,delay(3000)]);}}catch{}
   finally{browserSocket?.close();}
   if(browser.exitCode===null&&browser.signalCode===null){browser.kill();await Promise.race([exited,delay(3000)]);}
   if(browser.exitCode===null&&browser.signalCode===null){browser.kill('SIGKILL');await Promise.race([exited,delay(3000)]);}
   await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:15,retryDelay:200});
 });
 let port;
 for(let i=0;i<80;i++){
   try{port=Number(fs.readFileSync(path.join(dir,'DevToolsActivePort'),'utf8').split('\n')[0]);if(port)break;}catch{}
   await delay(100);
 }
 assert.ok(port,'Chromium did not start');
 const version=await fetch('http://127.0.0.1:'+port+'/json/version').then(r=>r.json());
 browserSocket=new WebSocket(version.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{browserSocket.addEventListener('open',resolve,{once:true});browserSocket.addEventListener('error',reject,{once:true});});
 const tabs=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
 const ws=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl);
 t.after(()=>ws.close());
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 let id=0;const pending=new Map();
 ws.addEventListener('message',ev=>{const msg=JSON.parse(ev.data),p=pending.get(msg.id);if(!p)return;pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result);});
 const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout '+method));},5000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
 const evaluate=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true})).result.value;
 const page={context:()=>({newCDPSession:async()=>({send,detach:async()=>{}})}),locator:css=>({count:()=>evaluate('document.querySelectorAll('+JSON.stringify(css)+').length')})};
 const html='<label for="new-title">Nome do produto</label><input id="new-title"><label for="pwd">Senha</label><input type="password" id="pwd"><label for="price">Preço</label><input id="price" type="number">';
 const frame=await send('Page.getFrameTree');
 assert.equal(frame.frameTree.frame.url,'about:blank','test must use an empty local document');
 await send('Page.setDocumentContent',{frameId:frame.frameTree.frame.id,html});
 for(let i=0;i<40&&!await evaluate('!!document.getElementById("new-title")');i++)await delay(50);
 const step={kind:'fill',input:'title',selector:{css:'#old-title',label:'Título'}};
 const result=await locateWithCdp(page,step);
 assert.equal(result?.descriptor.css,'#new-title');
 assert.equal((await locateWithCdp(page,{kind:'fill',input:'price'}))?.descriptor.css,'#price');
 assert.equal(await locateWithCdp(page,{kind:'fill',selector:{label:'Senha'}}),null);
 await evaluate('document.body.insertAdjacentHTML("beforeend", '+JSON.stringify('<label for="other">Título</label><input id="other">')+')');
 assert.equal(await locateWithCdp(page,step),null);
 assert.equal(await locateWithCdp(page,{...step,critical:true}),null);
});
