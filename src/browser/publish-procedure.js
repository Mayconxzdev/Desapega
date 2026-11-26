import { safeChooserDescriptor } from './upload-executor.js';
import fs from 'node:fs';
import path from 'node:path';
import {isAllowedUrl} from '../platforms/registry.js';

const commitLabel=/^(publicar(?: anúncio)?|postar|anunciar(?: grátis)?|enviar anúncio|publish(?: listing)?|post(?: listing)?)$/iu;
const forbidden=/(impulsion|turbin|destac|plano pago|checkout|pagamento|payment|senha|password|excluir|delete|comprar)/iu;
export function validatePublishProcedure({platform,skill,params,authorization,uploadsDir,discovered=false}){
 if(!['olx','facebook'].includes(platform)||skill?.platform!==platform||skill?.operation!=='publish'||!(skill?.status==='reviewed'||discovered===true&&skill?.status==='discovered')) return false;
 if(!authorization?.approved||!authorization?.validatedAdapter||!authorization?.complianceApproved||!authorization?.livePublishingEnabled||
    !Array.isArray(authorization.homologatedOperations)||!['publish','uploadPhotos'].every(x=>authorization.homologatedOperations.includes(x))) return false;
 const steps=skill.steps;
 if(!Array.isArray(steps)||!steps.length||steps.length>100) return false;
 const last=steps.at(-1);
 const label=String(last?.selector?.name||last?.selector?.label||'').trim();
 if(last?.kind!=='click'||last.critical!==true||!commitLabel.test(label)) return false;
 const required=new Set(['title','price','description','photos']);
 for(const [i,step] of steps.entries()){
   if(!step.url||!isAllowedUrl(platform,step.url)) return false;
   const s=step.selector||{};
   const words=[s.name,s.label,s.placeholder,s.css].filter(Boolean).join(' ');
   if(forbidden.test(words)) return false;
   if(step.chooserSelector&&(step.kind!=='upload'||!safeChooserDescriptor(step.chooserSelector)))return false;
   if(step.critical&&i!==steps.length-1) return false;
   if(step.kind==='click'&&i!==steps.length-1&&commitLabel.test(String(s.name||s.label||'').trim())) return false;
   if((step.kind==='fill'&&['title','price','description'].includes(step.input))||(step.kind==='upload'&&step.input==='photos')) required.delete(step.input);
 }
 return required.size===0&&validatePublishInputs(params,uploadsDir);
}
// Shared by discovery prelude and final commit; do not mutate an invalid draft.
export function validatePublishInputs(params,uploadsDir){
 if(!params?.title||!params.description||!Number.isFinite(Number(params.price))||!(Number(params.price)>0)||!Array.isArray(params.photos)||!params.photos.length||params.photos.length>20) return false;
 if(!uploadsDir) return false;
 const root=path.resolve(uploadsDir);
 return params.photos.every(f=>typeof f==='string'&&path.isAbsolute(f)&&path.dirname(path.resolve(f))===root&&/^[a-f0-9-]{36}\.(jpg|png|webp)$/i.test(path.basename(f))&&fs.existsSync(f)&&fs.lstatSync(f).isFile()&&!fs.lstatSync(f).isSymbolicLink());
}
export async function verifyCommitTarget(locator){
 if(await locator.count()!==1) return false;
 return locator.evaluate(el=>{
   const label=(el.getAttribute('aria-label')||el.innerText||el.value||'').trim();
   return /^(publicar(?: anúncio)?|postar|anunciar(?: grátis)?|enviar anúncio|publish(?: listing)?|post(?: listing)?)$/iu.test(label)
     && (el.tagName==='BUTTON'||el.getAttribute('role')==='button'||el.type==='submit')
     && !el.disabled && el.getAttribute('aria-disabled')!=='true';
 });
}
