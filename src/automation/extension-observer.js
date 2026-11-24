import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {inspectFields,chooseObservedField} from './form-observer.js';

const REQUEST='desapega-observer-request-v1',RESPONSE='desapega-observer-response-v1';
export const MANIFEST=Object.freeze({manifest_version:3,name:'Desapega — observador de formulários',version:'1.0.0',description:'Observação local de campos do anúncio, sem cliques ou leitura de valores.',content_scripts:[{matches:['http://127.0.0.1/*','http://localhost/*','https://www.olx.com.br/anunciar*','https://www.facebook.com/marketplace/create/*'],js:['observer.js'],run_at:'document_idle',all_frames:false}]});

export function allowedObserverUrl(address){
 try{const u=new URL(address);if(u.username||u.password)return false;
  if(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname))return u.pathname==='/lab';
  if(u.protocol!=='https:'||u.port)return false;
  return u.hostname==='www.olx.com.br'&&/^\/anunciar(?:\/|$)/.test(u.pathname)||u.hostname==='www.facebook.com'&&u.pathname.startsWith('/marketplace/create/');
 }catch{return false;}
}

// Executed inside the extension's isolated world. No network, values, cookies or actions.
export function installObserverBridge(inspect,allowed,request,response){
 if(window.top!==window||!allowed(location.href))return;
 document.addEventListener(request,event=>{
  if(!allowed(location.href))return;
  let req;try{if(typeof event.detail!=='string'||event.detail.length>256)return;req=JSON.parse(event.detail);}catch{return;}
  if(!/^[a-f0-9-]{36}$/i.test(req?.nonce)||!['fill','select','upload'].includes(req?.kind))return;
  const fields=[],roots=[document];let inspected=0,complete=true;
  // Traverse bounded open shadow roots without collecting text or input values.
  while(roots.length){
   const root=roots.shift();const walk=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT);let el;
   while((el=walk.nextNode())){
    if(++inspected>10000||fields.length>=300||roots.length>=100){complete=false;break;}
    if(el.shadowRoot)roots.push(el.shadowRoot);
    if(el.matches('input,textarea,select,[contenteditable="true"]'))fields.push(el);
   }
   if(!complete)break;
  }
  const observed=complete?inspect(fields,req.kind):[];
  document.dispatchEvent(new CustomEvent(response,{detail:JSON.stringify({nonce:req.nonce,complete,fields:observed})}));
 });
}

export function observerScript(){return `(${installObserverBridge.toString()})(${inspectFields.toString()},${allowedObserverUrl.toString()},${JSON.stringify(REQUEST)},${JSON.stringify(RESPONSE)});\n`;}

export function ensureObserverExtension(dataDir){
 const contents={'manifest.json':JSON.stringify(MANIFEST,null,2)+'\n','observer.js':observerScript()};
 const id=createHash('sha256').update(Object.values(contents).join('\0')).digest('hex').slice(0,20);
 const root=path.join(path.resolve(dataDir),'extensions','form-observer-'+id);
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 if(!fs.lstatSync(root).isDirectory())throw Error('Diretório de extensão inválido');
 for(const [name,value] of Object.entries(contents)){
  const file=path.join(root,name);
  try{fs.writeFileSync(file,value,{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
  if(!fs.lstatSync(file).isFile()||fs.readFileSync(file,'utf8')!==value)throw Error('Integridade da extensão não confere');
 }
 return root;
}

export async function requestObserverSnapshot(page,kind,{timeoutMs=500}={}){
 if(!['fill','select','upload'].includes(kind)||!allowedObserverUrl(page.url())||typeof page.evaluate!=='function')return null;
 const nonce=randomUUID();
 try{return await page.evaluate(({nonce,kind,request,response,timeout})=>new Promise(resolve=>{
  let timer;const finish=value=>{clearTimeout(timer);document.removeEventListener(response,receive);resolve(value);};
  const receive=event=>{try{if(typeof event.detail!=='string'||event.detail.length>250000)return;const data=JSON.parse(event.detail);if(data.nonce===nonce)finish(data);}catch{}};
  document.addEventListener(response,receive);timer=setTimeout(()=>finish(null),timeout);
  document.dispatchEvent(new CustomEvent(request,{detail:JSON.stringify({nonce,kind})}));
 }),{nonce,kind,request:REQUEST,response:RESPONSE,timeout:Math.min(1500,Math.max(100,timeoutMs))});}catch{return null;}
}

export async function locateWithExtensionObserver(page,step,{requestSnapshot=requestObserverSnapshot}={}){
 if(step?.critical||!['fill','select','upload'].includes(step?.kind)||!allowedObserverUrl(page.url()))return null;
 try{
  const snapshot=await requestSnapshot(page,step.kind);
  if(snapshot?.complete!==true||!Array.isArray(snapshot.fields)||snapshot.fields.length>300)return null;
  const proposed=chooseObservedField(snapshot.fields,step);if(!proposed)return null;
  // DOM events are not a trusted channel. Independently confirm the full live inventory.
  const collection=page.locator('input,textarea,select,[contenteditable="true"]');
  if(await collection.count()>300)return null;
  const live=chooseObservedField(await collection.evaluateAll(inspectFields,step.kind),step);
  if(!live||live.css!==proposed.css)return null;
  const locator=page.locator(live.css);if(await locator.count()!==1)return null;
  const current=await locator.evaluateAll(inspectFields,step.kind);
  if(current.length!==1||JSON.stringify(current[0])!==JSON.stringify(live))return null;
  return {locator,descriptor:{css:live.css},source:'extension_observer_verified'};
 }catch{return null;}
}
