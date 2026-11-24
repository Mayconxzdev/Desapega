import {getPlatform} from './registry.js';
import {listingIdentity} from './listing-evidence.js';
import {detectSecurityChallenge} from '../automation/router.js';
const controls={
 active:['Reativar','Ativar','Disponível','Mark as available','Relist'],
 paused:['Pausar','Desativar','Pause','Deactivate'],
 sold:['Marcar como vendido','Mark as sold']
};
const states={active:/^(ativo|active|disponível|disponivel)$/i,paused:/^(pausado|paused|inativo|inactive|desativado)$/i,sold:/^(vendido|sold)$/i};
const cardSelector='[data-ad-id],[data-listing-id],[data-testid="listing-item"],[data-testid="marketplace-listing-item"],.olx-ad-card';
const assisted=reason=>({status:'assisted_required',verified:false,reason});
async function findCard(page,platform,url){
 const target=listingIdentity(platform,url);
 if(!target)return null;
 const cards=page.locator(cardSelector);
 const matches=await cards.evaluateAll((els,expected)=>els.flatMap((e,i)=>{
  const found=[...e.querySelectorAll('a[href]')].some(a=>{try{const u=new URL(a.href);return u.origin+u.pathname.replace(/\/$/,'')===expected;}catch{return false;}});
  return found?[i]:[];
 }),target.url);
 return matches.length===1?cards.nth(matches[0]):null;
}
async function statusOf(card){
 return (await card.getAttribute('data-status'))||(await card.locator('[data-testid="listing-status"],[data-testid="ad-status"]').count()===1?await card.locator('[data-testid="listing-status"],[data-testid="ad-status"]').innerText():'');
}
export async function updateVerifiedAvailability({page,platform,listingUrl,listingId,availability,beforeCommit}){
 if(!states[availability]||!listingIdentity(platform,listingUrl)||typeof beforeCommit!=='function')return assisted('Identidade do anúncio ou operação inválida.');
 const expected=new URL(getPlatform(platform).sellingUrl),actual=new URL(page.url());
 if(actual.origin!==expected.origin||actual.pathname!==expected.pathname||(await detectSecurityChallenge(page)).detected)return assisted('Área de vendas não confirmada.');
 const card=await findCard(page,platform,listingUrl);
 if(!card)return assisted('Anúncio não localizado de forma única.');
 if(states[availability].test((await statusOf(card)).trim()))return {status:'availability_updated',verified:true,listingId,availability,deduplicated:true};
 const candidates=[];
 for(const name of controls[availability]){
  const button=card.getByRole('button',{name,exact:true});
  if(await button.count()===1&&await button.isVisible()&&await button.isEnabled())candidates.push(button);
 }
 if(candidates.length!==1)return assisted('Ação de disponibilidade não localizada de forma única.');
 await beforeCommit();
 await candidates[0].click({timeout:10000});
 await page.reload({waitUntil:'domcontentloaded',timeout:30000});
 if((await detectSecurityChallenge(page)).detected)return {status:'awaiting_verification',verified:false,reason:'Verificação de segurança após ação.'};
 const confirmed=await findCard(page,platform,listingUrl);
 const verified=!!confirmed&&states[availability].test((await statusOf(confirmed)).trim());
 return {status:verified?'availability_updated':'awaiting_verification',verified,listingId,availability};
}

/** Read-only confirmation: lack of a card is not proof of absence. */
export async function inspectVerifiedAvailability({page,platform,listingUrl,availability}){
 if(!states[availability]||!listingIdentity(platform,listingUrl))return {verified:false};
 const expected=new URL(getPlatform(platform).sellingUrl),actual=new URL(page.url());
 if(actual.origin!==expected.origin||actual.pathname.replace(/\/$/,'')!==expected.pathname.replace(/\/$/,'')||(await detectSecurityChallenge(page)).detected)return {verified:false};
 const card=await findCard(page,platform,listingUrl);
 return {verified:!!card&&states[availability].test((await statusOf(card)).trim())};
}
