import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createServer} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {detectInstalledBrowsers} from '../runtime/browser-discovery.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {hasInstallProof} from '../integrations/install-proof.js';
import {inspectFields,chooseObservedField,verifyFieldIdentity} from './form-observer.js';
import {buildMirror} from './optional-observers.js';
import {isAllowedUrl} from '../platforms/registry.js';

const version='0.44.0';
const binaryHash='1bf5a62ff666dddb0f8fcf45c2a4cf827b0111a37da60b5cb5cf87b22b779b21';
const bundledRoot=fileURLToPath(new URL('./agent-browser/',import.meta.url));
const checkedBinary=new Map();
function verifiedBinary(root){const file=agentBrowserBinary(root);const st=fs.lstatSync(file);if(!st.isFile()||st.size!==20449792)return false;const key=[st.size,st.mtimeMs,st.ctimeMs].join(':');if(checkedBinary.get(file)===key)return true;if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==binaryHash)return false;checkedBinary.set(file,key);return true;}
const exec=promisify(execFile);
const escapeHtml=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function agentBrowserBinary(root){
 return path.join(root,'node_modules','@agent-browser','cli-win32-x64-msvc','bin','agent-browser.exe');
}
export function agentBrowserInstalled(root){
 try{return process.platform==='win32'&&process.arch==='x64'&&hasInstallProof(root,'agent-browser')&&JSON.parse(fs.readFileSync(path.join(root,'node_modules','agent-browser','package.json'),'utf8')).version===version&&JSON.parse(fs.readFileSync(path.join(root,'node_modules','@agent-browser','cli-win32-x64-msvc','package.json'),'utf8')).version===version&&verifiedBinary(root);}catch{return false;}
}
// Read-only synthetic mirror, never an authenticated marketplace profile.
export async function snapshotAgentBrowser({root,chromiumPath,fields,signal}){
 if(!agentBrowserInstalled(root)||!chromiumPath||!path.isAbsolute(chromiumPath)||!fs.statSync(chromiumPath).isFile())throw Error('Agent Browser unavailable');
 if(!Array.isArray(fields)||!fields.length||fields.length>40||new Set(fields.map(f=>f.ref)).size!==fields.length||fields.some(f=>!/^F[1-9][0-9]?$/.test(f.ref)||!/^[-_\p{L}\s]{1,100}$/u.test(f.label)))throw Error('Invalid synthetic fields');
 const html='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><body>'+fields.map(f=>'<label for="'+f.ref+'">'+f.ref+' '+escapeHtml(f.label)+'</label><input id="'+f.ref+'">').join('')+'</body></html>';
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-agent-browser-'));
 const session='desapega-'+randomUUID();
 const env={HOME:scratch,USERPROFILE:scratch,APPDATA:scratch,LOCALAPPDATA:scratch,TEMP:scratch,TMP:scratch,AGENT_BROWSER_AUTOSAVE_INTERVAL_MS:'0'};
 for(const key of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[key])env[key]=process.env[key];
 const server=createServer((req,res)=>{res.writeHead(req.url==='/'&&req.method==='GET'?200:404,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'",'Cache-Control':'no-store'});res.end(req.url==='/'&&req.method==='GET'?html:'');});
 let cleanup=false,answer;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const url='http://127.0.0.1:'+server.address().port+'/';
  const common=['--session',session,'--namespace',session,'--allowed-domains','127.0.0.1','--executable-path',chromiumPath,'--json'];
  const run=async(cmd,abortSignal)=>{const {stdout}=await exec(agentBrowserBinary(root),[...common,...cmd],{env,cwd:scratch,timeout:12000,signal:abortSignal,windowsHide:true,maxBuffer:262144});const result=JSON.parse(stdout);if(result.success!==true)throw Error('Agent Browser command failed');return result.data;};
  try{
   if(signal?.aborted)throw Error('Cancelled');
   const opened=await run(['open',url],signal);
   if(opened.url!==url)throw Error('Unexpected mirror URL');
   const snapshot=await run(['snapshot','-i'],signal);
   if(snapshot.origin!==url||!snapshot.refs||typeof snapshot.refs!=='object')throw Error('Unexpected snapshot');
   answer=Object.values(snapshot.refs).filter(r=>r?.role==='textbox'&&typeof r.name==='string').map(r=>r.name);
   if(answer.length!==fields.length||new Set(answer).size!==answer.length||fields.some(f=>!answer.includes(f.ref+' '+f.label)))throw Error('Mirror mismatch');
  }finally{
   try{const closed=await run(['close']);cleanup=closed.closed===true;}catch{}
  }
  if(!cleanup)throw Error('Agent Browser session closure unverified');
  return answer;
 }finally{server.close();if(cleanup)try{fs.rmSync(scratch,{recursive:true,force:true,maxRetries:2});}catch{}}
}
export class AgentBrowserObserver{
 constructor({dataDir,enabled=false,chromiumPath=null,runner=snapshotAgentBrowser}={}){this.localRoot=path.resolve(dataDir||'.','agent-browser');this.enabled=enabled;this.chromiumPath=chromiumPath;this.runner=runner;this.active=false;}
 get root(){return agentBrowserInstalled(this.localRoot)?this.localRoot:agentBrowserInstalled(bundledRoot)?bundledRoot:this.localRoot;}
 browserPath(){if(this.chromiumPath&&fs.existsSync(this.chromiumPath))return this.chromiumPath;const found=detectInstalledBrowsers();return found.details?.playwrightChromium?.path||found.chrome||found.edge||null;}
 status(){return {installed:agentBrowserInstalled(this.root),bundled:this.root===bundledRoot,enabled:this.enabled,scope:'lab-only',version};}
 eligible(platform,step){return this.enabled&&!this.active&&platform==='lab'&&!step?.critical&&['fill','select','upload'].includes(step?.kind)&&agentBrowserInstalled(this.root)&&!!this.browserPath();}
 async locate(page,step,platform,{signal}={}){
  if(signal?.aborted||!this.eligible(platform,step)||!isAllowedUrl('lab',page.url())||new URL(page.url()).pathname!=='/lab')return null;
  this.active=true;
  try{
   const collection=page.locator('input,textarea,select,[contenteditable="true"]');
   const fields=await collection.evaluateAll(inspectFields,step.kind),mirror=buildMirror(fields);
   if(!mirror||signal?.aborted)return null;
   const labels=await this.runner({root:this.root,chromiumPath:this.browserPath(),fields:mirror.map(({ref,label})=>({ref,label})),signal});
   if(signal?.aborted||!Array.isArray(labels))return null;
   const observed=mirror.filter(f=>labels.includes(f.ref+' '+f.label)).map(f=>({...f.field,human:[f.label],technical:[]}));
   const selected=chooseObservedField(observed,step),current=chooseObservedField(await collection.evaluateAll(inspectFields,step.kind),step);
   if(!selected||!current||selected.css!==current.css)return null;
   const locator=page.locator(current.css);
   if(await locator.count()!==1||!await verifyFieldIdentity(locator,step))return null;
   return {locator,descriptor:{css:current.css},source:'agent_browser_snapshot'};
  }catch{return null;}finally{this.active=false;}
 }
}
