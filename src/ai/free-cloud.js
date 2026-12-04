import { encryptSecret, decryptSecret } from '../security.js';
import {createHmac,randomBytes} from 'node:crypto';
import {cloudClassificationRequest,parseBuyerCategory} from './buyer-agent-contract.js';

export const FREE_CLOUD_MODEL = 'openrouter/free';
const KEY = 'ai.freeCloud.openrouter.key';
const LEDGER = 'ai.freeCloud.ledger';
const HEALTH = 'ai.freeCloud.health';
const KEY_INFO = 'https://openrouter.ai/api/v1/key';
const URL = 'https://openrouter.ai/api/v1/chat/completions';
const MAX_DAILY = 45;
const MAX_MINUTE = 18;
const MAX_OUTPUT = 220;
const utcDay = now => new Date(now).toISOString().slice(0,10);

/** Only a narrowly scoped free-model route. No arbitrary endpoint/model or paid fallback. */
export class FreeCloudGateway {
  constructor({store, dataDir, fetcher = fetch, clock = Date.now} = {}) {
    this.store = store;
    this.dataDir = dataDir || store?.dataDir;
    this.fetcher = fetcher;
    this.clock = clock;
    this.cache=new Map();
    this.inFlight=new Map();
    this.generation=0;
    this.cacheSalt=randomBytes(32);
  }
  configure(rawKey) {
    if (!this.store) throw new Error('Store obrigatório');
    if (rawKey === null || rawKey === '') {
      this.generation++;this.cache.clear();this.inFlight.clear();
      this.store.deleteSetting(KEY);
      this.store.deleteSetting(HEALTH);
      return;
    }
    if (typeof rawKey !== 'string' || !/^sk-or-v1-[A-Za-z0-9_-]{16,200}$/.test(rawKey.trim())) {
      throw new Error('Chave OpenRouter inválida');
    }
    this.generation++;this.cache.clear();this.inFlight.clear();
    this.store.setSetting(KEY, encryptSecret(rawKey.trim(), {dataDir:this.dataDir}));
    this.store.deleteSetting(HEALTH);
  }
  status() {
    const raw = this.store?.getSetting(LEDGER,{}) || {};
    const now=this.clock();
    return {configured: Boolean(this.store?.getSetting(KEY,null)), model: FREE_CLOUD_MODEL,
      dailyRequests: raw.day===utcDay(now)?raw.count:0, dailyLimit:MAX_DAILY,
      cooldownUntil: Number(raw.cooldownUntil)||0, health:this.store?.getSetting(HEALTH,null)??null};
  }
  #key() {
    try { return decryptSecret(this.store?.getSetting(KEY,null),{dataDir:this.dataDir}); } catch { return null; }
  }
  #health(state, details={}) {
    const result={state,checkedAt:this.clock(),...details};
    this.store?.setSetting(HEALTH,result);
    return result;
  }
  async #inspect(key,signal) {
    if(typeof key!=='string'||!key)return {state:'not_configured'};
    try {
      const res=await this.fetcher(KEY_INFO,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+key},signal});
      if(!res.ok)return {state:[401,403].includes(res.status)?'invalid_key':'unavailable'};
      const {data}=await res.json();
      if(data?.is_free_tier!==true||data.is_management_key===true||data.is_provisioning_key===true)return {state:'ineligible_account'};
      const remaining=data?.free_model_daily_requests?.remaining;
      if(!Number.isSafeInteger(remaining)||remaining<0)return {state:'quota_unknown'};
      return {state:remaining===0?'quota_exhausted':'eligible',remaining};
    } catch {return {state:'unavailable'};}
  }
  async connect(rawKey,{signal=null}={}) {
    if(typeof rawKey!=='string'||!/^sk-or-v1-[A-Za-z0-9_-]{16,200}$/.test(rawKey.trim()))return {state:'invalid_key'};
    const key=rawKey.trim();
    const timeout=AbortSignal.timeout(8000);
    const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
    const check=await this.#inspect(key,requestSignal);
    if(requestSignal.aborted)return {state:'unavailable'};
    if(!['eligible','quota_exhausted'].includes(check.state))return check;
    this.configure(key);
    return this.#health(check.state,{remaining:check.remaining});
  }
  #hasBudget() {
    const now=this.clock(),raw=this.store?.getSetting(LEDGER,{})||{};
    return (raw.day!==utcDay(now)||(Number(raw.count)||0)<MAX_DAILY)&&
      (Array.isArray(raw.recent)?raw.recent:[]).filter(t=>Number.isFinite(t)&&t>now-60000).length<MAX_MINUTE&&
      !(Number(raw.cooldownUntil)>now);
  }
  #reserve() {
    if (!this.store) return false;
    const work=()=>{
      const now=this.clock(), day=utcDay(now);
      const old=this.store.getSetting(LEDGER,{})||{};
      const count=old.day===day?Number(old.count)||0:0;
      const recent=(Array.isArray(old.recent)?old.recent:[]).filter(t=>Number.isFinite(t)&&t>now-60000);
      if(count>=MAX_DAILY||recent.length>=MAX_MINUTE||Number(old.cooldownUntil)>now)return false;
      this.store.setSetting(LEDGER,{day,count:count+1,recent:[...recent,now],cooldownUntil:0});
      return true;
    };
    return typeof this.store.transaction==='function'?this.store.transaction(work):work();
  }
  #cooldown(ms) {
    const raw=this.store.getSetting(LEDGER,{})||{};
    this.store.setSetting(LEDGER,{...raw,cooldownUntil:Math.max(Number(raw.cooldownUntil)||0,this.clock()+ms)});
  }
  #cacheKey(text,key){
    return createHmac('sha256',this.cacheSalt).update(key).update('\0').update(text).digest('hex');
  }
  #cacheGet(id){
    const entry=this.cache.get(id);
    if(!entry||entry.expires<=this.clock()){this.cache.delete(id);return null;}
    return entry.category;
  }
  #cachePut(id,category){
    this.cache.delete(id);
    this.cache.set(id,{category,expires:this.clock()+300000});
    while(this.cache.size>128)this.cache.delete(this.cache.keys().next().value);
  }
  async chat(messages,{signal,timeoutMs=12000,cacheClassification=false,mayDispatch=()=>true}={}) {
    const request=cloudClassificationRequest(messages);
    if(!request)return null;
    if(signal?.aborted||!mayDispatch())return null;
    const key=this.#key();
    if(typeof key!=='string'||!key)return null;
    const cacheId=cacheClassification?this.#cacheKey(request[1].content,key):null;
    const cached=cacheId?this.#cacheGet(cacheId):null;
    if(cached)return {provider:'free-cloud-cache',model:FREE_CLOUD_MODEL,text:cached,fallback:false};
    const generation=this.generation;
    const flightId=cacheId&&!signal?cacheId+":"+String(timeoutMs):null;
    if(flightId&&this.inFlight.has(flightId))return this.inFlight.get(flightId);
    if(!this.#hasBudget())return null;
    const work=this.#infer(request,key,{signal,timeoutMs,cacheId,generation,mayDispatch});
    if(!flightId)return work;
    this.inFlight.set(flightId,work);
    try{return await work;}finally{if(this.inFlight.get(flightId)===work)this.inFlight.delete(flightId);}
  }
  async #infer(request,key,{signal,timeoutMs,cacheId,generation,mayDispatch}){
    try {
      const timeout=AbortSignal.timeout(Math.max(1,Math.min(15000,Number(timeoutMs)||12000)));
      const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
      const check=await this.#inspect(key,requestSignal);
      if(this.generation!==generation||this.#key()!==key)return null;
      this.#health(check.state,check.remaining===undefined?{}:{remaining:check.remaining});
      if(check.state!=='eligible'){
        if(['invalid_key','ineligible_account'].includes(check.state))this.#cooldown(3600000);
        else this.#cooldown(60000);
        return null;
      }
      if(requestSignal.aborted||!mayDispatch()||!this.#reserve())return null;
      const res=await this.fetcher(URL,{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        signal:requestSignal,
        body:JSON.stringify({model:FREE_CLOUD_MODEL,messages:request,max_tokens:MAX_OUTPUT,
          temperature:0,provider:{max_price:{prompt:0,completion:0,request:0},data_collection:'deny'}})});
      if(this.generation!==generation||this.#key()!==key||!mayDispatch())return null;
      if(!res.ok){ if(res.status===429)this.#cooldown(60000);else if([401,402,403].includes(res.status))this.#cooldown(3600000);else if(res.status>=500)this.#cooldown(15000);return null; }
      const body=await res.json();
      if(this.generation!==generation||this.#key()!==key)return null;
      if(body?.usage?.cost!==0){this.#cooldown(86400000);this.#health('cost_unverified');return null;}
      const text=parseBuyerCategory(body?.choices?.[0]?.message?.content);
      if(!text){this.#health('invalid_response');return null;}
      if(this.generation!==generation||this.#key()!==key)return null;
      this.#health('inference_ok',{remaining:Math.max(0,check.remaining-1)});
      if(cacheId&&text!=='unknown')this.#cachePut(cacheId,text);
      return {provider:'free-cloud',model:FREE_CLOUD_MODEL,text:text.trim(),fallback:false};
    } catch { return null; }
  }
}
