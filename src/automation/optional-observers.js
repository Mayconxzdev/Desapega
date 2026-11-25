import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {hasInstallProof} from '../integrations/install-proof.js';
import { isAllowedUrl } from '../platforms/registry.js';
import { inspectFields, chooseObservedField } from './form-observer.js';

const packages={stagehand:'@browserbasehq/stagehand',midscene:'@midscene/web'};
const versions={stagehand:'4.4.0',midscene:'1.18.2',browseruse:'0.13.11',skyvern:'1.0.58'};
const pythonProviders=new Set(['browseruse','skyvern']);
export function pythonObserverExecutable(root,provider,platform=process.platform){
 if(!pythonProviders.has(provider))throw Error('SDK Python desconhecido.');
 return path.join(path.resolve(root),provider+'-venv',...(platform==='win32'?['Scripts','python.exe']:['bin','python']));
}
const supportedTargets=new Set(['title','price','description','location','condition','photos','category','brand']);
const safeLabel=/^[-_\p{L}\s]{1,100}$/u;
const sensitive=/senha|password|token|cpf|cart[aã]o|pix|pagamento|email|telefone|endereço|address|payment|phone/i;
const workerPath=fileURLToPath(new URL('./optional-observer-worker.mjs',import.meta.url));
const pythonWorkerPath=fileURLToPath(new URL('./optional-observer-worker.py',import.meta.url));
function validRuntimeProxy(value){
 try{const url=new URL(value);return url.protocol==='http:'&&url.hostname==='127.0.0.1'&&Number.isInteger(Number(url.port))&&Number(url.port)>0&&![11434,11435].includes(Number(url.port))&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash;}catch{return false;}
}
export function buildMirror(fields){
 if(!Array.isArray(fields)||fields.length>40)return null;
 const mirror=[];
 for(const field of fields){const label=(field.human||[]).find(s=>typeof s==='string'&&safeLabel.test(s)&&!sensitive.test(s));if(!label)continue;mirror.push({ref:'F'+(mirror.length+1),label,field});}
 return mirror.length?mirror:null;
}
export function launchObserver(input,{timeoutMs=20000,spawnProcess=spawn,script=workerPath,pythonScript=pythonWorkerPath,signal=null}={}){
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason||Error('Observação cancelada.'));return;}
  if(!Object.hasOwn(versions,input.provider)){reject(Error('SDK desconhecido.'));return;}
  if(input.runtimeTransport!=='verified-broker'||!validRuntimeProxy(input.ollamaBaseUrl)){reject(Error('Transporte autenticado do runtime ausente.'));return;}
  const root=path.resolve(input.root),python=pythonProviders.has(input.provider);
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-observer-'));
  const clean=()=>{try{fs.rmSync(scratch,{recursive:true,force:true,maxRetries:2});}catch{}};
  const env={OLLAMA_BASE_URL:input.ollamaBaseUrl.replace(/\/$/,'')+'/api',NO_PROXY:'127.0.0.1,localhost',DO_NOT_TRACK:'1',ANONYMIZED_TELEMETRY:'false',BROWSER_USE_CLOUD_SYNC:'false',BROWSER_USE_AUTO_LOGIN:'false',HOME:scratch,USERPROFILE:scratch,APPDATA:scratch,LOCALAPPDATA:scratch,TEMP:scratch,TMP:scratch,TMPDIR:scratch,PLAYWRIGHT_BROWSERS_PATH:path.join(root,'browsers',python?input.provider:'node')};
  for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[key])env[key]=process.env[key];
  let child;try{child=spawnProcess(python?pythonObserverExecutable(root,input.provider):process.execPath,python?['-I',pythonScript]:[script],{env,stdio:['pipe','pipe','ignore'],cwd:scratch,windowsHide:true,shell:false,detached:process.platform!=='win32'});}catch(error){clean();reject(error);return;}
  let data='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
  const kill=()=>{try{if(process.platform!=='win32'&&spawnProcess===spawn&&child.pid)process.kill(-child.pid,'SIGKILL');else if(process.platform==='win32'&&spawnProcess===spawn&&child.pid){const killer=spawn(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/F','/T','/PID',String(child.pid)],{stdio:'ignore',windowsHide:true,shell:false});killer.on('error',()=>child.kill());}else child.kill();}catch{try{child.kill();}catch{}}};
  const abort=()=>{kill();finish(signal?.reason||Error('Observação cancelada.'));};
  const timer=setTimeout(()=>{kill();finish(Error('SDK excedeu o prazo de observação.'));},timeoutMs);
  signal?.addEventListener('abort',abort,{once:true});
  child.on('error',error=>{clean();finish(error);});child.stdin.on('error',error=>{kill();finish(error);});
  child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{data+=chunk;if(data.length>65536){kill();finish(Error('Resposta do SDK acima do limite.'));}});
  child.on('close',code=>{clean();if(code!==0)return finish(Error('SDK não concluiu a observação.'));try{const lines=data.split(/\r?\n/).filter(l=>l.startsWith('DESAPEGA_OBSERVER_RESULT='));if(lines.length!==1)throw Error('Resposta ambígua do SDK.');const result=JSON.parse(lines[0].slice('DESAPEGA_OBSERVER_RESULT='.length));finish(null,result);}catch(error){finish(error);}});
  child.stdin.end(JSON.stringify({...input,root}));
 });
}
export class OptionalObservers {
 constructor({dataDir,enabled=false,registry=null,inventory=null,runtimeOwned=()=>false,secureRuntimeTransport=false,runtimeProxyUrl=null,stagehandBrokerFactory=null,runner=launchObserver,freeMemoryMb=()=>Math.floor(os.freemem()/1048576)}={}){this.root=path.resolve(dataDir||'.','external-observers');this.enabled=enabled;this.registry=registry;this.inventory=inventory;this.runtimeOwned=runtimeOwned;this.runtimeProxyUrl=runtimeProxyUrl;this.stagehandBrokerFactory=stagehandBrokerFactory;this.secureRuntimeTransport=secureRuntimeTransport===true&&validRuntimeProxy(runtimeProxyUrl);this.runner=runner;this.freeMemoryMb=freeMemoryMb;this.active=false;}
 installed(provider){try{if(pythonProviders.has(provider))return fs.statSync(pythonObserverExecutable(this.root,provider)).isFile()&&JSON.parse(fs.readFileSync(path.join(this.root,provider+'-installed.json'),'utf8')).version===versions[provider];const root=this.providerRoot(provider);return Object.hasOwn(packages,provider)&&hasInstallProof(root,'node-observers:'+provider)&&JSON.parse(fs.readFileSync(path.join(root,'node_modules',packages[provider],'package.json'),'utf8')).version===versions[provider];}catch{return false;}}
 providerRoot(provider){return pythonProviders.has(provider)?this.root:path.join(this.root,provider);}
 status(){return Object.fromEntries(Object.keys(versions).map(id=>[id,{installed:this.installed(id),enabled:this.enabled,scope:'lab-only',transport:this.secureRuntimeTransport||id==='stagehand'&&this.stagehandBrokerFactory?'verified-broker':'blocked-no-attested-transport',version:versions[id]}]));}
 eligible(provider,platform,step){return this.enabled&&platform==='lab'&&!this.active&&!step?.critical&&['fill','select','upload'].includes(step?.kind)&&supportedTargets.has(step.input)&&this.freeMemoryMb()>=4000&&this.installed(provider);}
 async locate(provider,page,step,platform,{signal=null}={}){
  if(signal?.aborted||(!this.secureRuntimeTransport&&!(provider==='stagehand'&&this.stagehandBrokerFactory))||!this.eligible(provider,platform,step))return null;
  try{if(await this.runtimeOwned()!==true)return null;}catch{return null;}
  try{const url=new URL(page.url());if(!isAllowedUrl('lab',url.href)||url.pathname!=='/lab'||url.username||url.password)return null;}catch{return null;}
  this.active=true;
  let broker=null;
  try{
   const model=this.registry?.getVerifiedModel?.();if(!model||model.modelId!==this.registry.getActiveModelId()||provider==='midscene'&&model.visionPassed!==true||typeof this.inventory!=='function')return null;
   if(await this.runtimeOwned()!==true)return null;
   const inventory=await this.inventory();if(signal?.aborted||!inventory?.available||!inventory.models.some(m=>m.tag===model.tag&&m.digest===model.digest)||await this.runtimeOwned()!==true)return null;
   const collection=page.locator('input,textarea,select,[contenteditable="true"]');
   const fields=await collection.evaluateAll(inspectFields,step.kind);const mirror=buildMirror(fields);if(signal?.aborted||!mirror||await this.runtimeOwned()!==true)return null;
   if(provider==='stagehand'&&this.stagehandBrokerFactory)broker=await this.stagehandBrokerFactory({model:model.tag,signal});
   const result=await this.runner({provider,root:this.providerRoot(provider),model:model.tag,target:step.input,fields:mirror.map(({ref,label})=>({ref,label})),runtimeTransport:'verified-broker',ollamaBaseUrl:broker?.url||this.runtimeProxyUrl,...(broker?{brokerToken:broker.token}:{})},{signal});
   if(signal?.aborted||result?.provider!==provider||await this.runtimeOwned()!==true)return null;
   const selected=mirror.find(x=>x.ref===result.reference)?.field;
   const independent=chooseObservedField(await collection.evaluateAll(inspectFields,step.kind),step);
   if(!selected||!independent||JSON.stringify(selected)!==JSON.stringify(independent))return null;
   const locator=page.locator(selected.css);if(await locator.count()!==1)return null;
   return {locator,descriptor:{css:selected.css},source:provider+'_sdk_observation'};
  }catch{return null;}finally{try{await broker?.close();}finally{this.active=false;}}
 }
}
