import {getPlatform,isAllowedUrl} from './registry.js';
import {listingIdentity} from './listing-evidence.js';
import {detectSecurityChallenge} from '../automation/router.js';
const validMessageId=/^[a-zA-Z0-9_.:@/-]{4,160}$/;
const block=reason=>({status:'assisted_required',reason,verified:false});
export function conversationUrl(platform,raw){
 try{
  const u=new URL(raw,getPlatform(platform).homepage);
  if(!isAllowedUrl(platform,u.href)||u.search||u.hash)return null;
  const permitted=platform==='facebook'?u.hostname==='www.facebook.com'&&/^\/(?:marketplace|messages)\/t\/[a-zA-Z0-9_.-]{5,100}\/?$/.test(u.pathname):
    platform==='olx'&&['www.olx.com.br','chat.olx.com.br'].includes(u.hostname)&&/^\/(?:chat\/(?:conversa\/)?|conversations?\/)[a-zA-Z0-9_.-]{5,150}\/?$/.test(u.pathname);
  return permitted?u.origin+u.pathname.replace(/\/$/,''):null;
 }catch{return null;}
}
async function openThread(page,platform,url){
 if(!conversationUrl(platform,url))return null;
 await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
 if(conversationUrl(platform,page.url())!==url||(await detectSecurityChallenge(page)).detected)return null;
 return readThread(page,platform,url);
}
export async function readThread(page,platform,url){
 if(conversationUrl(platform,page.url())!==url)return null;
 const raw=await page.evaluate(()=>{
  const links=[...document.querySelectorAll('a[href]')].map(a=>a.href);
  const messages=[...document.querySelectorAll('[data-message-id]')].slice(-30).map(e=>({
    id:e.getAttribute('data-message-id'),sender:(e.getAttribute('data-sender')||e.getAttribute('data-direction')||'').toLowerCase(),
    text:String(e.innerText||'').trim().slice(0,2500)
  }));
  return {links,messages};
 });
 const listings=[...new Set(raw.links.map(h=>listingIdentity(platform,h)?.url).filter(Boolean))];
 if(listings.length!==1||!raw.messages.length)return null;
 const seen=new Set(),messages=[];
 for(const m of raw.messages){
  const sender={buyer:'buyer',incoming:'buyer',seller:'seller',outgoing:'seller'}[m.sender];
  if(!sender||!validMessageId.test(m.id||'')||!m.text||seen.has(m.id))return null;
  seen.add(m.id);messages.push({...m,sender});
 }
 return {url,listingUrl:listings[0],messages};
}
export async function readSellerInbox({page,platform,listings,limit=10}){
 const home=new URL(getPlatform(platform).inboxUrl),actual=new URL(page.url());
 if(actual.hostname!==home.hostname||actual.pathname.replace(/\/$/,'')!==home.pathname.replace(/\/$/,'')||(await detectSecurityChallenge(page)).detected)return block('Caixa de entrada não confirmada.');
 const urls=await page.locator('a[href]').evaluateAll(els=>els.map(e=>e.href));
 const threads=[...new Set(urls.map(u=>conversationUrl(platform,u)).filter(Boolean))].slice(0,Math.min(limit,20));
 if(!threads.length)return block('Nenhum identificador estável de conversa encontrado.');
 const out=[];let verifiedThreads=0;
 for(const url of threads){
  const detail=await openThread(page,platform,url);
  if(!detail){if((await detectSecurityChallenge(page)).detected)return block('Verificação de segurança durante leitura.');continue;}
  const linked=listings.filter(l=>l.platform===platform&&l.status==='published'&&listingIdentity(platform,l.externalUrl)?.url===detail.listingUrl);
  if(linked.length!==1)continue;
  verifiedThreads++;
  const last=detail.messages.at(-1);
  if(last.sender==='buyer')out.push({productId:linked[0].productId,listingId:linked[0].id,
    conversationExternalId:url,messageExternalId:last.id,text:last.text});
 }
 if(!verifiedThreads)return block('Nenhuma conversa vinculada de forma inequívoca a anúncio próprio.');
 return {verified:true,threads:out,verifiedThreads,unverifiedThreads:threads.length-verifiedThreads};
}
function anchorIndex(state,sourceMessageId,previousReply){
 const i=state?.messages?.findIndex(m=>m.id===sourceMessageId&&m.sender==='buyer')??-1;
 if(i<0)return -1;
 if(previousReply==null)return i;
 if(!validMessageId.test(previousReply.id||'')||typeof previousReply.text!=='string'||!previousReply.text||previousReply.text.length>750)return -1;
 const next=state.messages[i+1];
 return next?.id===previousReply.id&&next.sender==='seller'&&next.text===previousReply.text?i+1:-1;
}
function currentAnchor(state,listing,sourceMessageId,previousReply){
 return Boolean(state&&state.listingUrl===listing.url&&anchorIndex(state,sourceMessageId,previousReply)===state.messages.length-1);
}
async function composerMatches(composer,body){
 try{return await composer.count()===1&&await composer.isVisible()&&await composer.evaluate((el,expected)=>String(el.isContentEditable?el.innerText:el.value).trim()===expected,body);}catch{return false;}
}
export async function sendVerifiedReply({page,platform,threadId,listingUrl,sourceMessageId,text,previousReply=null,beforeCommit}){
 const thread=conversationUrl(platform,threadId),listing=listingIdentity(platform,listingUrl);
 const body=String(text||'').trim();
 if(!thread||!listing||!validMessageId.test(sourceMessageId||'')||!body||body.length>750||typeof beforeCommit!=='function')return block('Identidade ou conteúdo da resposta não validado.');
 const state=await openThread(page,platform,thread);
 if(!state||state.listingUrl!==listing.url)return block('Conversa ou anúncio divergente.');
 if(!currentAnchor(state,listing,sourceMessageId,previousReply))return block('Nova mensagem ou resposta humana já observada; não repetir.');
 const composer=page.locator('[role="textbox"][contenteditable="true"], textarea[placeholder*="mensagem" i], textarea[aria-label*="mensagem" i]');
 if(await composer.count()!==1||!await composer.isVisible())return block('Campo de resposta ambíguo.');
 await composer.fill(body,{timeout:10000});
 const checked=await readThread(page,platform,thread);
 if(!currentAnchor(checked,listing,sourceMessageId,previousReply)||!await composerMatches(composer,body)||(await detectSecurityChallenge(page)).detected)return block('Conversa ou conteúdo alterado durante preparação.');
 const previous=new Set(state.messages.map(m=>m.id));
 await beforeCommit();
 const final=await readThread(page,platform,thread);
 if(!currentAnchor(final,listing,sourceMessageId,previousReply)||!await composerMatches(composer,body)||(await detectSecurityChallenge(page)).detected)return block('Conversa ou conteúdo mudou antes do envio.');
 await composer.press('Enter',{timeout:10000});
 for(let i=0;i<8;i++){
  const after=await readThread(page,platform,thread);
  const i=anchorIndex(after,sourceMessageId,previousReply);
  const echo=after?.listingUrl===listing.url&&i>=0?after.messages[i+1]:null;
  if(echo?.sender==='seller'&&echo.text===body&&!previous.has(echo.id))return {status:'sent',verified:true,threadId:thread,messageExternalId:echo.id};
  await new Promise(r=>setTimeout(r,500));
 }
 return {status:'awaiting_verification',verified:false,reason:'Envio sem eco com novo identificador.'};
}

/** Reconcile the effect only when the original message and exact subsequent reply are present. */
export async function inspectVerifiedReply({page,platform,threadId,listingUrl,sourceMessageId,text,previousReply=null}){
 const thread=conversationUrl(platform,threadId),listing=listingIdentity(platform,listingUrl);
 const body=String(text||'').trim();
 if(!thread||!listing||!validMessageId.test(sourceMessageId||'')||!body)return {verified:false};
 const state=await openThread(page,platform,thread);
 if(!state||state.listingUrl!==listing.url)return {verified:false};
 const i=anchorIndex(state,sourceMessageId,previousReply);
 const reply=i>=0?state.messages[i+1]:null;
 return reply?.sender==='seller'&&reply.text===body ? {verified:true,messageExternalId:reply.id} : {verified:false};
}
