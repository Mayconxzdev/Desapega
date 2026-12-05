import {encryptSecret,decryptSecret} from '../security.js';

const KEY='ai.groq.speech.key';
const CONSENT='ai.groq.speech.consent';
const PLAN='ai.groq.speech.free-plan-attested';
const LEDGER='ai.groq.speech.ledger';
const HEALTH='ai.groq.speech.health';
const MODEL='whisper-large-v3-turbo';
const BASE='https://api.groq.com/openai/v1';
const MAX_BYTES=8*1024*1024;
const MAX_SECONDS=90;
const DAY_SECONDS=900;
const DAY_REQUESTS=20;
const keyRegex=/^gsk_[A-Za-z0-9_-]{20,200}$/;
const utcDay=at=>new Date(at).toISOString().slice(0,10);
const allowedMimes=new Set(['audio/ogg','audio/opus','audio/mpeg','audio/mp4','audio/wav','audio/webm']);
export class GroqSpeechGateway{
 constructor({store,dataDir=store?.dataDir,fetcher=fetch,clock=Date.now}={}){
  Object.assign(this,{store,dataDir,fetcher,clock});
 }
 _key(){try{return decryptSecret(this.store.getSetting(KEY,null),{dataDir:this.dataDir});}catch{return null;}}
 status(){
  const at=this.clock(),state=this.store?.getSetting(HEALTH,{})||{},ledger=this.store?.getSetting(LEDGER,{})||{};
  return {provider:'groq',model:MODEL,configured:!!this.store?.getSetting(KEY,null),
   consent:this.store?.getSetting(CONSENT,false)===true,freePlanAttested:this.store?.getSetting(PLAN,false)===true,
   freePlanVerified:false, // No account billing attestation is supplied by this endpoint.
   dailyRequests:ledger.day===utcDay(at)?ledger.requests||0:0,dailyRequestLimit:DAY_REQUESTS,
   dailySeconds:ledger.day===utcDay(at)?ledger.seconds||0:0,dailySecondsLimit:DAY_SECONDS,
   disabledUntil:state.disabledUntil>at?state.disabledUntil:null,failures:state.failures||0};
 }
 enabled(){const s=this.status();return s.configured&&s.consent&&s.freePlanAttested&&!s.disabledUntil;}
 async connect({apiKey,consent,freePlanAttested}={},signal=null){
  if(consent!==true||freePlanAttested!==true)return {state:'consent_required'};
  const key=typeof apiKey==='string'?apiKey.trim():'';
  if(!keyRegex.test(key))return {state:'invalid_key'};
  const timeout=AbortSignal.timeout(8000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
   const response=await this.fetcher(BASE+'/models',{method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:combined});
   if(!response.ok)return {state:response.status===401?'invalid_key':'unavailable'};
   const models=await response.json();
   if(!Array.isArray(models?.data)||!models.data.some(m=>m?.id===MODEL))return {state:'model_not_available'};
   this.store.transaction(()=>{
    this.store.setSetting(KEY,encryptSecret(key,{dataDir:this.dataDir}));
    this.store.setSetting(CONSENT,true);
    this.store.setSetting(PLAN,true);
    this.store.deleteSetting(HEALTH);
   });
   return {state:'connected',...this.status()};
  }catch{return {state:'unavailable'};}
 }
 disconnect(){
  this.store.transaction(()=>{this.store.deleteSetting(KEY);this.store.deleteSetting(CONSENT);this.store.deleteSetting(PLAN);this.store.deleteSetting(HEALTH);});
  return {state:'disconnected'};
 }
 _reserve(seconds){
  if(!this.enabled())return false;
  return this.store.transaction(()=>{
   const at=this.clock(),day=utcDay(at),previous=this.store.getSetting(LEDGER,{})||{};
   const requests=previous.day===day?previous.requests||0:0,elapsed=previous.day===day?previous.seconds||0:0;
   if(requests>=DAY_REQUESTS||elapsed+seconds>DAY_SECONDS)return false;
   this.store.setSetting(LEDGER,{day,requests:requests+1,seconds:elapsed+seconds});
   return true;
  });
 }
 _failure(cooldownMs=0){
  this.store.transaction(()=>{
   const current=this.store.getSetting(HEALTH,{})||{},failures=Math.min(99,(current.failures||0)+1);
   this.store.setSetting(HEALTH,{failures,disabledUntil:cooldownMs?this.clock()+cooldownMs:failures>=5?this.clock()+3600000:0});
  });
 }
 async transcribe({bytes,mime,durationSec,signal=null}={}){
  if(!Buffer.isBuffer(bytes)||bytes.length<64||bytes.length>MAX_BYTES||
     !allowedMimes.has(String(mime).split(';')[0])||!Number.isSafeInteger(durationSec)||durationSec<1||durationSec>MAX_SECONDS)return null;
  const key=this._key();if(!key||!this._reserve(durationSec))return null;
  const type=String(mime).split(';')[0],ext=type==='audio/ogg'||type==='audio/opus'?'ogg':type==='audio/mpeg'?'mp3':type==='audio/mp4'?'m4a':type==='audio/webm'?'webm':'wav';
  const form=new FormData();
  form.append('file',new Blob([bytes],{type}), 'voice.'+ext);
  form.append('model',MODEL);form.append('language','pt');form.append('response_format','json');
  const timeout=AbortSignal.timeout(30000),combined=signal?AbortSignal.any([signal,timeout]):timeout;
  try{
   const response=await this.fetcher(BASE+'/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,redirect:'error',signal:combined});
   if(!response.ok){this._failure(response.status===429?3600000:0);return null;}
   const result=await response.json(),text=String(result?.text||'').trim();
   if(!text||text.length>2500){this._failure();return null;}
   this.store.setSetting(HEALTH,{failures:0,disabledUntil:0});
   return text;
  }catch{this._failure();return null;}
 }
}
