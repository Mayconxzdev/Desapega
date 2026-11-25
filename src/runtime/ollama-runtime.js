import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createVerifiedLoopbackFetch, VERIFIED_MANAGED_FETCH } from './managed-http.js';
import { tcpConnectionOwnedBy, tcpListenerOwnedBy } from './windows-tcp-owner.js';
import { downloadResumableRelease,releaseDownloadProgress,discardCompletedRelease } from './resumable-release.js';

export { tcpConnectionOwnedBy, tcpListenerOwnedBy };

// Pinned upstream release: https://github.com/ollama/ollama/releases/expanded_assets/v0.40.8
export const RELEASE = Object.freeze({version:'0.40.8',asset:'ollama-windows-amd64.zip',sha256:'04d1d43ac62c2deb0393307bb49fed7caf6b192de41bdd497aaa9488089d5552',maxBytes:2*1024**3,minDiskBytes:8*1024**3});
const URL_ROOT='https://github.com/ollama/ollama/releases/download/v';
const DEFAULT_PORT=11434, ALTERNATE_PORT=11435;
const execute=promisify(execFile);
const fileHash=async file=>{const h=createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');};
// Record the entire extracted runtime, not only the primary executable.
async function runtimeManifest(folder){
 if(!(await fs.promises.lstat(folder)).isDirectory())throw Error('Diretório de runtime inválido.');
 const pending=[''],files=[];let bytes=0,entries=0;
 while(pending.length){
  const relative=pending.pop();
  const directory=path.join(folder,relative);
  for(const item of await fs.promises.readdir(directory,{withFileTypes:true})){
   if(++entries>8192)throw Error('Pacote contém entradas demais.');
   const name=path.join(relative,item.name),full=path.join(folder,name);
   if(name==='verified.json')continue;
   const stat=await fs.promises.lstat(full);
   if(stat.isDirectory()){pending.push(name);continue;}
   if(!stat.isFile()||stat.isSymbolicLink())throw Error('Entrada de runtime insegura.');
   bytes+=stat.size;if(bytes>8*1024**3)throw Error('Runtime extraído excede limite.');
   files.push({path:name.split(path.sep).join('/'),size:stat.size,sha256:await fileHash(full)});
  }
 }
 files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(!files.some(f=>f.path==='ollama.exe'))throw Error('Executável ausente.');
 return files;
}
function runtimeEnvironment(models,port){
 const env={};
 for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','LOCALAPPDATA','USERPROFILE','HOME','ProgramFiles','ProgramFiles(x86)','ProgramData','SYSTEMDRIVE','CUDA_PATH'])if(process.env[key])env[key]=process.env[key];
 return {...env,OLLAMA_HOST:'127.0.0.1:'+port,OLLAMA_MODELS:models,OLLAMA_NO_CLOUD:'1',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',OLLAMA_KEEP_ALIVE:'2m'};
}
const releaseHost=url=>url.protocol==='https:' && ['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(url.hostname) && !url.username && !url.password && !url.port;

export async function downloadVerifiedRelease(destination,{release=RELEASE,fetcher=fetch,signal,cacheDir=null,retainComplete=false}={}) {
  if(!/^[0-9]+\.[0-9]+\.[0-9]+$/.test(release.version)||!/^ollama-windows-amd64\.zip$/.test(release.asset)||!/^[a-f0-9]{64}$/.test(release.sha256))throw Error('Release inválida');
  let url=new URL(URL_ROOT+release.version+'/'+release.asset),res;
  const abort=signal?AbortSignal.any([signal,AbortSignal.timeout(900000)]):AbortSignal.timeout(900000);
  if(cacheDir)return downloadResumableRelease(destination,{cacheDir,release,url,allowHost:releaseHost,fetcher,signal:abort,retainComplete});
  for(let i=0;i<5;i++){
    if(!releaseHost(url))throw Error('Origem de download não autorizada');
    res=await fetcher(url,{signal:abort,redirect:'manual'});
    if([301,302,303,307,308].includes(res.status)){const next=res.headers.get('location');await res.body?.cancel();if(!next)throw Error('Redirecionamento inválido');url=new URL(next,url);continue;}
    break;
  }
  if(!res?.ok||!res.body)throw Error('Download indisponível');
  const length=Number(res.headers.get('content-length')||0);
  if(length>release.maxBytes){await res.body.cancel();throw Error('Arquivo excede limite');}
  let bytes=0;const hash=createHash('sha256');
  const meter=new Transform({transform(chunk,enc,cb){bytes+=chunk.length;if(bytes>release.maxBytes)return cb(Error('Arquivo excede limite'));hash.update(chunk);cb(null,chunk);}});
  const handle=await fs.promises.open(destination,'wx',0o600);
  try{
    await pipeline(Readable.fromWeb(res.body),meter,handle.createWriteStream(),{signal:abort});
    if(!bytes||(length&&length!==bytes)||hash.digest('hex')!==release.sha256)throw Error('SHA-256 da release não confere');
    return {bytes,digest:release.sha256};
  }catch(error){await handle.close().catch(()=>{});await fs.promises.rm(destination,{force:true});throw error;}
}

async function extractWindows(archive,folder){
  const tar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
  const {stdout}=await execute(tar,['-tf',archive],{windowsHide:true,timeout:120000,maxBuffer:16*1024*1024});
  const entries=stdout.split(/\r?\n/).filter(Boolean);
  if(!entries.length||entries.some(e=>/^[\\/]|:|(^|[\\/])\.\.([\\/]|$)/.test(e)))throw Error('Caminho inseguro no pacote');
  await execute(tar,['-xf',archive,'-C',folder],{windowsHide:true,timeout:300000,maxBuffer:1024*1024});
}
async function portBusy(port=DEFAULT_PORT){return new Promise(resolve=>{const socket=net.connect(port,'127.0.0.1');const done=value=>{socket.destroy();resolve(value);};socket.setTimeout(500);socket.once('connect',()=>done(true));socket.once('error',e=>done(e.code!=='ECONNREFUSED'));socket.once('timeout',()=>done(true));});}
async function probe(port=DEFAULT_PORT){try{const r=await fetch('http://127.0.0.1:'+port+'/api/version',{redirect:'error',signal:AbortSignal.timeout(1200)});const v=await r.json();return r.ok&&typeof v.version==='string'?v.version:null;}catch{return null;}}

export class ManagedOllama {
  constructor({dataDir,release=RELEASE,platform=process.platform,arch=process.arch,alternatePort=null,fetcher=fetch,extract=extractWindows,spawnProcess=spawn,probeRuntime=probe,isPortBusy=portBusy,isListenerOwnedBy=tcpListenerOwnedBy,isConnectionOwnedBy=tcpConnectionOwnedBy,freeDisk=dir=>{const s=fs.statfsSync(dir);return s.bavail*s.bsize;},clock=Date.now,sleep=delay}={}){
    this.root=path.join(dataDir,'runtimes','ollama');this.folder=path.join(this.root,release.version);this.downloadCache=path.join(this.root,'downloads');this.release=release;this.platform=platform;this.arch=arch;this.fetcher=fetcher;this.extract=extract;this.spawnProcess=spawnProcess;this.probeRuntime=probeRuntime;this.isPortBusy=isPortBusy;this.isListenerOwnedBy=isListenerOwnedBy;this.isConnectionOwnedBy=isConnectionOwnedBy;this.freeDisk=freeDisk;this.clock=clock;this.sleep=sleep;
    this.child=null;this.listenerPid=null;this.installing=null;this.starting=null;this.stopping=false;this.timer=null;this.attempts=[];this.misses=0;this.state='idle';this.abort=new AbortController();
    if(alternatePort!==null&&alternatePort!==ALTERNATE_PORT)throw Error('Invalid alternate Ollama port');
    this.port=DEFAULT_PORT;this.alternatePort=alternatePort;
    const transports=new Map([DEFAULT_PORT,...(alternatePort?[alternatePort]:[])].map(port=>[port,createVerifiedLoopbackFetch({port,platform,getOwnerPid:()=>this.child?.pid,
      isOwnerCurrent:pid=>{const child=this.child;return this.port===port&&!this.stopping&&Number(child?.pid)===Number(pid)&&
        (child.exitCode===undefined||child.exitCode===null)&&(child.signalCode===undefined||child.signalCode===null);},
      verifyConnection:(pid,tuple)=>this.isConnectionOwnedBy(pid,tuple)})]));
    this.fetch=async(input,init)=>{const transport=transports.get(this.port);if(!transport)throw Error('managed_runtime_endpoint_rejected');return transport(input,init);};
    Object.defineProperty(this.fetch,VERIFIED_MANAGED_FETCH,{value:true});
  }
  get endpoint(){return 'http://127.0.0.1:'+this.port+'/v1';}
  async selectAlternate(){
    if(this.child||!this.alternatePort||this.port===this.alternatePort||await this.isPortBusy(this.alternatePort))return false;
    this.port=this.alternatePort;return true;
  }
  status(){return {state:this.state,endpoint:this.endpoint,owned:Boolean(this.child&&this.listenerPid===this.child.pid),version:this.release.version,installing:Boolean(this.installing),download:releaseDownloadProgress(this.downloadCache,this.release),supported:this.platform==='win32'&&this.arch==='x64'};}
  async ownsEndpoint(){
    const child=this.child;if(this.stopping||!child||!Number.isSafeInteger(Number(child.pid))||Number(child.pid)<=0){this.listenerPid=null;return false;}
    try{const owned=await this.isListenerOwnedBy(Number(child.pid),this.port);if(this.child!==child)return false;this.listenerPid=owned?Number(child.pid):null;if(!owned&&this.state==='ready')this.state='runtime_listener_unowned';return owned;}
    catch{this.listenerPid=null;if(this.state==='ready')this.state='runtime_listener_unverified';return false;}
  }
  async verifiedExecutable(){try{const file=path.join(this.folder,'verified.json');const stat=await fs.promises.lstat(file);if(!stat.isFile()||stat.size>2*1024**2)return null;const marker=JSON.parse(await fs.promises.readFile(file,'utf8'));if(marker.schema!==2||marker.release!==this.release.sha256||!Array.isArray(marker.files)||marker.files.length>8192)return null;const actual=await runtimeManifest(this.folder);if(JSON.stringify(actual)!==JSON.stringify(marker.files))return null;return path.join(this.folder,'ollama.exe');}catch{return null;}}
  async prepare({allowInstall=false}={}){
    if(this.stopping)return {state:'closed'};
    if(this.installing)return this.installing;
    this.installing=this._prepare(allowInstall).finally(()=>{this.installing=null;});return this.installing;
  }
  async _prepare(allowInstall){
    if(await this.probeRuntime(this.port)){
      if(this.child&&await this.ownsEndpoint()){this.state='ready';return this.status();}
      if(!await this.selectAlternate()){this.state=this.child?'runtime_listener_unowned':'external_ready';return this.status();}
    }
    if(this.platform!=='win32'||this.arch!=='x64'){this.state='unsupported_platform';return this.status();}
    if(await this.isPortBusy(this.port)&&!await this.selectAlternate()){this.state='port_occupied';return this.status();}
    if(!await this.verifiedExecutable()){
      if(!allowInstall){this.state='runtime_consent_required';return this.status();}
      await fs.promises.mkdir(this.root,{recursive:true,mode:0o700});
      if(this.freeDisk(this.root)<this.release.minDiskBytes){this.state='insufficient_disk';return this.status();}
      // Never overwrite a previously installed runtime (including an invalid one).
      if(fs.existsSync(this.folder)){this.state='runtime_integrity_failed';return this.status();}
      const stage=await fs.promises.mkdtemp(path.join(this.root,'stage-'));const archive=path.join(stage,'runtime.zip');const unpack=path.join(stage,'unpack');
      try{
        this.state='downloading';await downloadVerifiedRelease(archive,{release:this.release,fetcher:this.fetcher,signal:this.abort.signal,cacheDir:this.downloadCache,retainComplete:true});
        if(this.stopping)throw Error('closed');this.state='extracting';await fs.promises.mkdir(unpack);await this.extract(archive,unpack);
        const exe=path.join(unpack,'ollama.exe');if(!(await fs.promises.lstat(exe)).isFile())throw Error('Executável ausente');
        await fs.promises.writeFile(path.join(unpack,'verified.json'),JSON.stringify({schema:2,release:this.release.sha256,files:await runtimeManifest(unpack)}),{flag:'wx',mode:0o600});
        if(this.stopping)throw Error('closed');await fs.promises.rename(unpack,this.folder);
        await discardCompletedRelease(this.downloadCache,this.release).catch(()=>{});
      }catch{this.state='runtime_install_failed';return this.status();}
      finally{await fs.promises.rm(stage,{recursive:true,force:true}).catch(()=>{});}
    }
    await this.start();this.monitor();return this.status();
  }
  async start(){if(this.stopping)return false;if(this.starting)return this.starting;this.starting=this._start().finally(()=>{this.starting=null;});return this.starting;}
  async _start(){
    if(this.platform!=='win32'||this.arch!=='x64')return false;
    if(await this.probeRuntime(this.port)){
      if(this.child&&await this.ownsEndpoint()){this.state='ready';return true;}
      if(!await this.selectAlternate()){this.state=this.child?'runtime_listener_unowned':'external_ready';return false;}
    }
    if(this.child||(await this.isPortBusy(this.port)&&!await this.selectAlternate())){this.state='port_occupied';return false;}
    const exe=await this.verifiedExecutable();if(!exe||this.stopping)return false;
    this.attempts=this.attempts.filter(t=>this.clock()-t<300000);if(this.attempts.length>=3){this.state='restart_limit';return false;}
    this.attempts.push(this.clock());this.state='starting';
    const models=path.join(this.root,'models');await fs.promises.mkdir(models,{recursive:true});
    if(this.stopping)return false;
    const child=this.spawnProcess(exe,['serve'],{cwd:this.folder,windowsHide:true,stdio:'ignore',env:runtimeEnvironment(models,this.port)});
    this.child=child;this.listenerPid=null;const gone=()=>{if(this.child===child){this.child=null;this.listenerPid=null;if(!['runtime_listener_unowned','runtime_listener_unverified','runtime_start_failed'].includes(this.state))this.state=this.stopping?'closed':'runtime_exited';}};child.once('exit',gone);child.once('error',gone);
    let ownerMisses=0;
    for(let i=0;i<30&&!this.stopping&&this.child===child;i++){
      if(await this.probeRuntime(this.port)){
        if(await this.ownsEndpoint()){this.state='ready';this.misses=0;this.monitor();return true;}
        if(++ownerMisses>=3){this.state='runtime_listener_unowned';child.kill();return false;}
      }else ownerMisses=0;
      await this.sleep(1000);
    }
    if(this.child===child){child.kill();this.state='runtime_start_failed';}return false;
  }
  monitor(){if(this.timer||this.stopping)return;this.timer=setInterval(()=>{void this.tick().catch(()=>{});},15000);this.timer.unref?.();}
  async tick(){if(this.stopping||this.starting||this.installing||this.ticking)return;this.ticking=true;try{if(this.child){if(await this.probeRuntime(this.port)){if(await this.ownsEndpoint())this.misses=0;else{this.state='runtime_listener_unowned';this.child.kill();}}else if(++this.misses>=3){this.state='runtime_unresponsive';this.child.kill();}}else if(this.state!=='restart_limit')await this.start();}finally{this.ticking=false;}}
  async restore(){if(this.platform==='win32'&&this.arch==='x64'&&await this.verifiedExecutable()&&!this.stopping){await this.start();this.monitor();}}
  async close(){this.stopping=true;this.abort.abort();if(this.timer)clearInterval(this.timer);this.timer=null;const child=this.child;if(child)child.kill();await Promise.allSettled([this.installing,this.starting].filter(Boolean));this.listenerPid=null;this.state='closed';}
}
