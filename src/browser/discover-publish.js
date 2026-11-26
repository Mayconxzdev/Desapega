import {getPlatform,isAllowedUrl} from '../platforms/registry.js';
import {verifyFieldIdentity} from '../automation/form-observer.js';
import {observePublicationField} from '../automation/publication-observer.js';
import {verifyCommitTarget} from './publish-procedure.js';
import {verifyReplayResult,verifyReplayTarget,resolveExplicitOptionLabel} from './target-verifier.js';

export const PUBLISH_COMMIT_LABELS=Object.freeze(['Publicar','Publicar anúncio','Postar','Anunciar grátis','Enviar anúncio','Publish','Publish listing','Post listing']);
export const PUBLISH_NEXT_LABELS=Object.freeze(['Avançar','Continuar','Próximo','Next','Continue']);
export const PUBLISH_FIELD_SPECS=Object.freeze([['title','fill'],['price','fill'],['description','fill'],['photos','upload']].map(pair=>Object.freeze(pair)));
const ADDITIONAL_SELECTS=Object.freeze(['condition','brand','category']);
// Only explicit seller data and a unique enabled option on a native required select.
export async function exactOption(locator,value){
 return (await resolveExplicitOptionLabel(locator,value))!==null;
}
// No mutation, guessed data, paid options or multi-step navigation during discovery.
export async function discoverPublishProcedure(page,platform,params={}){
 if(!['olx','facebook'].includes(platform)||!isAllowedUrl(platform,page.url()))return null;
 const expected=new URL(getPlatform(platform).publishUrl),current=new URL(page.url());
 const cp=current.pathname.replace(/\/$/,''),ep=expected.pathname.replace(/\/$/,'');
 if(current.origin!==expected.origin||(cp!==ep&&!cp.startsWith(ep+'/')))return null;
 const steps=[],seen=new Set();
 for(const [input,kind] of PUBLISH_FIELD_SPECS){
  const step={kind,input,url:page.url()};
  const found=await observePublicationField(page,platform,step);
  if(!found||seen.has(found.descriptor.css)||!await verifyFieldIdentity(found.locator,step))return null;
  seen.add(found.descriptor.css);steps.push({...step,selector:found.descriptor});
 }
 for(const input of ADDITIONAL_SELECTS){
  const step={kind:'select',input,url:page.url()},found=await observePublicationField(page,platform,step);
  if(!found)continue;
  const required=await found.locator.evaluate(el=>el.required||el.getAttribute('aria-required')==='true');
  if(!required)continue;
  if(seen.has(found.descriptor.css)||!await verifyFieldIdentity(found.locator,step)||!await exactOption(found.locator,params[input]))return null;
  seen.add(found.descriptor.css);steps.push({...step,selector:found.descriptor});
 }
 let button=null;
 for(const name of PUBLISH_COMMIT_LABELS){
  const loc=page.getByRole('button',{name,exact:true});
  const count=await loc.count();if(count>1)return null;
  if(count===1){if(button||!await loc.isVisible()||!await verifyCommitTarget(loc))return null;button={kind:'click',critical:true,selector:{role:'button',name},url:page.url()};}
 }
 if(!button)return null;
 // Required extra fields must be explicitly handled by a validated procedure.
 const unknown=await hasUnknownRequiredFields(page,[...seen]);
 if(unknown)return null;
 return {platform,operation:'publish',status:'discovered',steps:[...steps,button]};
}
export function isDiscoveredProcedure(skill){
 if(skill?.status!=='discovered'||!Array.isArray(skill.steps)||skill.steps.length<5||skill.steps.length>8)return false;
 const fields=skill.steps.slice(0,-1),last=skill.steps.at(-1),extra=fields.slice(4);
 return PUBLISH_FIELD_SPECS.every(([input,kind],i)=>fields[i]?.kind===kind&&fields[i]?.input===input)&&extra.every((s,i)=>s.kind==='select'&&ADDITIONAL_SELECTS.includes(s.input)&&(i===0||ADDITIONAL_SELECTS.indexOf(s.input)>ADDITIONAL_SELECTS.indexOf(extra[i-1].input)))&&fields.every(s=>!s.critical&&typeof s.selector?.css==='string')&&new Set(fields.map(s=>s.selector.css)).size===fields.length&&last?.kind==='click'&&last.critical===true&&last.selector?.role==='button'&&PUBLISH_COMMIT_LABELS.includes(last.selector.name);
}

export async function verifyDiscoveredValues(page,platform,skill,params){
 if(!isDiscoveredProcedure(skill))return false;
 const fresh=await discoverPublishProcedure(page,platform,params);
 if(!fresh||JSON.stringify(fresh.steps)!==JSON.stringify(skill.steps))return false;
 for(const step of skill.steps.slice(0,-1)){
  const locator=page.locator(step.selector.css);
  if(!await verifyReplayTarget(locator,step)||!await verifyReplayResult(locator,step,params[step.input]))return false;
 }
 return true;
}

export async function hasUnknownRequiredFields(page,selectors){
 return await page.locator('input[required],select[required],textarea[required],[aria-required="true"]').evaluateAll((els,selectors)=>els.some(el=>{
  if(el.disabled||el.type==='hidden'||!el.getClientRects().length)return false;
  return !selectors.some(css=>{try{return el.matches(css);}catch{return false;}});
 }),selectors);
}

/**
 * Aguarda brevemente a hidratação de formulários SPA (ex.: Facebook Marketplace React)
 * e diagnostica exatamente quais campos/botões foram encontrados ou faltaram.
 */
export async function waitAndDiagnosePublishForm(page, platform, params = {}) {
 if (typeof page?.locator === 'function') {
  try {
   await page.locator('input,textarea,select,[role="combobox"],[contenteditable="true"]').first().waitFor({ state: 'attached', timeout: 8000 });
  } catch {
   // Prossegue para diagnóstico mesmo se nenhum campo aparecer dentro do tempo.
  }
 }
 const found = [];
 const missing = [];
 const seen = new Set();
 for (const [input, kind] of PUBLISH_FIELD_SPECS) {
  const step = { kind, input, url: page?.url?.() || '' };
  const obs = await observePublicationField(page, platform, step).catch(() => null);
  if (obs && !seen.has(obs.descriptor.css) && await verifyFieldIdentity(obs.locator, step).catch(() => false)) {
   seen.add(obs.descriptor.css);
   found.push(input);
  } else {
   missing.push(input);
  }
 }
 let commitButton = null;
 for (const name of PUBLISH_COMMIT_LABELS) {
  const count = await page.getByRole('button', { name, exact: true }).count().catch(() => 0);
  if (count === 1) { commitButton = name; break; }
 }
 let nextButton = null;
 for (const name of PUBLISH_NEXT_LABELS) {
  const count = await page.getByRole('button', { name, exact: true }).count().catch(() => 0);
  if (count === 1) { nextButton = name; break; }
 }
 const unknownRequired = await hasUnknownRequiredFields(page, [...seen]).catch(() => false);
 return {
  url: page?.url?.() || '',
  found,
  missing,
  commitButton,
  nextButton,
  unknownRequired,
  providedSelects: ADDITIONAL_SELECTS.filter((k) => Boolean(params?.[k])),
 };
}
