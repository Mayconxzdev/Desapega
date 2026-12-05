export const PROVIDER_CONNECT=Object.freeze({
  id:'openrouter',
  signup:'https://openrouter.ai/keys',
  regex:'^sk-or-v1-[A-Za-z0-9_-]{16,200}$',
  test:'/api/ai/free-cloud/test',
});

const keyPattern=new RegExp(PROVIDER_CONNECT.regex);
export function providerKey(value){
  const key=typeof value==='string'?value.trim():'';
  return keyPattern.test(key)?key:null;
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
