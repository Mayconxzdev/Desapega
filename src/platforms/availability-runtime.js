import {getPlatform} from './registry.js';
import {listingIdentity,listingStatus,cardMatchesProduct} from './listing-evidence.js';
import {detectSecurityChallenge} from '../automation/router.js';
const controls={
 active:['Reativar','Ativar','Disponível','Mark as available','Relist','Publicar','Concluir publicação','Concluir anúncio'],
 paused:['Pausar','Desativar','Pause','Deactivate'],
 sold:['Marcar como vendido','Mark as sold']
};
const states={active:/^(ativo|active|disponível|disponivel|em estoque|publicado)$/i,paused:/^(pausado|paused|inativo|inactive|desativado)$/i,sold:/^(vendido|sold)$/i};
const cardSelector='[data-ad-id],[data-listing-id],[data-testid="listing-item"],[data-testid="marketplace-listing-item"],.olx-ad-card';
const assisted=reason=>({status:'assisted_required',verified:false,reason});
async function findCard(page,platform,url){
 const target=listingIdentity(platform,url);
 if(!target)return null;
 const cards=page.locator(cardSelector);
 const matches=await cards.evaluateAll((els,expected)=>els.flatMap(e=>{
  const found=[...e.querySelectorAll('a[href]')].find(a=>{try{const u=new URL(a.href);return u.origin+u.pathname.replace(/\/$/,'')===expected;}catch{return false;}});
  const raw=found?.getAttribute('href');
  return raw?[CSS.escape(raw)]:[];
 }),target.url);
 if(matches.length!==1)return null;
 // Bind by observed identity, never by the current position of a card.
 const scoped=cards.filter({has:page.locator('a[href='+matches[0]+']')});
 return await scoped.count()===1?scoped:null;
}
async function statusOf(card){
 return (await card.getAttribute('data-status'))||(await card.locator('[data-testid="listing-status"],[data-testid="ad-status"]').count()===1?await card.locator('[data-testid="listing-status"],[data-testid="ad-status"]').innerText():'');
}
export async function updateVerifiedAvailability({page,platform,listingUrl,listingId,availability,beforeCommit,expectedTitle=null,expectedPriceCents=null,requireExistingDraft=false}){
 if(!states[availability]||!listingIdentity(platform,listingUrl)||typeof beforeCommit!=='function')return assisted('Identidade do anúncio ou operação inválida.');
 const expected=new URL(getPlatform(platform).sellingUrl),actual=new URL(page.url());
 if(actual.origin!==expected.origin||actual.pathname!==expected.pathname||(await detectSecurityChallenge(page)).detected)return assisted('Área de vendas não confirmada.');
 const card=await findCard(page,platform,listingUrl);
 if(!card)return assisted('Anúncio não localizado de forma única.');
 const initialStatus=await statusOf(card);
 const observedStatus=listingStatus(initialStatus);
 if(requireExistingDraft&&observedStatus!=='draft'&&observedStatus!=='active')return assisted('O anúncio mudou de estado desde a verificação do rascunho.');
 if(!requireExistingDraft&&states[availability].test(initialStatus.trim()))return {status:'availability_updated',verified:true,listingId,availability,deduplicated:true};
 const promotingDraft=availability==='active'&&observedStatus==='draft';
 if(promotingDraft||requireExistingDraft){
  // A post-commit draft can only be reactivated under a separate durable
  // availability intent. Confirm the exact existing ID, title and public price
  // before the new publish action; do not match by a title alone.
  if(!expectedTitle||!Number.isSafeInteger(expectedPriceCents)||!cardMatchesProduct({title:expectedTitle,text:await card.innerText()},
     {title:expectedTitle,priceCents:expectedPriceCents}))return assisted('Rascunho sem identidade e preço comprovados.');
  const displayedTitle=await card.locator('[data-testid="listing-title"],[data-testid="ad-title"],h2,h3').first().innerText().catch(()=>null);
  if(displayedTitle?.trim()!==expectedTitle.trim())return assisted('Título do rascunho não corresponde ao produto.');
 }
 if(states[availability].test(initialStatus.trim()))return {status:'availability_updated',verified:true,listingId,availability,deduplicated:true};
 const candidates=[];
 for(const name of controls[availability]){
  const button=card.getByRole('button',{name,exact:true});
  if(await button.count()===1&&await button.isVisible()&&await button.isEnabled())candidates.push(button);
 }
 if(candidates.length!==1)return assisted('Ação de disponibilidade não localizada de forma única.');
 await beforeCommit();
 // The page may have changed while the durable intent was recorded.
 const current=new URL(page.url());
 if(current.origin!==expected.origin||current.pathname!==expected.pathname||(await detectSecurityChallenge(page)).detected)return {status:'awaiting_verification',verified:false,reason:'Área de vendas mudou antes da ação.'};
 const currentCard=await findCard(page,platform,listingUrl);
 if(!currentCard)return {status:'awaiting_verification',verified:false,reason:'Identidade do anúncio mudou antes da ação.'};
 const currentButtons=[];
 for(const name of controls[availability]){
  const button=currentCard.getByRole('button',{name,exact:true});
  if(await button.count()===1&&await button.isVisible()&&await button.isEnabled())currentButtons.push(button);
 }
 if(currentButtons.length!==1)return {status:'awaiting_verification',verified:false,reason:'Ação de disponibilidade mudou antes do clique.'};
 if(promotingDraft){
  if(listingStatus(await statusOf(currentCard))!=='draft')return {status:'awaiting_verification',verified:false,reason:'Estado do rascunho mudou antes do clique.'};
  const displayedTitle=await currentCard.locator('[data-testid="listing-title"],[data-testid="ad-title"],h2,h3').first().innerText().catch(()=>null);
  if(displayedTitle?.trim()!==expectedTitle.trim()||!cardMatchesProduct({title:displayedTitle,text:await currentCard.innerText()},
    {title:expectedTitle,priceCents:expectedPriceCents}))return {status:'awaiting_verification',verified:false,reason:'Dados do rascunho mudaram antes do clique.'};
 }
 if(!states[availability].test((await statusOf(currentCard)).trim()))await currentButtons[0].click({timeout:10000});
 // A fresh GET is a read-only verification; reloading a POST response can resubmit the mutation.
 if((await detectSecurityChallenge(page)).detected)return {status:'awaiting_verification',verified:false,reason:'Verificação de segurança após ação.'};
 await page.goto(expected.href,{waitUntil:'domcontentloaded',timeout:30000});
 const {verified}=await inspectVerifiedAvailability({page,platform,listingUrl,availability,
   expectedTitle:requireExistingDraft?expectedTitle:null,expectedPriceCents:requireExistingDraft?expectedPriceCents:null});
 return {status:verified?'availability_updated':'awaiting_verification',verified,listingId,availability};
}

/** Read-only confirmation: lack of a card is not proof of absence. */
export async function inspectVerifiedAvailability({page,platform,listingUrl,availability,expectedTitle=null,expectedPriceCents=null}){
 if(!states[availability]||!listingIdentity(platform,listingUrl))return {verified:false};
 const expected=new URL(getPlatform(platform).sellingUrl),actual=new URL(page.url());
 if(actual.origin!==expected.origin||actual.pathname.replace(/\/$/,'')!==expected.pathname.replace(/\/$/,'')||(await detectSecurityChallenge(page)).detected)return {verified:false};
 const card=await findCard(page,platform,listingUrl);
 if(!card||!states[availability].test((await statusOf(card)).trim()))return {verified:false};
 if(expectedTitle!==null){
  const displayedTitle=await card.locator('[data-testid="listing-title"],[data-testid="ad-title"],h2,h3').first().innerText().catch(()=>null);
  if(displayedTitle?.trim()!==expectedTitle.trim()||!cardMatchesProduct({title:displayedTitle,text:await card.innerText()},
    {title:expectedTitle,priceCents:expectedPriceCents}))return {verified:false};
 }
 return {verified:true};
}
