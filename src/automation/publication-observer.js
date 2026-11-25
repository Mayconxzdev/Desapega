import {locateWithFormObserver,verifyFieldIdentity} from './form-observer.js';
import {locateWithTestingLibrary} from './semantic-library.js';
import {locateWithCdp} from './cdp-recovery.js';
import {identifyObservedElement,FIELD_MEMORY_LABELS} from './shared-field-memory.js';
import {getPlatform,isAllowedUrl} from '../platforms/registry.js';

function route(page,platform){
 try{const actual=new URL(page.url()),expected=new URL(getPlatform(platform).publishUrl),ap=actual.pathname.replace(/\/$/,''),ep=expected.pathname.replace(/\/$/,'');return ['olx','facebook'].includes(platform)&&isAllowedUrl(platform,actual.href)&&actual.origin===expected.origin&&(ap===ep||ap.startsWith(ep+'/'));}catch{return false;}
}
async function bounded(task,ms=2000){
 const controller=new AbortController();
 let timer;
 try{return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(null);},ms);})]);}
 catch{return null;}finally{clearTimeout(timer);controller.abort();}
}
// Only local read-only specialists, no screenshots, network AI, credentials,
// or browser mutations. Independently revalidate the bounded DOM candidate.
export async function observePublicationField(page,platform,step){
 if(!route(page,platform)||step?.critical||!Object.hasOwn(FIELD_MEMORY_LABELS,step?.input))return null;
 const start=page.url(),base=await locateWithFormObserver(page,step);
 if(!base)return null;
 const identity=await identifyObservedElement(base.locator);
 if(!identity)return null;
 let original;
 try{
  original=await base.locator.elementHandle({timeout:2000});
  if(!original)return null;
  const same=async locator=>{try{return await locator.evaluate((el,previous)=>el===previous&&el.isConnected,original,{timeout:2000});}catch{return false;}};
  if(!await same(base.locator))return null;
 const observations=await Promise.all([
  bounded(signal=>locateWithTestingLibrary(page,step,platform,{signal})),
  bounded(signal=>locateWithCdp(page,step,{signal}))
 ]);
 const contributors=['bounded_form_observer'];
 for(const candidate of observations){
  if(!candidate)continue;
  const observed=await identifyObservedElement(candidate.locator);
  if(!observed||!await verifyFieldIdentity(candidate.locator,step))continue;
  if(observed!==identity)throw Object.assign(Error('Observadores discordam sobre a identidade do campo.'),{code:'OBSERVATION_CONFLICT'});
  contributors.push(candidate.source);
 }
 const fresh=await locateWithFormObserver(page,step);
 if(page.url()!==start||!route(page,platform)||!fresh||await identifyObservedElement(fresh.locator)!==identity||!await verifyFieldIdentity(fresh.locator,step)||!await same(fresh.locator))return null;
 return {...fresh,contributors};
 }finally{await original?.dispose().catch(()=>{});}
}
