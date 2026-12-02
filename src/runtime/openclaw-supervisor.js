import path from 'node:path';
import {mkdir,mkdtemp,readFile,writeFile,rm,lstat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {OpenClawBridge,buildOpenClawConfig,OPENCLAW_VERSION} from '../ai/openclaw-bridge.js';
import {buyerClassificationMessages,cloudClassificationRequest,parseBuyerCategory} from '../ai/buyer-agent-contract.js';

const compatibleNode=v=>{const m=/^v(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());return Boolean(m&&((+m[1]===24&&+m[2]>=16)||(+m[1]===26&&+m[2]>=1)));};
const allowedProvider=p=>['free-cloud','free-cloud-cache','lab-fixture'].includes(p);
function isolatedEnv(dir,nodePath){
 const env={};
 for(const k of ['SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','TMPDIR','LANG','LC_ALL'])if(process.env[k])env[k]=process.env[k];
 env.PATH=[path.dirname(nodePath),process.platform==='win32'?path.join(env.SystemRoot||env.SYSTEMROOT||'C:\\Windows','System32'):'/usr/bin','/bin'].join(path.delimiter);
 return {...env,HOME:dir,USERPROFILE:dir,APPDATA:path.join(dir,'appdata'),LOCALAPPDATA:path.join(dir,'localappdata'),OPENCLAW_STATE_DIR:path.join(dir,'state'),OPENCLAW_CONFIG_PATH:path.join(dir,'config.json'),OPENCLAW_SKIP_CRON:'1',CI:'true'};
}
async function freePort(){
 const s=createServer();
 await new Promise((r,j)=>{s.once('error',j);s.listen(0,'127.0.0.1',r);});
 const port=s.address().port;await new Promise(r=>s.close(r));return port;
}
function childExit(child){
 return new Promise(resolve=>{child.once('exit',resolve);child.once('error',resolve);});
}
const isAlive=child=>Boolean(child&&child.pid&&child.exitCode===null&&child.signalCode===null);
async function stopChild(child,exited){
 if(!isAlive(child))return true;
 child.kill();await Promise.race([exited,delay(3000)]);
 return !isAlive(child);
}
async function command(node,args,{cwd,env,signal,timeoutMs=30000,spawnProcess=spawn}){
 if(signal.aborted)throw Error('startup_cancelled');
 const p=spawnProcess(node,args,{cwd,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 const exited=childExit(p);let out='';
 p.stdout?.on('data',b=>{out=(out+b.toString()).slice(-4096);});
 p.stderr?.on('data',()=>{});
 const abort=()=>{if(isAlive(p))p.kill();};
 signal.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,timeoutMs);timer.unref?.();
 try{await exited;if(signal.aborted||p.exitCode!==0)throw Error('runtime_validation_failed');return out.trim();}
 finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}

/** Optional isolated classifier runtime. It owns only its own child, never the sales worker. */
export class OpenClawSupervisor {
 constructor({nodePath,cliPath,dataDir,infer,spawnProcess=spawn,fetcher=fetch,heartbeatMs=5000,backoffMs=[1000,2000,4000,8000,16000],startupTimeoutMs=45000}={}){
  if(!path.isAbsolute(nodePath||'')||!path.isAbsolute(cliPath||'')||!path.isAbsolute(dataDir||'')||typeof infer!=='function')throw TypeError('Invalid OpenClaw runtime configuration');
  this.nodePath=nodePath;this.cliPath=cliPath;this.dataDir=dataDir;this.infer=infer;this.spawnProcess=spawnProcess;this.fetcher=fetcher;
  this.heartbeatMs=Math.max(250,heartbeatMs);this.backoffMs=backoffMs;this.startupTimeoutMs=startupTimeoutMs;
  this.desired=false;this.state='idle';this.failures=0;this.lastError=null;this.slot=null;this.starting=null;this.recovering=null;this.retry=null;this.monitor=null;this.abort=new AbortController();this.current=null;this.misses=0;this.readySince=0;
 }
 status(){return {state:this.state,ready:this.state==='ready'&&isAlive(this.slot?.child),failures:this.failures,lastError:this.lastError,version:OPENCLAW_VERSION};}
 async start(){
  if(this.state==='ready'&&isAlive(this.slot?.child))return true;
  if(this.starting)return this.starting;
  if(this.recovering||this.retry||this.state==='degraded')return false;
  this.desired=true;
  if(this.abort.signal.aborted)this.abort=new AbortController();
  this.starting=this.#launch().finally(()=>{this.starting=null;});
  return this.starting;
 }
 async #launch(){
  this.state='starting';const signal=this.abort.signal;
  let slot=null;
  try{
   if(!(await lstat(this.nodePath)).isFile()||!(await lstat(this.cliPath)).isFile())throw Error('runtime_invalid');
   const pkg=JSON.parse(await readFile(path.join(path.dirname(this.cliPath),'package.json'),'utf8'));
   if(pkg.name!=='openclaw'||pkg.version!==OPENCLAW_VERSION)throw Error('runtime_invalid');
   const root=path.join(this.dataDir,'openclaw-runtime');await mkdir(root,{recursive:true,mode:0o700});
   const dir=await mkdtemp(path.join(root,'instance-'));slot={dir,child:null,exited:null,bridge:null,probe:true};this.slot=slot;
   const env=isolatedEnv(dir,this.nodePath),workspace=path.join(dir,'workspace');await mkdir(workspace);
   const ver=await command(this.nodePath,['--version'],{cwd:dir,env,signal,spawnProcess:this.spawnProcess,timeoutMs:10000});
   if(!compatibleNode(ver))throw Error('runtime_invalid');
   const port=await freePort(),token=randomBytes(32).toString('base64url');slot.port=port;slot.token=token;
   const bridge=new OpenClawBridge({gatewayPort:port,gatewayToken:token,infer:async(messages,options)=>{
    if(slot.probe)return {provider:'lab-fixture',text:'accessories'};
    const job=this.current;
    if(!job||job.attempted||this.slot!==slot||this.state!=='ready')return null;
    job.attempted=true;
    const requestSignal=job.options.signal?AbortSignal.any([options.signal,job.options.signal]):options.signal;
    const result=await this.infer(messages,{...job.options,signal:requestSignal,timeoutMs:Math.min(options.timeoutMs,Number(job.options.timeoutMs)||12000)});
    if(!requestSignal.aborted&&allowedProvider(result?.provider)&&parseBuyerCategory(result?.text))job.result=result;
    return job.result;
   }});slot.bridge=bridge;const relay=await bridge.start();
   await writeFile(env.OPENCLAW_CONFIG_PATH,JSON.stringify(buildOpenClawConfig({gatewayPort:port,gatewayToken:token,relay,workspace})),{mode:0o600});
   await command(this.nodePath,[this.cliPath,'config','validate'],{cwd:dir,env,signal,spawnProcess:this.spawnProcess});
   if(signal.aborted||!this.desired)throw Error('startup_cancelled');
   const child=this.spawnProcess(this.nodePath,[this.cliPath,'gateway','run'],{cwd:dir,env,stdio:['ignore','pipe','pipe'],windowsHide:true});
   slot.child=child;slot.exited=childExit(child);
   // Drain output without persisting gateway secrets, job markers or arbitrary text.
   child.stdout?.on('data',()=>{});child.stderr?.on('data',()=>{});
   const until=Date.now()+this.startupTimeoutMs;
   while(Date.now()<until&&!signal.aborted&&isAlive(child)){
    if(await this.#healthy(slot,signal))break;
    await delay(300,undefined,{signal}).catch(()=>{});
   }
   if(signal.aborted||!isAlive(child)||!await this.#healthy(slot,signal))throw Error('gateway_not_ready');
   const probe=await bridge.classify(buyerClassificationMessages('Tem carregador?'),{signal,timeoutMs:30000});
   if(probe?.text!=='accessories'||signal.aborted||!isAlive(child))throw Error('gateway_contract_failed');
   slot.probe=false;this.state='ready';this.lastError=null;this.misses=0;this.readySince=Date.now();
   slot.exited.then(()=>{if(this.slot===slot&&this.state==='ready')void this.#recover(slot,'runtime_exited');});
   this.#scheduleMonitor();return true;
  }catch(error){
   const code=['runtime_invalid','gateway_not_ready','gateway_contract_failed','startup_cancelled'].includes(error?.message)?error.message:'runtime_start_failed';
   this.lastError=code;
   const stopped=await this.#dispose(slot);
   if(!this.desired||signal.aborted){this.state=stopped?'stopped':'degraded';return false;}
   if(!stopped||code==='runtime_invalid'){this.state='degraded';return false;}
   this.#scheduleRetry();return false;
  }
 }
 async #healthy(slot,signal=this.abort.signal){
  if(!slot||!isAlive(slot.child)||signal.aborted)return false;
  try{const r=await this.fetcher('http://127.0.0.1:'+slot.port+'/readyz',{headers:{Authorization:'Bearer '+slot.token},signal:AbortSignal.any([signal,AbortSignal.timeout(1200)]),redirect:'error'});return r.ok&&isAlive(slot.child);}
  catch{return false;}
 }
 #scheduleMonitor(){
  clearTimeout(this.monitor);
  if(!this.desired||this.state!=='ready')return;
  this.monitor=setTimeout(async()=>{
   const slot=this.slot;if(this.state!=='ready'||!slot)return;
   const healthy=await this.#healthy(slot);
   if(this.slot!==slot||this.state!=='ready')return;
   if(!healthy&&++this.misses>=2){void this.#recover(slot,'health_check_failed');return;}
   if(healthy){this.misses=0;if(Date.now()-this.readySince>=60000)this.failures=0;}
   this.#scheduleMonitor();
  },this.heartbeatMs);this.monitor.unref?.();
 }
 async #recover(slot,reason){
  if(this.recovering||this.slot!==slot||!this.desired)return;
  this.state='recovering';this.lastError=reason;clearTimeout(this.monitor);
  this.recovering=(async()=>{const stopped=await this.#dispose(slot);if(!this.desired){this.state=stopped?'stopped':'degraded';return;}if(!stopped){this.state='degraded';return;}this.#scheduleRetry();})().finally(()=>{this.recovering=null;});
  await this.recovering;
 }
 #scheduleRetry(){
  this.failures++;
  if(!this.desired){this.state='stopped';return;}
  if(this.failures>this.backoffMs.length){this.state='degraded';return;}
  this.state='retry_wait';this.retry=setTimeout(()=>{this.retry=null;void this.start();},this.backoffMs[this.failures-1]);this.retry.unref?.();
 }
 async #dispose(slot){
  if(!slot)return true;
  await slot.bridge?.close().catch(()=>{});
  const stopped=await stopChild(slot.child,slot.exited);
  if(!stopped)return false;
  if(this.slot===slot)this.slot=null;
  await rm(slot.dir,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
  return true;
 }
 async classify(messages,options={}){
  if(this.state!=='ready'||!isAlive(this.slot?.child)||this.current||options.signal?.aborted||!cloudClassificationRequest(messages))return {attempted:false,result:null};
  const slot=this.slot,job={options,attempted:false,result:null};this.current=job;
  try{
   const out=await slot.bridge.classify(messages,{signal:options.signal,timeoutMs:options.timeoutMs});
   if(options.signal?.aborted)return {attempted:job.attempted,result:null};
   // A verified relay result may be reused directly if only the gateway response was lost.
   // Never dispatch a second inference after the first one was attempted.
   const result=job.result&&parseBuyerCategory(job.result.text)?{...job.result,route:out?.text===parseBuyerCategory(job.result.text)?'openclaw':'direct_after_bridge'}:null;
   return {attempted:job.attempted,result};
  }finally{if(this.current===job)this.current=null;}
 }
 async close(){
  this.desired=false;this.abort.abort();clearTimeout(this.monitor);clearTimeout(this.retry);this.retry=null;
  await this.starting?.catch(()=>{});await this.recovering?.catch(()=>{});
  this.state='stopping';const stopped=await this.#dispose(this.slot);this.state=stopped?'stopped':'degraded';
 }
}
