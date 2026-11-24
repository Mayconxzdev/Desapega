import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {hasInstallProof} from './install-proof.js';
import { spawn } from 'node:child_process';

export const MCP_PACKAGES=Object.freeze({marketplace:{name:'marketplace-lister-mcp',version:'0.1.0',spec:'https://github.com/noobsplzwin/marketplace-lister-mcp.git',revision:'e24dd2630653d16dd5cd7f1ac5f0942fede98f87',tools:['scan_items']},browserlearn:{name:'browserlearn',version:'0.1.0',spec:'browserlearn@0.1.0',tools:['list_workflows']}});
const MAX=1024*1024;
export function packageEntry(root,provider){
 const def=MCP_PACKAGES[provider];if(!def||!Object.hasOwn(MCP_PACKAGES,provider))throw Error('MCP desconhecido.');
 const dir=path.join(path.resolve(root),provider,'node_modules',def.name);const proofRoot=provider==='marketplace'?dir:path.join(path.resolve(root),provider);
 if(!hasInstallProof(proofRoot,'mcp:'+provider))throw Error('Auditoria MCP ausente ou desatualizada.');
 const pkg=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
 if(pkg.version!==def.version||pkg.name!==def.name)throw Error('Versão do MCP não verificada.');
 const bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin?.[def.name];if(typeof bin!=='string')throw Error('Executável MCP ausente.');
 const base=fs.realpathSync(dir),entry=fs.realpathSync(path.resolve(dir,bin));if(!entry.startsWith(base+path.sep)||!fs.statSync(entry).isFile())throw Error('Executável MCP inválido.');
 return entry;
}
export async function callLocalMcp({entry,args=[],cwd,env,tool,allowed,params={},timeoutMs=10000}){
 if(!allowed.includes(tool))throw Error('Operação MCP não autorizada.');
 const child=spawn(process.execPath,[entry,...args],{cwd,env,stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true,detached:process.platform!=='win32'});
 const childClosed=new Promise(resolve=>child.once('close',resolve));
 const pending=new Map();let seq=0,buffer='',closed=false,timer;
 const abort=err=>{if(closed)return;closed=true;for(const p of pending.values())p.reject(err);pending.clear();};
 const send=msg=>{if(closed)throw Error('MCP desconectado.');child.stdin.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n');};
 const request=(method,params)=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});try{send({id,method,params});}catch(err){pending.delete(id);reject(err);}});
 child.on('error',abort);child.stdin.on('error',abort);child.on('close',()=>abort(Error('MCP encerrou antes da resposta.')));
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{if(closed)return;buffer+=chunk;if(buffer.length>MAX){abort(Error('Resposta MCP excedeu limite.'));return;}let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).trim();buffer=buffer.slice(i+1);if(!line)continue;try{const msg=JSON.parse(line);if(msg.jsonrpc!=='2.0'||msg.method&&msg.id!==undefined)throw Error('Mensagem MCP não permitida.');if(msg.method)continue;const p=pending.get(msg.id);if(!p)throw Error('Resposta MCP inesperada.');pending.delete(msg.id);msg.error?p.reject(Error('MCP retornou erro.')):p.resolve(msg.result);}catch(err){abort(err);break;}}});
 timer=setTimeout(()=>abort(Error('MCP excedeu prazo.')),timeoutMs);
 try{
  const hello=await request('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'desapega',version:'1.0.0'}});
  if(!['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(hello?.protocolVersion)||!hello?.capabilities?.tools)throw Error('MCP incompatível.');
  send({method:'notifications/initialized'});
  const list=await request('tools/list',{});if(!Array.isArray(list?.tools)||!list.tools.some(t=>t.name===tool))throw Error('Ferramenta MCP ausente.');
  const result=await request('tools/call',{name:tool,arguments:params});if(result?.isError===true)throw Error('Ferramenta MCP falhou.');
  const content=result?.content;if(!Array.isArray(content)||content.length!==1||content[0].type!=='text'||typeof content[0].text!=='string')throw Error('Resposta MCP inválida.');
  return JSON.parse(content[0].text);
 }finally{
  clearTimeout(timer);abort(Error('MCP finalizado.'));child.stdin.destroy();
  try{if(process.platform!=='win32'&&child.pid)process.kill(-child.pid,'SIGKILL');else if(child.exitCode===null)child.kill();}catch{}
  // On Windows child.kill() is asynchronous. Wait for the process and stdio
  // to close before removing its working directory or reporting success.
  let stopTimer;
  try{await Promise.race([childClosed,new Promise((_,reject)=>{stopTimer=setTimeout(()=>reject(Error('Encerramento MCP não confirmado.')),4000);})]);}
  finally{clearTimeout(stopTimer);}
 }
}
export class LocalMcpIntegrations{
 constructor({dataDir,enabled=false,transport=callLocalMcp}={}){this.root=path.resolve(dataDir||'.','external-mcp');this.enabled=enabled;this.transport=transport;this.busy=false;}
 status(){return Object.fromEntries(Object.entries(MCP_PACKAGES).map(([id,def])=>{let installed=false;try{packageEntry(this.root,id);installed=true;}catch{}return [id,{installed,enabled:this.enabled,version:def.version,scope:'local-read-only'}];}));}
 async probe(provider){
  if(!this.enabled||this.busy||!Object.hasOwn(MCP_PACKAGES,provider))throw Error('MCP indisponível.');
  const entry=packageEntry(this.root,provider);const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-mcp-'));this.busy=true;
  try{
   const env={HOME:scratch,USERPROFILE:scratch,LOCALAPPDATA:scratch,APPDATA:scratch,TEMP:scratch,TMP:scratch,TMPDIR:scratch,FB_MCP_PROFILE_DIR:path.join(scratch,'browser'),DO_NOT_TRACK:'1'};
   for(const k of ['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','COMSPEC','PATHEXT'])if(process.env[k])env[k]=process.env[k];
   const def=MCP_PACKAGES[provider];let params={},args=[];
   if(provider==='marketplace'){
    const folder=path.join(scratch,'photos'),item=path.join(folder,'item');fs.mkdirSync(item,{recursive:true});
    for(const name of ['a.png','b.png'])fs.writeFileSync(path.join(item,name),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X+1EAAAAASUVORK5CYII=','base64'));
    params={folder};const result=await this.transport({entry,args,cwd:scratch,env,tool:'scan_items',allowed:def.tools,params});
    const expected=['a.png','b.png'].map(x=>path.join(item,x)).sort();const actual=result?.items?.[0];
    if(result?.mode!=='grouped'||result.folder!==folder||result.items.length!==1||actual.folder!==item||actual.name!=='item'||!Array.isArray(actual.photos)||JSON.stringify([...actual.photos].sort())!==JSON.stringify(expected))throw Error('Agrupamento MCP divergente.');
    return {provider,ok:true,scope:'synthetic-local-photos',groups:1,photos:2};
   }
   args=['mcp'];const result=await this.transport({entry,args,cwd:scratch,env,tool:'list_workflows',allowed:def.tools,params});
   const workflows=Array.isArray(result)?result:result?.workflows;if(!Array.isArray(workflows)||workflows.length!==0)throw Error('Laboratório BrowserLearn não está vazio.');
   return {provider,ok:true,scope:'empty-isolated-workflow-store',workflows:0};
  }finally{this.busy=false;try{fs.rmSync(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:100});}catch{}}
 }
}
