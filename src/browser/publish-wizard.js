import {getPlatform,isAllowedUrl} from '../platforms/registry.js';
import {verifyFieldIdentity} from '../automation/form-observer.js';
import {observePublicationField} from '../automation/publication-observer.js';
import {identifyObservedElement,FIELD_MEMORY_LABELS} from '../automation/shared-field-memory.js';
import {detectSecurityChallenge} from '../automation/router.js';
import {discoverPublishProcedure,hasUnknownRequiredFields,PUBLISH_COMMIT_LABELS,PUBLISH_NEXT_LABELS} from './discover-publish.js';
import {verifyReplayTarget,verifyReplayResult,resolveExplicitOptionLabel,applyExplicitSelect} from './target-verifier.js';

const SELECTS=Object.freeze(['category','condition','brand']);
function onPublishRoute(page,platform){
 try{const a=new URL(page.url()),b=new URL(getPlatform(platform).publishUrl),ap=a.pathname.replace(/\/$/,''),bp=b.pathname.replace(/\/$/,'');return ['olx','facebook'].includes(platform)&&isAllowedUrl(platform,a.href)&&a.origin===b.origin&&(ap===bp||ap.startsWith(bp+'/'));}catch{return false;}
}
async function prelude(page,platform,params){
 if(!onPublishRoute(page,platform)||(await detectSecurityChallenge(page)).detected)return null;
 const url=page.url();
 const candidates=[];
 for(const input of SELECTS){
  const step={kind:'select',input,url},field=await observePublicationField(page,platform,step);
  if(field)candidates.push({step,field});
 }
 if(candidates.length!==1)return null;
 const {step,field}=candidates[0],input=step.input;
 const option=await resolveExplicitOptionLabel(field.locator,params[input]);
 if(!option||!await verifyFieldIdentity(field.locator,step)||!await field.locator.evaluate(el=>el.required||el.getAttribute('aria-required')==='true'))return null;
 if(await hasUnknownRequiredFields(page,[field.descriptor.css]))return null;
 // A prelude is not a partial publication form: no other visible editable input or upload.
 if(await page.locator('input,textarea,select,[contenteditable="true"],[role="combobox"],[aria-haspopup="listbox"]').evaluateAll((els,css)=>els.some(el=>!el.matches(css)&&!el.disabled&&el.type!=='hidden'&&(el.type==='file'||el.getClientRects().length)),field.descriptor.css))return null;
 for(const name of PUBLISH_COMMIT_LABELS)if(await page.getByRole('button',{name,exact:true}).count())return null;
 let next=null;
 for(const name of PUBLISH_NEXT_LABELS){
  const loc=page.getByRole('button',{name,exact:true}),count=await loc.count();
  if(count>1)return null;if(!count)continue;
  if(next||!await loc.isVisible()||!await loc.isEnabled()||!await verifyReplayTarget(loc,{kind:'click'})||!await loc.evaluate((el,name)=>el.tagName==='BUTTON'&&el.getAttribute('type')?.toLowerCase()==='button'&&el.innerText.trim()===name&&(!el.getAttribute('aria-label')||el.getAttribute('aria-label')===name)&&!el.hasAttribute('formaction')&&!el.hasAttribute('formtarget')&&!el.closest('[inert],[aria-hidden="true"]'),name))return null;
  next={name,locator:loc};
 }
 const identity=await identifyObservedElement(field.locator);let fieldLabel=null;
 for(const label of FIELD_MEMORY_LABELS[input]){
  if(identity&&(await identifyObservedElement(page.getByLabel(label,{exact:true}))===identity||await identifyObservedElement(page.getByRole('combobox',{name:label,exact:true}))===identity)){fieldLabel=label;break;}
 }
 return fieldLabel&&page.url()===url?{url,step,field,option,next,descriptor:{input,fieldLabel,nextLabel:next?.name??null}}:null;
}
async function readback(page,skill,params,stages){
 for(const {input} of stages){
  const step=skill.steps.find(s=>s.kind==='select'&&s.input===input);
  if(!step||!await verifyReplayResult(page.locator(step.selector.css),step,params[input]))return false;
 }
 return true;
}

// Bounded category-first wizard: at most one stage per explicit field; a native
// non-submit continuation or a conditional DOM change, followed by full readback.
// Never navigate to a guessed route or retry a transition after an uncertain result.
export async function advanceCategoryPrelude(page,platform,params,{authorized,compileFinal}={}){
 if(typeof authorized!=='function'||!authorized())return null;
 let current=await prelude(page,platform,params);
 if(current?.step.input!=='category')return null;
 const stages=[],seen=new Set();
 for(let n=0;n<SELECTS.length;n++){
  if(!current||seen.has(current.step.input)||!authorized())return null;
  const first=current,input=first.step.input;
  seen.add(input);
  await applyExplicitSelect(page,first.field.locator,first.option);
  if(!onPublishRoute(page,platform)||(await detectSecurityChallenge(page)).detected||!authorized())return null;
  const after=await prelude(page,platform,params);
  let clicked=false;
  if(after?.step.input===input&&after.url===first.url&&JSON.stringify(after.descriptor)===JSON.stringify(first.descriptor)&&after.field.descriptor.css===first.field.descriptor.css){
   if(!await verifyReplayResult(after.field.locator,after.step,params[input]))return null;
   if(after.next){if(!authorized())return null;await after.next.locator.click({timeout:5000});clicked=true;}
  }else if(after?.step.input===input)return null; // repeated or changed identity
  stages.push({...first.descriptor,nextLabel:clicked?first.descriptor.nextLabel:null});
  current=null;
  const deadline=Date.now()+3000;
  do{
   if(!onPublishRoute(page,platform)||(await detectSecurityChallenge(page)).detected||!authorized())return null;
   const discovered=await discoverPublishProcedure(page,platform,params);
   if(discovered){
    if(!await readback(page,discovered,params,stages))return null;
    const descriptor={stages};
    const learned=typeof compileFinal==='function'?await compileFinal(descriptor):null;
    const skill=learned??discovered;
    if(!await readback(page,skill,params,stages)||!authorized())return null;
    return {skill,prelude:descriptor,source:learned?(learned.rollbackRevision?'learned-wizard-rollback':'learned-wizard'):'discovered-wizard'};
   }
   const next=await prelude(page,platform,params);
   if(next){
    if(seen.has(next.step.input)){if(clicked||next.url!==first.url)return null;}
    else{current=next;break;}
   }
   await new Promise(r=>setTimeout(r,100));
  }while(Date.now()<deadline);
 }
 return null;
}
