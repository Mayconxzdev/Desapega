import {getPlatform,isAllowedUrl} from '../platforms/registry.js';
import {listingIdentity} from '../platforms/listing-evidence.js';
import {verifyFieldIdentity} from '../automation/form-observer.js';
import {observePublicationField} from '../automation/publication-observer.js';
import {identifyObservedElement,FIELD_MEMORY_LABELS} from '../automation/shared-field-memory.js';
import {verifyCommitTarget} from './publish-procedure.js';
import {isDiscoveredProcedure,hasUnknownRequiredFields,exactOption,PUBLISH_FIELD_SPECS,PUBLISH_COMMIT_LABELS,PUBLISH_NEXT_LABELS} from './discover-publish.js';

const KEY='automation.publish-procedures.v1',TTL=30*86400000;
const fields=PUBLISH_FIELD_SPECS.map(([input,kind])=>[input,kind,FIELD_MEMORY_LABELS[input]]);
const extras=['condition','brand','category'];
const nextLabels=PUBLISH_NEXT_LABELS;
const preludeStages=p=>Array.isArray(p?.stages)?p.stages:p?.fieldLabel?[{input:'category',fieldLabel:p.fieldLabel,nextLabel:p.nextLabel}]:[];
const validPrelude=p=>{const stages=preludeStages(p);return stages.length>=1&&stages.length<=3&&stages[0]?.input==='category'&&new Set(stages.map(s=>s?.input)).size===stages.length&&stages.every(s=>extras.includes(s?.input)&&FIELD_MEMORY_LABELS[s.input].includes(s.fieldLabel)&&(s.nextLabel===null||nextLabels.includes(s.nextLabel)));};
const cleanPrelude=p=>({stages:preludeStages(p).map(({input,fieldLabel,nextLabel})=>({input,fieldLabel,nextLabel}))});
const samePrelude=(a,b)=>validPrelude(a)&&validPrelude(b)&&JSON.stringify(cleanPrelude(a))===JSON.stringify(cleanPrelude(b));
const commits=PUBLISH_COMMIT_LABELS;
const validPlatform=p=>p==='olx'||p==='facebook';
function correctPage(page,p){
 try{const u=new URL(page.url()),v=new URL(getPlatform(p).publishUrl),up=u.pathname.replace(/\/$/,''),vp=v.pathname.replace(/\/$/,'');return validPlatform(p)&&isAllowedUrl(p,u.href)&&u.origin===v.origin&&(up===vp||up.startsWith(vp+'/'));}catch{return false;}
}
function validIR(ir,mode){
 if(!ir||ir.operation!=='publish'||!validPlatform(ir.platform)||!Array.isArray(ir.fields)||ir.fields.length<4||ir.fields.length>7||!commits.includes(ir.commitLabel))return false;
 if(!fields.every(([input,kind,labels],i)=>ir.fields[i]?.input===input&&ir.fields[i]?.kind===kind&&labels.includes(ir.fields[i]?.label)))return false;
 const optional=ir.fields.slice(4);
 if(!optional.every((f,i)=>f?.kind==='select'&&extras.includes(f.input)&&FIELD_MEMORY_LABELS[f.input].includes(f.label)&&(i===0||extras.indexOf(f.input)>extras.indexOf(optional[i-1].input))))return false;
 if(mode==='wizard')return ir.schemaVersion===2&&validPrelude(ir.prelude)&&preludeStages(ir.prelude).every(s=>optional.some(f=>f.input===s.input));
 return !ir.prelude&&ir.schemaVersion===(optional.length?2:1);
}
function cleanIR(ir){return {schemaVersion:ir.schemaVersion,operation:'publish',platform:ir.platform,fields:ir.fields.map(({input,kind,label})=>({input,kind,label})),commitLabel:ir.commitLabel,...(ir.prelude?{prelude:cleanPrelude(ir.prelude)}:{})};}
export class PublishProcedureMemory{
 constructor(store,{clock=Date.now,mode='simple'}={}){if(!['simple','wizard'].includes(mode))throw Error('Invalid procedure scope');this.store=store;this.clock=clock;this.mode=mode;this.key=mode==='wizard'?'automation.publish-wizards.v2':KEY;}
 rows(){const rows=this.store?.getSetting(this.key,[]);return Array.isArray(rows)?rows.filter(r=>validIR(r,this.mode)&&['qualified','quarantined','superseded'].includes(r.state)&&Number.isSafeInteger(r.revision)&&r.revision>0&&Number.isFinite(r.verifiedAt)&&r.verifiedAt<=this.clock()&&this.clock()-r.verifiedAt<TTL).map(r=>({...cleanIR(r),revision:r.revision,state:r.state,verifiedAt:r.verifiedAt,...(r.state==='quarantined'&&r.quarantineReason==='revalidation_failed'?{quarantineReason:r.quarantineReason}:{})})).slice(-8):[];}
 latest(rows,p){return rows.filter(r=>r.platform===p).sort((a,b)=>b.revision-a.revision)[0]??null;}
 update(fn){if(!this.store)return;this.store.transaction(()=>this.store.setSetting(this.key,fn(this.rows()).slice(-8)));}
 async capture(page,platform,skill,prelude=null){
  if(!this.store||!correctPage(page,platform)||!isDiscoveredProcedure(skill)||skill.platform!==platform)return null;
  const result=[];
  const specs=skill.steps.slice(0,-1).map(({input,kind})=>[input,kind,FIELD_MEMORY_LABELS[input]]);
  for(const [i,[input,kind,labels]] of specs.entries()){
   const target=page.locator(skill.steps[i].selector.css),id=await identifyObservedElement(target);
   if(!id||!await verifyFieldIdentity(target,{input,kind}))return null;
   let label=null;
   for(const text of labels){if(await identifyObservedElement(page.getByLabel(text,{exact:true}))===id){label=text;break;}}
   if(!label)return null;
   result.push({input,kind,label});
  }
  const ir={schemaVersion:result.length>4||prelude?2:1,operation:'publish',platform,fields:result,commitLabel:skill.steps.at(-1).selector.name,...(prelude?{prelude}:{})};
  return validIR(ir,this.mode)&&correctPage(page,platform)?cleanIR(ir):null;
 }
 async lookup(page,platform,params={},prelude=null){
  if(!this.store||!correctPage(page,platform))return null;
  const row=this.latest(this.rows(),platform);
  if(!row)return null;
  // Missing seller data is not structural drift.
  if(row.fields.some(f=>f.kind==='select'&&typeof params[f.input]!=='string'))return null;
  if(row.state==='qualified'){
   let skill=null;
   try{skill=await this.compile(page,platform,row,params,prelude);}catch{}
   const current=this.latest(this.rows(),platform);
   if(current?.revision!==row.revision||current.state!=='qualified')return null;
   if(skill)return skill;
   this.update(rows=>{const latest=this.latest(rows,platform);return latest?.revision===row.revision&&latest.state==='qualified'?rows.map(r=>r.platform===platform&&r.revision===row.revision?{...r,state:'quarantined',quarantineReason:'revalidation_failed'}:r):rows;});
  }
  // Historical revisions were qualified by verified effects. A past structural
  // revalidation failure is eligible only after a newer revision and a fresh full
  // compilation. Unknown quarantine reasons stay excluded; promotion needs evidence.
  const history=this.rows(),latest=this.latest(history,platform);
  if(latest?.revision!==row.revision||latest.state!=='quarantined')return null;
  for(const prior of history.filter(r=>r.platform===platform&&(r.state==='superseded'||r.state==='quarantined'&&r.quarantineReason==='revalidation_failed')&&r.revision<row.revision).sort((a,b)=>b.revision-a.revision)){
   let skill=null;
   try{skill=await this.compile(page,platform,prior,params,prelude);}catch{}
   const fresh=this.rows(),head=this.latest(fresh,platform);
   if(head?.revision!==row.revision||head.state!=='quarantined')return null;
   if(skill&&fresh.some(r=>r.platform===platform&&r.revision===prior.revision&&r.state===prior.state&&r.quarantineReason===prior.quarantineReason))return {...skill,rollbackRevision:prior.revision};
  }
  return null;
 }
 async compile(page,platform,ir,params={},prelude=null){
  if(!validIR(ir,this.mode)||ir.platform!==platform||!correctPage(page,platform)||(this.mode==='wizard'&&!samePrelude(ir.prelude,prelude)))return null;
  const url=page.url(),steps=[],seen=new Set();
  for(const {input,kind,label} of ir.fields){
   const step={kind,input,url},exact=page.getByLabel(label,{exact:true}),id=await identifyObservedElement(exact);
   const observed=await observePublicationField(page,platform,step);
   if(!id||!observed||await identifyObservedElement(observed.locator)!==id||!await verifyFieldIdentity(exact,step)||seen.has(observed.descriptor.css))return null;
   if(kind==='select'&&(!await exact.evaluate(el=>el.required||el.getAttribute('aria-required')==='true')||!await exactOption(exact,params[input])))return null;
   seen.add(observed.descriptor.css);steps.push({...step,selector:observed.descriptor});
  }
  // Do not infer commit by stored selector; resolve and independently verify all allowed labels.
  let button=null;
  for(const name of commits){const loc=page.getByRole('button',{name,exact:true}),count=await loc.count();
   if(count>1)return null;
   if(count===1){if(button||name!==ir.commitLabel||!await loc.isVisible()||!await verifyCommitTarget(loc))return null;button={kind:'click',critical:true,selector:{role:'button',name},url};}
  }
  if(!button||await hasUnknownRequiredFields(page,[...seen])||page.url()!==url||!correctPage(page,platform))return null;
  return {platform,operation:'publish',status:'discovered',steps:[...steps,button]};
 }
 remember(ir,evidence){
  if(!this.store||!validIR(ir,this.mode)||evidence?.verified!==true||!evidence.listingId||!evidence.listingUrl)return false;
  const identity=listingIdentity(ir.platform,evidence.listingUrl);if(!identity||identity.id!==String(evidence.listingId))return false;
  const safe=cleanIR(ir);
  this.update(rows=>{
   const current=this.latest(rows,safe.platform);
   if(current?.state==='qualified'&&JSON.stringify(cleanIR(current))===JSON.stringify(safe))return rows.map(r=>r.platform===safe.platform&&r.revision===current.revision?{...r,verifiedAt:this.clock()}:r);
   const history=rows.filter(r=>r.platform===safe.platform).slice(-3).map(r=>r.state==='qualified'?{...r,state:'superseded'}:r);
   return [...rows.filter(r=>r.platform!==safe.platform),...history,{...safe,state:'qualified',revision:(current?.revision??0)+1,verifiedAt:this.clock()}];
  });
  return true;
 }
}
