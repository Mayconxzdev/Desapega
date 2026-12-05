import { encryptSecret, decryptSecret } from '../security.js';
import {createHmac,randomBytes} from 'node:crypto';
import {commercialClassificationRequest,parseBuyerCategory} from './buyer-agent-contract.js';
import {PROVIDER_CONNECT,FREE_CLOUD_PROVIDERS,freeCloudProvider,providerKey} from './provider-connect.js';
import {cloudAccountId,cloudInferenceRequest,inspectCloudProvider} from './cloud-provider-requests.js';

export const FREE_CLOUD_MODEL = PROVIDER_CONNECT.model;
const SELECTION='ai.freeCloud.provider';
const keyFor=provider=>'ai.freeCloud.'+provider.id+'.key';
const pendingKeyFor=provider=>'ai.freeCloud.'+provider.id+'.pending';
const ledgerFor=provider=>provider.id==='openrouter'?'ai.freeCloud.ledger':'ai.freeCloud.'+provider.id+'.ledger';
const healthFor=provider=>provider.id==='openrouter'?'ai.freeCloud.health':'ai.freeCloud.'+provider.id+'.health';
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
  #provider(){
    return freeCloudProvider(this.store?.getSetting(SELECTION,'openrouter'))??PROVIDER_CONNECT;
  }
  #forget(provider){
    this.store.deleteSetting(keyFor(provider));
    this.store.deleteSetting(pendingKeyFor(provider));
    this.store.deleteSetting(healthFor(provider));
  }
  configure(rawKey,{provider:id,accountId=null}={}) {
    if (!this.store) throw new Error('Store obrigatório');
    const previous=this.#provider();
    const provider=freeCloudProvider(id??(rawKey===null||rawKey===''?previous.id:'openrouter'));
    if(!provider)throw Error('Provedor inválido');
    if (rawKey === null || rawKey === '') {
      const disconnectAll=()=>{
        for(const item of FREE_CLOUD_PROVIDERS)this.#forget(item);
        this.store.deleteSetting(SELECTION);
      };
      if(typeof this.store.transaction==='function')this.store.transaction(disconnectAll);
      else disconnectAll();
      this.generation++;this.cache.clear();this.inFlight.clear();
      return;
    }
    const key=providerKey(rawKey,provider.id);
    if(!key)throw Error('Chave inválida');
    const cloudId=provider.requiresAccountId?cloudAccountId(accountId):null;
    if(provider.requiresAccountId&&!cloudId)throw Error('Conta inválida');
    if(provider.availability==='free_plan_unverified')throw Error('Plano gratuito ainda não verificável');
    const encrypted=encryptSecret(cloudId?JSON.stringify({key,accountId:cloudId}):key,{dataDir:this.dataDir});
    const activate=()=>{
      this.store.setSetting(keyFor(provider),encrypted);
      this.store.deleteSetting(healthFor(provider));
      if(previous.id!==provider.id){
        // Conexões gratuitas anteriores permanecem como fallback explicitamente configurado.
        this.store.setSetting(SELECTION,provider.id);
      }
    };
    if(typeof this.store.transaction==='function')this.store.transaction(activate);
    else activate();
    this.generation++;this.cache.clear();this.inFlight.clear();
  }
  status() {
    const provider=this.#provider();
    const raw = this.store?.getSetting(ledgerFor(provider),{}) || {};
    const now=this.clock();
    return {configured: Boolean(this.store?.getSetting(keyFor(provider),null)), provider:provider.id,model:provider.model,providers:FREE_CLOUD_PROVIDERS,
      connectedProviders:FREE_CLOUD_PROVIDERS.filter(item=>Boolean(this.store?.getSetting(keyFor(item),null))).map(item=>item.id),
      pendingProviders:FREE_CLOUD_PROVIDERS.filter(item=>Boolean(this.store?.getSetting(pendingKeyFor(item),null))).map(item=>item.id),
      dailyRequests: raw.day===utcDay(now)?raw.count:0, dailyLimit:MAX_DAILY,
      cooldownUntil: Number(raw.cooldownUntil)||0, health:this.store?.getSetting(healthFor(provider),null)??null};
  }
  #credentials(provider){
    try{
      const secret=decryptSecret(this.store?.getSetting(keyFor(provider),null),{dataDir:this.dataDir});
      const value=provider.requiresAccountId?JSON.parse(secret):{key:secret};
      if(!providerKey(value?.key,provider.id)||(provider.requiresAccountId&&!cloudAccountId(value.accountId)))return null;
      return value;
    }catch{return null;}
  }
  #health(provider,state,details={}) {
    const result={state,checkedAt:this.clock(),...details};
    this.store?.setSetting(healthFor(provider),result);
    return result;
  }
  async connect(rawKey,{signal=null,provider:id='openrouter',accountId=null}={}) {
    const provider=freeCloudProvider(id);
    if(!provider)return {state:'invalid_provider'};
    const key=providerKey(rawKey,id);
    if(!key)return {state:'invalid_key'};
    const cloudId=provider.requiresAccountId?cloudAccountId(accountId):null;
    if(provider.requiresAccountId&&!cloudId)return {state:'invalid_account'};
    const timeout=AbortSignal.timeout(8000);
    const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
    const currentGeneration=this.generation;
    const check=await inspectCloudProvider(provider,{key,accountId:cloudId},{fetcher:this.fetcher,signal:requestSignal});
    if(requestSignal.aborted||this.generation!==currentGeneration)return {state:'unavailable'};
    if(provider.id==='groq' && check.state==='free_plan_unverified'){
      // Guardar apenas como credencial PENDENTE. O router nunca usa esta chave para inferir.
      const encrypted=encryptSecret(key,{dataDir:this.dataDir});
      this.store.setSetting(pendingKeyFor(provider),encrypted);
      return {state:'stored_pending_verification'};
    }
    if(!['eligible','quota_exhausted'].includes(check.state))return check;
    this.configure(key,{provider:id,accountId:cloudId});
    return this.#health(provider,check.state,check.remaining===undefined?{}:{remaining:check.remaining});
  }
  #hasBudget(provider) {
    const now=this.clock(),raw=this.store?.getSetting(ledgerFor(provider),{})||{};
    return (raw.day!==utcDay(now)||(Number(raw.count)||0)<MAX_DAILY)&&
      (Array.isArray(raw.recent)?raw.recent:[]).filter(t=>Number.isFinite(t)&&t>now-60000).length<MAX_MINUTE&&
      !(Number(raw.cooldownUntil)>now);
  }
  #reserve(provider) {
    if (!this.store) return false;
    const work=()=>{
      const now=this.clock(), day=utcDay(now);
      const ledger=ledgerFor(provider);
      const old=this.store.getSetting(ledger,{})||{};
      const count=old.day===day?Number(old.count)||0:0;
      const recent=(Array.isArray(old.recent)?old.recent:[]).filter(t=>Number.isFinite(t)&&t>now-60000);
      if(count>=MAX_DAILY||recent.length>=MAX_MINUTE||Number(old.cooldownUntil)>now)return false;
      this.store.setSetting(ledger,{day,count:count+1,recent:[...recent,now],cooldownUntil:0});
      return true;
    };
    return typeof this.store.transaction==='function'?this.store.transaction(work):work();
  }
  #cooldown(provider,ms) {
    const ledger=ledgerFor(provider);
    const raw=this.store.getSetting(ledger,{})||{};
    this.store.setSetting(ledger,{...raw,cooldownUntil:Math.max(Number(raw.cooldownUntil)||0,this.clock()+ms)});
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
  async chat(messages,{signal,timeoutMs=12000,cacheClassification=false,mayDispatch=()=>true,onAttempt}={}) {
    const request=commercialClassificationRequest(messages);
    if(!request)return null;
    if(signal?.aborted||!mayDispatch())return null;
    const primary=this.#provider();
    const candidates=[primary,...FREE_CLOUD_PROVIDERS.filter(item=>item.id!==primary.id)];
    const generation=this.generation;
    for(const provider of candidates){
      // Fallback apenas entre contas que o titular conectou com plano gratuito comprovado.
      if(signal?.aborted||this.generation!==generation||!mayDispatch())return null;
      const credentials=this.#credentials(provider);
      if(!credentials)continue;
      const cacheId=cacheClassification?this.#cacheKey(request[1].content,credentials.key):null;
      const cached=cacheId?this.#cacheGet(cacheId):null;
      if(cached)return {provider:'free-cloud-cache',cloudProvider:provider.id,model:provider.model,text:cached,fallback:provider.id!==primary.id};
      if(!this.#hasBudget(provider))continue;
      const flightId=cacheId&&!signal?cacheId+":"+String(timeoutMs):null;
      const existing=flightId?this.inFlight.get(flightId):null;
      if(!existing)onAttempt?.();
      const work=existing??this.#infer(provider,credentials,request,{signal,timeoutMs,cacheId,generation,mayDispatch});
      if(flightId&&!existing)this.inFlight.set(flightId,work);
      let result=null;
      try{result=await work;}finally{if(flightId&&!existing&&this.inFlight.get(flightId)===work)this.inFlight.delete(flightId);}
      if(result)return {...result,fallback:provider.id!==primary.id};
    }
    return null;
  }
  async #infer(provider,credentials,request,{signal,timeoutMs,cacheId,generation,mayDispatch}){
    const stillCurrent=()=>{
      if(this.generation!==generation)return false;
      const current=this.#credentials(provider);
      return current?.key===credentials.key&&current.accountId===credentials.accountId;
    };
    try {
      const timeout=AbortSignal.timeout(Math.max(1,Math.min(15000,Number(timeoutMs)||12000)));
      const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
      const check=await inspectCloudProvider(provider,credentials,{fetcher:this.fetcher,signal:requestSignal});
      if(!stillCurrent())return null;
      this.#health(provider,check.state,check.remaining===undefined?{}:{remaining:check.remaining});
      if(check.state!=='eligible'){
        if(['invalid_key','ineligible_account','free_plan_unverified'].includes(check.state))this.#cooldown(provider,3600000);
        else this.#cooldown(provider,60000);
        return null;
      }
      const inference=cloudInferenceRequest(provider,credentials,request,MAX_OUTPUT);
      if(!inference||requestSignal.aborted||!mayDispatch()||!this.#reserve(provider))return null;
      const res=await this.fetcher(inference.url,{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+credentials.key,'Content-Type':'application/json'},
        signal:requestSignal,
        body:JSON.stringify(inference.body)});
      if(!stillCurrent()||!mayDispatch())return null;
      if(!res.ok){
        const statusCode=res.status;
        const reason=statusCode===429?'rate_limited':
          statusCode===401||statusCode===403?'provider_authorization':statusCode===402?'billing_rejected':
          statusCode>=500?'provider_unavailable':'provider_http_error';
        this.#health(provider,reason,{statusCode});
        if(statusCode===429)this.#cooldown(provider,60000);
        else if([401,402,403].includes(statusCode))this.#cooldown(provider,3600000);
        else if(statusCode>=500)this.#cooldown(provider,15000);
        return null;
      }
      const body=await res.json();
      if(!stillCurrent()||!mayDispatch())return null;
      if(provider.id==='openrouter'&&body?.usage?.cost!==0){
        this.#cooldown(provider,86400000);this.#health(provider,'cost_unverified');return null;
      }
      if(provider.id==='cloudflare'&&body?.model&&body.model!==provider.model){
        this.#health(provider,'invalid_response');return null;
      }
      const text=parseBuyerCategory(body?.choices?.[0]?.message?.content);
      if(!text){this.#health(provider,'invalid_response');return null;}
      this.#health(provider,'inference_ok',check.remaining===undefined?{}:{remaining:Math.max(0,check.remaining-1)});
      if(cacheId&&text!=='unknown')this.#cachePut(cacheId,text);
      return {provider:'free-cloud',cloudProvider:provider.id,model:provider.model,text,fallback:false};
    } catch {
      if(stillCurrent())this.#health(provider,signal?.aborted?'request_cancelled':'network_error');
      return null;
    }
  }
}
