import { encryptSecret, decryptSecret } from '../security.js';

export const FREE_CLOUD_MODEL = 'openrouter/free';
const KEY = 'ai.freeCloud.openrouter.key';
const LEDGER = 'ai.freeCloud.ledger';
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
  }
  configure(rawKey) {
    if (!this.store) throw new Error('Store obrigatório');
    if (rawKey === null || rawKey === '') {
      this.store.deleteSetting(KEY);
      return;
    }
    if (typeof rawKey !== 'string' || !/^sk-or-v1-[A-Za-z0-9_-]{16,200}$/.test(rawKey.trim())) {
      throw new Error('Chave OpenRouter inválida');
    }
    this.store.setSetting(KEY, encryptSecret(rawKey.trim(), {dataDir:this.dataDir}));
  }
  status() {
    const raw = this.store?.getSetting(LEDGER,{}) || {};
    const now=this.clock();
    return {configured: Boolean(this.store?.getSetting(KEY,null)), model: FREE_CLOUD_MODEL,
      dailyRequests: raw.day===utcDay(now)?raw.count:0, dailyLimit:MAX_DAILY,
      cooldownUntil: Number(raw.cooldownUntil)||0};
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
  async chat(messages,{signal,timeoutMs=12000}={}) {
    // Deliberately text-only classification. No screenshots, photos, tools or arbitrary prompts.
    if(!Array.isArray(messages)||messages.length!==2||messages[0]?.role!=='system'||messages[1]?.role!=='user'||
      typeof messages[0].content!=='string'||typeof messages[1].content!=='string'||
      messages[0].content.length>1000||messages[1].content.length>750) return null;
    const buyer=messages[1].content;
    if(/https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b(?:cpf|imei|senha|token|cookie|chave\s+pix|telefone|whatsapp|rua|avenida)\b|\b\d{8,}\b/i.test(buyer))return null;
    if(signal?.aborted)return null;
    let key;
    try { key=decryptSecret(this.store?.getSetting(KEY,null),{dataDir:this.dataDir}); } catch { return null; }
    if(typeof key!=='string'||!key||!this.#reserve())return null;
    try {
      const timeout=AbortSignal.timeout(Math.max(1,Math.min(15000,Number(timeoutMs)||12000)));
      const res=await this.fetcher(URL,{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        signal:signal?AbortSignal.any([signal,timeout]):timeout,
        body:JSON.stringify({model:FREE_CLOUD_MODEL,messages,max_tokens:MAX_OUTPUT,
          temperature:0,provider:{max_price:{prompt:0,completion:0,request:0},data_collection:'deny'}})});
      if(!res.ok){ if(res.status===429)this.#cooldown(60000);else if([401,402,403].includes(res.status))this.#cooldown(3600000);return null; }
      const body=await res.json();
      if(body?.usage?.cost!=null && Number(body.usage.cost)!==0){this.#cooldown(86400000);return null;}
      const text=body?.choices?.[0]?.message?.content;
      if(typeof text!=='string'||!text.trim()||text.length>1000)return null;
      return {provider:'free-cloud',model:FREE_CLOUD_MODEL,text:text.trim(),fallback:false};
    } catch { return null; }
  }
}
