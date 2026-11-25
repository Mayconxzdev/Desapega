import {createHash} from 'node:crypto';
import {verifyFieldIdentity,locateWithFormObserver} from './form-observer.js';
import {verifyReplayResult} from '../browser/target-verifier.js';
import {isAllowedUrl} from '../platforms/registry.js';

const KEY='automation.shared-fields.v1',TTL=30*86400000;
export const FIELD_MEMORY_LABELS=Object.freeze({
 title:['Título','Title','Nome do produto','Nome do aparelho','Título do anúncio'],
 price:['Preço','Price','Valor do anúncio','Preço do produto','Preço de venda'],
 description:['Descrição','Description','Detalhes do produto','Descrição do anúncio'],
 photos:['Fotos','Photos','Imagens','Adicionar fotos'],
 condition:['Condição','Condition','Estado do aparelho','Estado de conservação'],
 category:['Categoria','Category','Categoria do produto'],
 brand:['Marca','Brand','Marca do aparelho'],
});
function scope(page,platform,step){
 if(step?.critical||!['fill','select','upload'].includes(step?.kind)||!Object.hasOwn(FIELD_MEMORY_LABELS,step?.input)||!['lab','olx','facebook'].includes(platform))return null;
 try{const url=new URL(page.url());if(!isAllowedUrl(platform,url.href))return null;
  return createHash('sha256').update(JSON.stringify([platform,url.origin,url.pathname,step.kind,step.input])).digest('hex');
 }catch{return null;}
}
// Ephemeral structural identity only; no DOM text, values, cookies, or IDs persist.
export async function identifyObservedElement(locator){
 try{if(await locator.count()!==1||typeof locator.evaluate!=='function')return null;
  return await locator.evaluate(el=>{
   if(!el.isConnected)return null;
   const parts=[];let node=el;
   while(node&&parts.length<80){
    if(node.nodeType===11&&node.host){parts.push('shadow');node=node.host;continue;}
    if(node.nodeType!==1)break;
    const parent=node.parentNode;if(!parent)return null;
    parts.push(node.tagName+':'+Array.prototype.indexOf.call(parent.children||[],node));node=parent;
   }
   return parts.length&&parts.length<80?parts.reverse().join('/') : null;
  });
 }catch{return null;}
}
export class SharedFieldMemory{
 constructor({store,clock=Date.now}={}){this.store=store;this.clock=clock;}
 rows(){
  const r=this.store?.getSetting(KEY,[]);
  if(!Array.isArray(r))return [];
  return r.filter(x=>x&&/^[a-f0-9]{64}$/.test(x.key)&&Object.hasOwn(FIELD_MEMORY_LABELS,x.input)&&FIELD_MEMORY_LABELS[x.input].includes(x.label)&&['fill','select','upload'].includes(x.kind)&&Number.isFinite(x.verifiedAt)&&x.verifiedAt<=this.clock()&&this.clock()-x.verifiedAt<TTL).slice(-128).map(({key,input,kind,label,verifiedAt,revision,state})=>({key,input,kind,label,verifiedAt,revision:Number.isSafeInteger(revision)&&revision>0?revision:1,state:['qualified','quarantined','superseded'].includes(state)?state:'qualified'}));
 }
 save(rows){this.store?.setSetting(KEY,rows.slice(-128));}
 status(){const result={qualified:0,quarantined:0,superseded:0};for(const row of this.rows())result[row.state]++;return result;}
 latest(rows,key){return rows.filter(x=>x.key===key).sort((a,b)=>b.revision-a.revision)[0]??null;}
 // Read and modify inside a synchronous SQLite transaction. Never reuse a pre-await snapshot.
 update(fn){if(!this.store)return;const run=()=>this.save(fn(this.rows()));if(typeof this.store.transaction==='function')this.store.transaction(run);else run();}
 async lookup(page,platform,step){
  const key=scope(page,platform,step);if(!key||!this.store||typeof page.getByLabel!=='function')return null;
  const row=this.latest(this.rows(),key);if(!row||row.state!=='qualified'||row.input!==step.input||row.kind!==step.kind)return null;
  try{const locator=page.getByLabel(row.label,{exact:true});
   const safeStep={kind:step.kind,input:step.input};
   const observed=await locateWithFormObserver(page,safeStep),identity=await identifyObservedElement(locator);
   if(identity&&observed&&await identifyObservedElement(observed.locator)===identity&&await verifyFieldIdentity(locator,safeStep)&&scope(page,platform,step)===key)return {locator,descriptor:{label:row.label},source:'shared_verified_field'};
  }catch{}
  this.update(rows=>{const current=this.latest(rows,key);if(!current||current.revision!==row.revision||current.label!==row.label||current.state!=='qualified')return rows;return rows.map(x=>x.key===key&&x.revision===row.revision?{...x,state:'quarantined'}:x);});return null;
 }
 async remember(page,platform,step,locator,value){
  const key=scope(page,platform,step);if(!key||!this.store||typeof page.getByLabel!=='function')return false;
  const verified=await identifyObservedElement(locator);
  const safeStep={kind:step.kind,input:step.input};
  if(!verified||!await verifyFieldIdentity(locator,safeStep)||!await verifyReplayResult(locator,safeStep,value))return false;
  const observed=await locateWithFormObserver(page,safeStep);
  if(!observed||await identifyObservedElement(observed.locator)!==verified)return false;
  for(const label of FIELD_MEMORY_LABELS[step.input]){
   const candidate=page.getByLabel(label,{exact:true});
   if(await identifyObservedElement(candidate)!==verified||!await verifyFieldIdentity(candidate,safeStep))continue;
   if(scope(page,platform,step)!==key)return false;
   this.update(rows=>{
    const current=this.latest(rows,key);
    if(current?.state==='qualified'&&current.label===label)return rows.map(x=>x.key===key&&x.revision===current.revision?{...x,verifiedAt:this.clock()}:x);
    const history=rows.filter(x=>x.key===key).sort((a,b)=>a.revision-b.revision).slice(-3).map(x=>x.state==='qualified'?{...x,state:'superseded'}:x);
    return [...rows.filter(x=>x.key!==key),...history,{key,input:step.input,kind:step.kind,label,verifiedAt:this.clock(),revision:(current?.revision??0)+1,state:'qualified'}];
   });
   return true;
  }
  return false;
 }
}
