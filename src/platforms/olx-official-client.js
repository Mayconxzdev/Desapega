import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {isAllowedUrl} from './registry.js';

const APP='https://apps.olx.com.br';
const AUTH='https://auth.olx.com.br/oauth';
const ID=/^[A-Za-z0-9_{}-]{1,19}$/;
const listId=/^[0-9]{1,24}$/;
const scopes=new Set(['basic_user_info','autoupload','chat','autoservice']);
const nonempty=(v,n=512)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\u0000-\u001f]/.test(v);
const text=(v,min,max)=>typeof v==='string'&&v.trim().length>=min&&v.length<=max&&!v.includes('\0');
const httpsUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.port&&!['localhost','127.0.0.1','::1','[::1]'].includes(u.hostname);}catch{return false;}};
const safeSecret=v=>nonempty(v,4096)&&!/\s/.test(v);
const error=(code,msg)=>Object.assign(Error(msg),{code});
function check(cond,msg){if(!cond)throw error('INVALID_INPUT',msg);}
export function olxStableAdId(productId){check(nonempty(productId,256),'Invalid product ID');return 'd'+createHash('sha256').update(productId).digest('hex').slice(0,18);}
export function buildOlxCellphoneAd({id,title,description,priceCents,phone,zipcode,brandCode,modelCode,conditionCode,storageCode,colorCode,batteryCode,imageUrls}={}){
 check(ID.test(id||''),'Invalid OLX ID');
 check(text(title,2,90)&&text(description,2,6000),'Invalid listing title or description');
 check(Number.isSafeInteger(priceCents)&&priceCents>0&&priceCents%100===0,'OLX requires integer reais');
 check(typeof phone==='string'&&/^\d{10,11}$/.test(phone)&&typeof zipcode==='string'&&/^\d{8}$/.test(zipcode),'Confirmed contact and CEP required');
 check(nonempty(brandCode,64)&&nonempty(modelCode,64)&&/^[1-5]$/.test(conditionCode||''),'Confirmed catalog brand, model and condition required');
 check(Array.isArray(imageUrls)&&imageUrls.length>0&&imageUrls.length<=20&&new Set(imageUrls).size===imageUrls.length&&imageUrls.every(httpsUrl),'Authorized HTTPS image URLs required');
 const params={electronics_brand:brandCode,electronics_model:modelCode,electronics_condition:conditionCode};
 for(const [value,key,limit] of [[storageCode,'cellphone_storage',12],[colorCode,'electronics_color',14],[batteryCode,'electronics_battery_health',5]])if(value!=null){check(typeof value==='string'&&/^\d+$/.test(value)&&Number(value)>=1&&Number(value)<=limit,'Invalid optional catalog field');params[key]=value;}
 return {id,operation:'insert',category:3060,subject:title,body:description,price:priceCents/100,phone:Number(phone),phone_hidden:true,type:'s',zipcode,params,images:[...imageUrls]};
}
export function parseOlxBuyerEvent(body){
 if(!body||body.origin!=='buyer'||body.senderType!=='account'||!nonempty(body.chatId,256)||!nonempty(body.messageId,256)||!listId.test(String(body.listId||''))||!text(body.message,1,4000))return null;
 return {platform:'olx',conversationExternalId:body.chatId,messageExternalId:body.messageId,externalListingId:String(body.listId),text:body.message};
}
// Public webhook ingress must authenticate the provider before calling this parser.
// Personal contact fields are intentionally discarded.
export class OlxOfficialClient{
 constructor({fetchImpl=fetch,tokenProvider=async()=>null,clock=Date.now,timeoutMs=15000}={}){this.fetchImpl=fetchImpl;this.tokenProvider=tokenProvider;this.clock=clock;this.timeoutMs=timeoutMs;this.pendingAuth=null;}
 async request(url,{method='POST',body,token,form=false,mutation=false,allowEmpty=false}={}){
  const serialized=body===undefined?undefined:form?new URLSearchParams(body).toString():JSON.stringify(body);
  check(serialized===undefined||Buffer.byteLength(serialized)<=1000000,'Request exceeds limit');
  const headers={Accept:'application/json',...(serialized!==undefined?{'Content-Type':form?'application/x-www-form-urlencoded':'application/json; charset=utf-8'}:{}),...(token?{Authorization:'Bearer '+token}:{})};
  let res;
  try{res=await this.fetchImpl(url,{method,headers,body:serialized,redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)});}catch{throw error(mutation?'OUTCOME_UNKNOWN':'NETWORK_ERROR','OLX request did not complete');}
  if(res.status===401||res.status===403)throw error('PERMISSION_DENIED','OLX rejected authorization');
  if(res.status===429)throw error('RATE_LIMIT','OLX request rate limited');
  if(!res.ok)throw error(mutation&&res.status>=500?'OUTCOME_UNKNOWN':'HTTP_ERROR','OLX HTTP '+res.status);
  if(allowEmpty){try{await res.body?.cancel();}catch{}return {httpStatus:res.status};}
  const reader=res.body?.getReader();if(!reader)throw error(mutation?'OUTCOME_UNKNOWN':'INVALID_RESPONSE','Missing response');
  let size=0,chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1000000){await reader.cancel();throw Error('Response too large');}chunks.push(Buffer.from(value));}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw error(mutation?'OUTCOME_UNKNOWN':'INVALID_RESPONSE','Invalid OLX response');}
 }
 beginOAuth({clientId,redirectUri,requestedScopes=['autoupload','chat']}={}){
  check(safeSecret(clientId)&&typeof redirectUri==='string','Registered OAuth application required');
  const redirect=new URL(redirectUri);
  check((redirect.protocol==='https:'||redirect.protocol==='http:'&&['127.0.0.1','localhost'].includes(redirect.hostname))&&!redirect.username&&!redirect.password&&!redirect.hash,'Invalid registered redirect URI');
  check(Array.isArray(requestedScopes)&&requestedScopes.length>0&&requestedScopes.every(s=>scopes.has(s)),'Invalid scopes');
  const state=randomBytes(32).toString('hex');this.pendingAuth={state,clientId,redirectUri,expiresAt:this.clock()+600000};
  const url=new URL(AUTH);url.search=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:[...new Set(requestedScopes)].join(' '),state}).toString();return url.href;
 }
 async exchangeOAuth({code,state,clientSecret}={}){
  const p=this.pendingAuth;
  check(p&&p.expiresAt>this.clock()&&typeof state==='string'&&/^[a-f0-9]{64}$/.test(state)&&state.length===p.state.length&&timingSafeEqual(Buffer.from(state),Buffer.from(p.state))&&safeSecret(code)&&safeSecret(clientSecret),'Invalid OAuth callback');
  this.pendingAuth=null;
  const result=await this.request(AUTH+'/token',{form:true,mutation:true,body:{code,client_id:p.clientId,client_secret:clientSecret,redirect_uri:p.redirectUri,grant_type:'authorization_code'}});
  if(!safeSecret(result.access_token)||String(result.token_type).toLowerCase()!=='bearer')throw error('INVALID_RESPONSE','OLX token response invalid');
  // Requested scopes are not assumed granted; caller stores verified scope and secret safely.
  return {accessToken:result.access_token,tokenType:'Bearer',grantedScopes:typeof result.scope==='string'?result.scope.split(' ').filter(s=>scopes.has(s)):null};
 }
 async tokenFor(scope){
  const t=await this.tokenProvider();if(!safeSecret(t?.accessToken)||!Array.isArray(t?.scopes)||!t.scopes.includes(scope)||t.expiresAt!=null&&(!Number.isFinite(t.expiresAt)||t.expiresAt<=this.clock()))throw error('PERMISSION_DENIED','OLX token/scope unavailable');
  return t.accessToken;
 }
 async importAd(ad,{beforeCommit=async()=>{}}={}){
  // Only accept a validated shape, do not send arbitrary fields to the API.
  let payload;
  if(ad?.operation==='delete'){check(ID.test(ad.id||''),'Invalid OLX ID');payload={id:ad.id,operation:'delete'};}
  else{check(ad?.operation==='insert'&&ad.category===3060,'Only cellphone listings are supported');payload=buildOlxCellphoneAd({id:ad.id,title:ad.subject,description:ad.body,priceCents:ad.price*100,phone:String(ad.phone),zipcode:ad.zipcode,brandCode:ad.params?.electronics_brand,modelCode:ad.params?.electronics_model,conditionCode:ad.params?.electronics_condition,storageCode:ad.params?.cellphone_storage,colorCode:ad.params?.electronics_color,batteryCode:ad.params?.electronics_battery_health,imageUrls:ad.images});}
  const token=await this.tokenFor('autoupload');await beforeCommit();
  const r=await this.request(APP+'/autoupload/import',{method:'PUT',mutation:true,body:{access_token:token,ad_list:[payload]}});
  if(r.statusCode===-6)throw error('PERMISSION_DENIED','OLX import not authorized');
  if(r.statusCode===-2)throw error('RATE_LIMIT','OLX import rate limited');
  if(r.statusCode!==0||!safeSecret(r.token))throw error('IMPORT_REJECTED','OLX did not accept import');
  return {status:'awaiting_verification',importToken:r.token,adId:payload.id,operation:payload.operation};
 }
 async importStatus({importToken,adId,operation}){
  check(safeSecret(importToken)&&ID.test(adId||'')&&['insert','delete'].includes(operation),'Invalid import identity');
  const token=await this.tokenFor('autoupload');
  const r=await this.request(APP+'/autoupload/import/'+encodeURIComponent(importToken),{body:{access_token:token}});
  const ad=r.ads?.[adId];
  if(!ad||r.autoupload_status!=='done')return {status:'awaiting_verification',verified:false};
  if(['error','refused'].includes(ad.status))return {status:'rejected',verified:false};
  if(!['accepted','accept'].includes(ad.status)||!(operation==='insert'?['insert','edit'].includes(ad.operation):ad.operation==='delete'))return {status:'awaiting_verification',verified:false};
  if(operation==='delete')return {status:'import_accepted',verified:false,operation};
  if(!listId.test(String(ad.list_id||''))||!isAllowedUrl('olx',ad.url)||ad.image_errors?.length||ad.imageErrors?.length)return {status:'awaiting_verification',verified:false};
  return {status:'import_accepted',verified:false,operation,externalId:String(ad.list_id),externalUrl:ad.url};
 }
 async publishedStatus({externalId,adId,expected='accepted'}){
  check(listId.test(externalId||'')&&ID.test(adId||'')&&['accepted','deleted'].includes(expected),'Invalid listing identity');
  const token=await this.tokenFor('autoupload');
  const r=await this.request(APP+'/autoupload/ads/'+externalId,{method:'GET',token});
  const verified=String(r.list_id)===externalId&&r.id===adId&&r.status===expected&&(expected==='deleted'||isAllowedUrl('olx',r.url));
  return {verified,status:verified?expected:'awaiting_verification',externalId,externalUrl:verified&&expected==='accepted'?r.url:null};
 }
 async configureChatWebhook(webhook,{beforeCommit=async()=>{}}={}){
  check(httpsUrl(webhook),'Public HTTPS webhook required');
  const token=await this.tokenFor('chat');await beforeCommit();
  const r=await this.request(APP+'/autoservice/v1/chat',{token,body:{webhook},mutation:true,allowEmpty:true});
  return {configured:[200,201].includes(r.httpStatus)};
 }
 async sendMessage({chatId,messageId,textMessage},{beforeCommit=async()=>{}}={}){
  check(nonempty(chatId,256)&&nonempty(messageId,256)&&text(textMessage,1,4000),'Invalid chat message');
  const token=await this.tokenFor('chat');await beforeCommit();
  const r=await this.request(APP+'/autoservice/v1/chat/send',{token,body:{chatId,messageId,textMessage},mutation:true,allowEmpty:true});
  return {status:r.httpStatus===200?'acknowledged':'awaiting_verification',verified:false,chatId,messageId};
 }
}
