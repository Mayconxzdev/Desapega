import fs from 'node:fs';
import path from 'node:path';
import {OlxOfficialClient,buildOlxCellphoneAd,olxStableAdId} from './olx-official-client.js';
import {encryptJson,decryptJson} from '../security.js';

// An explicit, DPAPI-protected configuration is supplied locally by the account owner.
// Never infer API scopes from a browser login, a job, or a user-facing flag.
export function readOlxApiConfig(file,dataDir){
 if(typeof file!=='string'||!path.isAbsolute(file))return null;
 try{
  const stat=fs.lstatSync(file);if(!stat.isFile()||stat.size>1024*1024)return null;
  const ciphertext=fs.readFileSync(file,'utf8').trim();
  if(process.platform==='win32'&&!ciphertext.startsWith('dpapi:v1:'))return null;
  const record=decryptJson(ciphertext,null,{dataDir});
  return record?.schema===1?record:null;
 }catch{return null;}
}
const receiptKey=id=>'olx.api.receipt.'+id;
const bindingKey=id=>'olx.api.listing.'+id;
const operations=new Set(['prepareForm','uploadPhotos','publish','verifyOperation']);
const scopeFor=()=> 'autoupload';
const tokenValid=(record,scope,now)=>typeof record?.accessToken==='string'&&record.accessToken.length>0&&record.accessToken.length<=4096&&!/\s/.test(record.accessToken)&&Array.isArray(record.scopes)&&record.scopes.includes(scope)&&Number.isFinite(record.expiresAt)&&record.expiresAt>now;
export class OlxWorkerTransport{
 constructor({store,config,readConfig=()=>readOlxApiConfig(config.olxApiConfigFile,config.dataDir),fetchImpl=fetch,clock=Date.now}){
  this.store=store;this.config=config;this.readConfig=readConfig;this.clock=clock;
  this.client=new OlxOfficialClient({fetchImpl,clock,tokenProvider:async()=>{const r=this.record();return r&&{accessToken:r.accessToken,scopes:r.scopes,expiresAt:r.expiresAt};}});
 }
 record(){
  const r=this.readConfig(),account=this.store.getAccount('olx');
  return r&&account&&typeof r.accountId==='string'&&account.id===r.accountId&&account.status==='connected'?r:null;
 }
 supports(operation){return operations.has(operation)&&tokenValid(this.record(),scopeFor(operation),this.clock());}
 build(product,draft){
  const r=this.record(),meta=r?.products?.[product.id];
  if(!meta)return null;
  // Image URLs are provided by a configured, authorized uploader, never guessed from private local paths.
  try{return buildOlxCellphoneAd({id:olxStableAdId(product.id),title:draft.data.title,description:draft.data.description,priceCents:draft.data.priceCents,phone:r.phone,zipcode:r.zipcode,brandCode:meta.brandCode,modelCode:meta.modelCode,conditionCode:meta.conditionCode,storageCode:meta.storageCode,colorCode:meta.colorCode,batteryCode:meta.batteryCode,imageUrls:meta.imageUrls});}catch{return null;}
 }
 canPublish(product,draft){return this.supports('publish')&&!!this.build(product,draft);}
 getReceipt(job){return decryptJson(this.store.getSetting(receiptKey(job.id)),null,{dataDir:this.config.dataDir});}
 saveReceipt(job,receipt){this.store.setSetting(receiptKey(job.id),encryptJson(receipt,{dataDir:this.config.dataDir}));}
 async publish(job,{product,draft,beforeCommit}){
  const existing=this.store.getSetting(receiptKey(job.id));
  if(existing)return {status:'awaiting_verification',reason:'Importação OLX anterior em reconciliação.'};
  const ad=this.build(product,draft);
  if(!ad||!this.supports('publish'))return null;
  // Persist before issuing the PUT. A crash or missing response never falls back to a second publish.
  const identity={accountId:this.record()?.accountId,adId:ad.id,operation:'insert',listingId:draft.id,productId:product.id};
  const result=await this.client.importAd(ad,{beforeCommit:async()=>{if(!this.supports('publish')||this.record()?.accountId!==identity.accountId)throw Error('OLX API identity changed');await beforeCommit();this.saveReceipt(job,{...identity,state:'commit_started'});}});
  this.saveReceipt(job,{...identity,...result,state:'submitted'});
  return {status:'awaiting_verification',transportAccepted:true,reason:'Importação OLX recebida; aguardando confirmação do anúncio.'};
 }
 async verify(job){
  if(!this.store.getSetting(receiptKey(job.id)))return null;
  const receipt=this.getReceipt(job);
  if(!receipt)return {verified:false};
  if(!this.supports('verifyOperation')||receipt.accountId!==this.record()?.accountId||receipt.productId!==job.productId||receipt.state!=='submitted')return {verified:false};
  const r=await this.client.importStatus(receipt);
  if(r.status!=='import_accepted'||!r.externalId)return {verified:false};
  const proof=await this.client.publishedStatus({externalId:r.externalId,adId:receipt.adId});
  if(!proof.verified)return {verified:false};
  this.store.setSetting(bindingKey(receipt.listingId),{accountId:receipt.accountId,productId:receipt.productId,adId:receipt.adId,externalId:r.externalId});
  return {verified:true,externalUrl:proof.externalUrl};
 }
 // Chat transport remains in the client until delivery reconciliation is integrated.
}
