import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,dirname,join,isAbsolute} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {OpenClawBridge,buildOpenClawConfig,OPENCLAW_VERSION} from '../src/ai/openclaw-bridge.js';
import {buyerClassificationMessages} from '../src/ai/buyer-agent-contract.js';

// Developer-only compatibility probe, deliberately synthetic; never starts production sales.
const [nodePath,cliPath]=process.argv.slice(2);
if(!isAbsolute(nodePath||'')||!isAbsolute(cliPath||''))throw Error('Usage: node scripts/smoke-openclaw.mjs <absolute compatible node executable> <absolute installed openclaw.mjs>');
const pkg=JSON.parse(await readFile(join(dirname(cliPath),'package.json'),'utf8'));
if(pkg.name!=='openclaw'||pkg.version!==OPENCLAW_VERSION)throw Error('Unexpected OpenClaw version; expected '+OPENCLAW_VERSION);
const dir=await mkdtemp(join(tmpdir(),'desapega-openclaw-lab-'));
let child,bridge;
let token='',relaySecret='';
let gatewayOutput='';
const scrub=value=>[token,relaySecret].filter(Boolean).reduce((v,secret)=>v.split(secret).join('[redacted]'),String(value)).replace(/Bearer [A-Za-z0-9_-]+/g,'Bearer [redacted]');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const env={};
for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','COMSPEC','PATHEXT','LANG','LC_ALL'])if(process.env[key])env[key]=process.env[key];
Object.assign(env,{HOME:dir,USERPROFILE:dir,APPDATA:join(dir,'appdata'),LOCALAPPDATA:join(dir,'localappdata'),OPENCLAW_STATE_DIR:join(dir,'state'),OPENCLAW_CONFIG_PATH:join(dir,'config.json'),OPENCLAW_SKIP_CRON:'1',CI:'true'});
function run(args,timeoutMs=20000){
 return new Promise((resolve,reject)=>{
  const p=spawn(nodePath,args,{cwd:dir,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
  let out='';const append=b=>{if(out.length<8000)out+=b.toString().slice(0,8000-out.length);};p.stdout.on('data',append);p.stderr.on('data',append);
  const timer=setTimeout(()=>{p.kill();reject(Error('Command timeout'));},timeoutMs);p.once('error',e=>{clearTimeout(timer);reject(e)});p.once('exit',code=>{clearTimeout(timer);if(code===0)resolve(out.trim());else reject(Error('OpenClaw command '+args.slice(1).join(' ')+' failed, exit '+code+': '+scrub(out).slice(-6000)));});
 });
}
try{
 const ver=await run(['--version']);const m=/^v(\d+)\.(\d+)\.(\d+)$/.exec(ver);if(!m||!((+m[1]===24&&+m[2]>=16)||(+m[1]===26&&+m[2]>=1)))throw Error('Incompatible Node version: '+ver);
 const server=createServer();await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)});const port=server.address().port;await new Promise(ok=>server.close(ok));
 token=randomBytes(32).toString('base64url');const workspace=join(dir,'workspace');await mkdir(workspace);
 let calls=0;
 bridge=new OpenClawBridge({gatewayPort:port,gatewayToken:token,infer:async()=>{calls++;return {provider:'lab-fixture',text:'accessories'}}});
 const relay=await bridge.start();relaySecret=relay.apiKey;
 await writeFile(env.OPENCLAW_CONFIG_PATH,JSON.stringify(buildOpenClawConfig({gatewayPort:port,gatewayToken:token,relay,workspace}),null,2),{mode:0o600});
 await run([cliPath,'config','validate'],30000);
 child=spawn(nodePath,[cliPath,'gateway','run'],{cwd:dir,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 const append=b=>{gatewayOutput=(gatewayOutput+b.toString()).slice(-12000);};child.stdout.on('data',append);child.stderr.on('data',append);
 let error=null;child.once('error',e=>{error=e;});
 let ready=false;
 for(let i=0;i<80;i++){
   if(error||child.exitCode!==null)throw Error('Gateway failed to start: '+scrub(gatewayOutput));
   try{const r=await fetch('http://127.0.0.1:'+port+'/readyz',{signal:AbortSignal.timeout(750),redirect:'error'});if(r.ok){ready=true;break;}}catch{}
   await pause(500);
 }
 if(!ready)throw Error('Gateway readiness timeout: '+scrub(gatewayOutput));
 const result=await bridge.classify(buyerClassificationMessages('Tem carregador?'),{timeoutMs:30000});
 if(result?.text!=='accessories'||calls!==1)throw Error('End-to-end gateway contract not verified; relay calls='+calls+'; '+scrub(gatewayOutput));
 console.log(JSON.stringify({status:'passed',version:OPENCLAW_VERSION,node:ver,providerCalls:calls,fixture:true,commercialReady:false}));
}finally{
 if(child&&child.exitCode===null){child.kill();await Promise.race([new Promise(ok=>child.once('exit',ok)),pause(3000)]);}
 await bridge?.close();await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200});
}
