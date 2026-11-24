import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isAllowedUrl } from '../platforms/registry.js';
import { inspectFields, chooseObservedField } from './form-observer.js';

const packages={stagehand:'@browserbasehq/stagehand',midscene:'@midscene/web'};
const versions={stagehand:'3.7.4',midscene:'1.18.2'};
const supportedTargets=new Set(['title','price','description','location','condition','photos','category','brand']);
const safeLabel=/^[-_\p{L}\s]{1,100}$/u;
const sensitive=/senha|password|token|cpf|cart[aã]o|pix|pagamento|email|telefone|endereço|address|payment|phone/i;
const workerPath=fileURLToPath(new URL('./optional-observer-worker.mjs',import.meta.url));
export function buildMirror(fields){
 if(!Array.isArray(fields)||fields.length>40)return null;
 const mirror=[];
 for(const field of fields){const label=(field.human||[]).find(s=>typeof s==='string'&&safeLabel.test(s)&&!sensitive.test(s));if(!label)continue;mirror.push({ref:'F'+(mirror.length+1),label,field});}
 return mirror.length?mirror:null;
}
export function launchObserver(input,{timeoutMs=20000,spawnProcess=spawn,script=workerPath}={}){
 return new Promise((resolve,reject)=>{
  const env={OLLAMA_BASE_URL:'http://127.0.0.1:11434/api',NO_PROXY:'127.0.0.1,localhost',DO_NOT_TRACK:'1'};
  for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','PLAYWRIGHT_BROWSERS_PATH'])if(process.env[key])env[key]=process.env[key];
  let child;try{child=spawnProcess(process.execPath,[script],{env,stdio:['pipe','pipe','ignore'],cwd:input.root,windowsHide:true,shell:false});}catch(error){reject(error);return;}
  let data='',settled=false;const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
  const timer=setTimeout(()=>{child.kill();finish(Error('SDK excedeu o prazo de observação.'));},timeoutMs);
  child.on('error',error=>finish(error));child.stdin.on('error',error=>finish(error));
  child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{data+=chunk;if(data.length>65536){child.kill();finish(Error('Resposta do SDK acima do limite.'));}});
  child.on('close',code=>{if(code!==0)return finish(Error('SDK não concluiu a observação.'));try{const lines=data.split(/\r?\n/).filter(l=>l.startsWith('DESAPEGA_OBSERVER_RESULT='));if(lines.length!==1)throw Error('Resposta ambígua do SDK.');const result=JSON.parse(lines[0].slice('DESAPEGA_OBSERVER_RESULT='.length));finish(null,result);}catch(error){finish(error);}});
  child.stdin.end(JSON.stringify(input));
 });
}
export class OptionalObservers {
 constructor({dataDir,enabled=false,registry=null,inventory=null,runner=launchObserver,freeMemoryMb=()=>Math.floor(os.freemem()/1048576)}={}){this.root=path.join(dataDir||'.','external-observers');this.enabled=enabled;this.registry=registry;this.inventory=inventory;this.runner=runner;this.freeMemoryMb=freeMemoryMb;this.active=false;}
 installed(provider){try{return Object.hasOwn(packages,provider)&&JSON.parse(fs.readFileSync(path.join(this.root,'node_modules',packages[provider],'package.json'),'utf8')).version===versions[provider];}catch{return false;}}
 status(){return Object.fromEntries(Object.keys(packages).map(id=>[id,{installed:this.installed(id),enabled:this.enabled,scope:'lab-only',version:versions[id]}]));}
 eligible(provider,platform,step){return this.enabled&&platform==='lab'&&!this.active&&!step?.critical&&['fill','select','upload'].includes(step?.kind)&&supportedTargets.has(step.input)&&this.freeMemoryMb()>=4000&&this.installed(provider);}
 async locate(provider,page,step,platform){
  if(!this.eligible(provider,platform,step))return null;
  try{const url=new URL(page.url());if(!isAllowedUrl('lab',url.href)||url.pathname!=='/lab'||url.username||url.password)return null;}catch{return null;}
  this.active=true;
  try{
   const model=this.registry?.getVerifiedModel?.();if(!model||model.modelId!==this.registry.getActiveModelId()||provider==='midscene'&&model.visionPassed!==true||typeof this.inventory!=='function')return null;
   const inventory=await this.inventory();if(!inventory?.available||!inventory.models.some(m=>m.tag===model.tag&&m.digest===model.digest))return null;
   const collection=page.locator('input,textarea,select,[contenteditable="true"]');
   const fields=await collection.evaluateAll(inspectFields,step.kind);const mirror=buildMirror(fields);if(!mirror)return null;
   const result=await this.runner({provider,root:this.root,model:model.tag,target:step.input,fields:mirror.map(({ref,label})=>({ref,label}))});
   if(result?.provider!==provider)return null;
   const selected=mirror.find(x=>x.ref===result.reference)?.field;
   const independent=chooseObservedField(await collection.evaluateAll(inspectFields,step.kind),step);
   if(!selected||!independent||JSON.stringify(selected)!==JSON.stringify(independent))return null;
   const locator=page.locator(selected.css);if(await locator.count()!==1)return null;
   return {locator,descriptor:{css:selected.css},source:provider+'_sdk_observation'};
  }catch{return null;}finally{this.active=false;}
 }
}
