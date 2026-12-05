const OPENROUTER_KEY='https://openrouter.ai/api/v1/key';
const OPENROUTER_CHAT='https://openrouter.ai/api/v1/chat/completions';
const GROQ_MODELS='https://api.groq.com/openai/v1/models';
const CLOUDFLARE_ACCOUNTS='https://api.cloudflare.com/client/v4/accounts/';

export function cloudAccountId(value){
  const id=typeof value==='string'?value.trim().toLowerCase():'';
  return /^[a-f0-9]{32}$/.test(id)?id:null;
}

function cloudflareAccountUrl(id){
  const safeId=cloudAccountId(id);
  return safeId?CLOUDFLARE_ACCOUNTS+safeId:null;
}

function parseWorkersFreePlan(data){
  if(data?.success!==true||!Array.isArray(data.result))return 'free_plan_unverified';
  const {total_count:total}=data.result_info??{};
  if(total!==undefined&&(!Number.isSafeInteger(total)||total!==data.result.length))return 'free_plan_unverified';
  const inactive=new Set(['cancelled','expired','failed']);
  const workers=data.result.filter(entry=>{
    if(inactive.has(String(entry?.state??'').toLowerCase()))return false;
    const {public_name:name,id,scope,sets}=entry?.rate_plan??{};
    return [name,id,scope,...(Array.isArray(sets)?sets:[])].some(value=>typeof value==='string'&&/\bworkers?\b/i.test(value.replace(/_/g,' ')));
  });
  if(workers.length!==1)return 'free_plan_unverified';
  const [plan]=workers;
  const tier=String(plan.rate_plan.public_name??'').trim().toLowerCase();
  if(tier==='workers paid'||(typeof plan.price==='number'&&plan.price>0))return 'ineligible_account';
  // A missing paid subscription is not proof of a free Workers subscription.
  if(tier!=='workers free'||plan.price!==0||!['provisioned','paid'].includes(String(plan.state).toLowerCase())||
    plan.rate_plan.is_contract===true||plan.rate_plan.externally_managed===true)return 'free_plan_unverified';
  return 'eligible';
}

export async function inspectCloudProvider(provider,credentials,{fetcher,signal}){
  if(!credentials?.key)return {state:'not_configured'};
  const accountUrl=provider.id==='cloudflare'?cloudflareAccountUrl(credentials.accountId):null;
  if(provider.id==='cloudflare'&&!accountUrl)return {state:'invalid_account'};
  const url=provider.id==='cloudflare'?accountUrl+'/subscriptions':provider.id==='groq'?GROQ_MODELS:OPENROUTER_KEY;
  try {
    const response=await fetcher(url,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+credentials.key},signal});
    if(!response.ok){
      if(response.status===401)return {state:'invalid_key'};
      if(response.status===403)return {state:provider.id==='cloudflare'?'free_plan_unverified':'invalid_key'};
      return {state:'unavailable'};
    }
    const json=await response.json();
    if(provider.id==='cloudflare')return {state:parseWorkersFreePlan(json)};
    if(provider.id==='groq'){
      // The public models API authenticates the key but does not attest billing tier.
      const available=json?.data?.some?.(model=>model?.id===provider.model&&model.active!==false);
      return {state:available?'free_plan_unverified':'model_unavailable'};
    }
    const {data}=json;
    if(data?.is_free_tier!==true||data.is_management_key===true||data.is_provisioning_key===true)return {state:'ineligible_account'};
    const remaining=data?.free_model_daily_requests?.remaining;
    if(!Number.isSafeInteger(remaining)||remaining<0)return {state:'quota_unknown'};
    return {state:remaining===0?'quota_exhausted':'eligible',remaining};
  } catch {return {state:'unavailable'};}
}

export function cloudInferenceRequest(provider,credentials,messages,maxTokens){
  if(provider.id==='groq')return null;
  const common={model:provider.model,messages,max_tokens:maxTokens,temperature:0};
  if(provider.id==='cloudflare'){
    const accountUrl=cloudflareAccountUrl(credentials.accountId);
    return accountUrl?{url:accountUrl+'/ai/v1/chat/completions',body:{...common,reasoning_effort:'low'}}:null;
  }
  return {url:OPENROUTER_CHAT,body:{...common,provider:{max_price:{prompt:0,completion:0,request:0},data_collection:'deny'}}};
}
