import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';

const sidecar=path.resolve(process.argv[2]||'src-tauri/sidecar');
const directory=path.join(sidecar,'omniroute');
const proof=JSON.parse(fs.readFileSync(path.join(directory,'desapega-omniroute.json'),'utf8'));
assert.match(proof.revision,/^[a-f0-9]{40}$/);
assert.equal(proof.launcher,'server.js');
const socket=createServer();
await new Promise((resolve,reject)=>{socket.once('error',reject);socket.listen(0,'127.0.0.1',resolve);});
const port=socket.address().port;
await new Promise(resolve=>socket.close(resolve));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-omniroute-smoke-'));
const permittedEnvironment=/^(?:path|systemroot|windir|comspec|pathext|temp|tmp)$/i;
const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>permittedEnvironment.test(name)));
Object.assign(env,{
  HOSTNAME:'127.0.0.1',PORT:String(port),DATA_DIR:temp,REQUIRE_API_KEY:'true',
  NEXT_TELEMETRY_DISABLED:'1',INITIAL_PASSWORD:randomBytes(24).toString('hex'),
  JWT_SECRET:randomBytes(32).toString('hex'),API_KEY_SECRET:randomBytes(32).toString('hex'),
});
const binary=path.join(sidecar,process.platform==='win32'?'node.exe':'node');
const child=spawn(binary,[path.join(directory,proof.launcher)],{cwd:directory,env,stdio:'ignore',windowsHide:true});
let startError;
child.once('error',error=>{startError=error.code??'spawn_failed';});
const exited=new Promise(resolve=>child.once('close',resolve));
try{
  const base='http://127.0.0.1:'+port;
  const deadline=performance.now()+30000;
  let ready=false;
  while(performance.now()<deadline){
    if(startError||child.exitCode!==null||child.signalCode!==null)throw Error('OmniRoute encerrou durante o smoke.');
    try{
      const response=await fetch(base+'/healthz',{redirect:'error',signal:AbortSignal.timeout(1000)});
      if(response.ok){ready=true;break;}
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  assert.equal(ready,true,'O healthz do OmniRoute não confirmou o boot local.');
  const models=await fetch(base+'/v1/models',{redirect:'error',signal:AbortSignal.timeout(5000)});
  assert.ok([401,403].includes(models.status),'O catálogo privado precisa exigir autenticação.');
  const inference=await fetch(base+'/v1/chat/completions',{
    method:'POST',headers:{'content-type':'application/json'},body:'{}',
    redirect:'error',signal:AbortSignal.timeout(5000),
  });
  assert.ok([401,403].includes(inference.status),'A inferência precisa exigir autenticação.');
  console.log(JSON.stringify({ok:true,version:proof.version,revision:proof.revision,loopback:true,authenticationRequired:true}));
}finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
  await exited;
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
}
