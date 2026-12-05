export const PROVIDER_CONNECT=Object.freeze({
  id:'openrouter',
  label:'OpenRouter',
  model:'google/gemma-4-26b-a4b-it:free',
  license:'Apache-2.0',
  signup:'https://openrouter.ai/keys',
  pricing:'https://openrouter.ai/google/gemma-4-26b-a4b-it:free',
  regex:'^sk-or-v1-[A-Za-z0-9_-]{16,200}$',
  test:'/api/ai/free-cloud/test',
  requiresAccountId:false,
  oauth:true,
  availability:'requires_free_tier',
});

export const FREE_CLOUD_PROVIDERS=Object.freeze([
  PROVIDER_CONNECT,
  Object.freeze({
    id:'cloudflare',
    label:'Cloudflare Workers AI',
    model:'@cf/openai/gpt-oss-20b',
    license:'Apache-2.0',
    signup:'https://dash.cloudflare.com/profile/api-tokens',
    pricing:'https://developers.cloudflare.com/workers-ai/platform/pricing/',
    regex:'^[A-Za-z0-9_-]{32,128}$',
    requiresAccountId:true,
    oauth:false,
    availability:'requires_free_tier',
  }),
  Object.freeze({
    id:'groq',
    label:'GroqCloud',
    model:'openai/gpt-oss-20b',
    license:'Apache-2.0',
    signup:'https://console.groq.com/keys',
    pricing:'https://console.groq.com/docs/rate-limits',
    regex:'^gsk_[A-Za-z0-9_-]{16,200}$',
    requiresAccountId:false,
    oauth:false,
    availability:'free_plan_unverified',
  }),
]);

export function freeCloudProvider(id){
  return FREE_CLOUD_PROVIDERS.find(provider=>provider.id===id)??null;
}

export function providerKey(value,id='openrouter'){
  const provider=freeCloudProvider(id);
  const key=typeof value==='string'?value.trim():'';
  return provider&&new RegExp(provider.regex).test(key)?key:null;
}

export function providerHealth(health={},now=Date.now()){
  const failures=Number.isSafeInteger(health.failures)?Math.max(0,health.failures):0;
  const disabled=failures>=5&&health.retryAt>now;
  return {
    failures:disabled?failures:Math.min(failures,4),
    disabled,
    retryAt:disabled?health.retryAt:null,
  };
}
