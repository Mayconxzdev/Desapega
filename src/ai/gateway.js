import { commercialClassificationRequest, parseBuyerCategory } from './buyer-agent-contract.js';
import { FREE_CLOUD_MODEL } from './free-cloud.js';
import { selectDegradation } from './degrade.js';
import { providerHealth } from './provider-connect.js';

const CATALOG_URL='https://openrouter.ai/api/v1/models';
const CATALOG_KEY='ai.gateway.catalog.openrouter.'+FREE_CLOUD_MODEL;
const HEALTH_KEY='ai.gateway.commercial.health';
const WEEK=7*24*60*60*1000;
const RETRY=5*60*1000;
const zero=value=>(typeof value==='number'||typeof value==='string')&&/^0(?:\.0+)?$/.test(String(value));

export class CommercialGateway {
  constructor({store,cloud,registry,clock=Date.now,fetcher=fetch}){
    Object.assign(this,{store,cloud,registry,clock,fetcher});
    this.syncing=null;
  }

  catalog(){
    return this.store?.getSetting(CATALOG_KEY,null);
  }

  resetHealth(){
    this.store?.deleteSetting(HEALTH_KEY);
  }

  async syncProvider({consent=false,signal}={}){
    if(!consent||!this.store||!this.cloud.status().configured||signal?.aborted)return false;
    // Direct Workers AI is gated by a fresh, verified subscription before each dispatch.
    if(this.cloud.status().provider==='cloudflare')return true;
    const current=this.catalog(),at=this.clock();
    if(current?.checkedAt<=at&&current?.nextCheckAt>at)return current.free===true;
    if(this.syncing)return this.syncing;
    const run=async()=>{
      let free=false,nextCheckAt=at+RETRY;
      try{
        const deadline=AbortSignal.timeout(2500);
        const response=await this.fetcher(CATALOG_URL,{method:'GET',redirect:'error',signal:deadline});
        if(!response.ok)throw Error('catalog_unavailable');
        const body=await response.json();
        if(!Array.isArray(body?.data))throw Error('invalid_catalog');
        const pricing=body.data.find(entry=>entry?.id===FREE_CLOUD_MODEL)?.pricing;
        free=Boolean(pricing&&zero(pricing.prompt)&&zero(pricing.completion)&&Object.values(pricing).every(zero));
        nextCheckAt=at+WEEK;
      }catch{}
      this.store.setSetting(CATALOG_KEY,{free,checkedAt:at,nextCheckAt});
      return free;
    };
    try{return await (this.syncing=run());}finally{this.syncing=null;}
  }

  status(consent,{localFallbackAvailable=false}={}){
    const direct=this.cloud.status();
    const cloudProvider=direct.provider??'openrouter';
    const catalog=this.catalog();
    const at=this.clock();
    const health=this.store?.getSetting(HEALTH_KEY,{})??{};
    const eligible=cloudProvider==='cloudflare'
      ? ['eligible','inference_ok'].includes(direct.health?.state)
      : catalog?.free===true&&catalog.checkedAt<=at&&catalog.nextCheckAt>at;
    const configured=consent===true&&direct.configured===true&&(eligible||cloudProvider==='cloudflare');
    const utilization=direct.dailyLimit>0?direct.dailyRequests/direct.dailyLimit:0;
    const quotaState=direct.cooldownUntil>at||utilization>=0.95?'cutoff':utilization>=0.8?'last_resort':'normal';
    const connectionHealth=providerHealth(health,at);
    const {failures}=connectionHealth;
    const latencies=Array.isArray(health.latencies)?health.latencies.filter(Number.isFinite).sort((a,b)=>a-b):[];
    const p95Ms=latencies.length?latencies[Math.ceil(latencies.length*0.95)-1]:0;
    const degradation=selectDegradation({consent,configured,failures,quotaState,p95Ms,localFallbackAvailable});
    return {
      provider:eligible&&['L0','L1'].includes(degradation)?cloudProvider:degradation==='L5-local'?'ollama':null,
      eligible:configured&&eligible,
      degradation,
      quotaState,p95Ms,health:connectionHealth,
      checkedAt:cloudProvider==='cloudflare'?direct.health?.checkedAt??null:catalog?.checkedAt??null,
      nextCheckAt:cloudProvider==='cloudflare'?null:catalog?.nextCheckAt??null,
    };
  }

  async classify(name,messages,{consent=false,signal,timeoutMs=3500,lastResort=false,mayDispatch=()=>true}={}){
    const policy=this.registry.resolveGatewayModel(name);
    const input=policy?.contract==='buyer-category'?commercialClassificationRequest(messages):null;
    if(!input||!consent||!this.cloud.status().configured||signal?.aborted)return null;
    const started=this.clock();
    const budget=Math.max(1,Math.min(12000,Number(timeoutMs)||3500));
    const timeout=AbortSignal.timeout(budget);
    const requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
    const previousCatalog=this.catalog();
    const generation=this.cloud.generation;
    if(!await this.syncProvider({consent,signal:requestSignal})||requestSignal.aborted||
      !mayDispatch()||this.cloud.generation!==generation)return null;
    const {degradation,quotaState}=this.status(consent);
    if(degradation==='L3'||degradation==='L4'||quotaState==='last_resort'&&!lastResort)return null;
    const cloudBudget=previousCatalog?.free===true&&previousCatalog.nextCheckAt>started
      ? budget : Math.max(1,budget-(this.clock()-started));
    let attempted=false;
    const result=await this.cloud.chat(input,{
      signal,timeoutMs:cloudBudget,cacheClassification:true,mayDispatch,onAttempt:()=>{attempted=true;},
    });
    if(signal?.aborted||!mayDispatch()||this.cloud.generation!==generation)return null;
    const text=requestSignal.aborted?null:parseBuyerCategory(result?.text);
    if(attempted){
      const previous=this.store.getSetting(HEALTH_KEY,{})||{};
      const failures=text?0:Math.min(100,(previous.failures||0)+1);
      const latencies=[...(Array.isArray(previous.latencies)?previous.latencies.slice(-19):[]),Math.max(0,this.clock()-started)];
      this.store.setSetting(HEALTH_KEY,{failures,latencies,retryAt:failures>=5?this.clock()+RETRY:0});
    }
    return text?{...result,text,logicalModel:policy.name,degradation}:null;
  }
}
