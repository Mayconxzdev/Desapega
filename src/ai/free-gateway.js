import { randomUUID } from 'node:crypto';
import { QuotaLedger } from './quota-ledger.js';
import { selectDegradation } from './degrade.js';

const ENDPOINT = 'http://127.0.0.1:20128/v1/chat/completions';
const safeText = value => typeof value === 'string' && value.length <= 8000 &&
  !/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{11,}\b|\b(?:cpf|imei|senha|password|token|minPriceCents|chave\s+pix)\b)/i.test(value);

export class FreeGateway {
  constructor({ store, fetcher = fetch, clock = Date.now, env = process.env } = {}) {
    this.store=store; this.fetcher=fetcher; this.clock=clock;
    this.ledger=store ? new QuotaLedger({store,clock}) : null;
    // Trusted startup configuration only. The local gateway itself must enforce free-only routing.
    this.provider=env.DESAPEGA_GATEWAY_PROVIDER || '';
    this.model=env.DESAPEGA_GATEWAY_MODEL || '';
    this.policy={costModel:env.DESAPEGA_GATEWAY_COST_MODEL,dailyRequests:Number(env.DESAPEGA_GATEWAY_DAILY_REQUESTS),dailyTokens:Number(env.DESAPEGA_GATEWAY_DAILY_TOKENS)};
  }
  configured() {
    return Boolean(this.ledger && /^[a-zA-Z0-9_.:/-]{1,160}$/.test(this.provider) && /^[a-zA-Z0-9_.:/-]{1,160}$/.test(this.model) && this.policy.costModel==='free' &&
      Number.isSafeInteger(this.policy.dailyRequests) && this.policy.dailyRequests>0 && Number.isSafeInteger(this.policy.dailyTokens) && this.policy.dailyTokens>0);
  }
  status(consent=false) {
    const configured=this.configured();
    const used=configured?this.ledger.usage(this.provider):null;
    const ratio=used?Math.max(used.requests/this.policy.dailyRequests,(used.tokensIn+used.tokensOut)/this.policy.dailyTokens):0;
    const quotaState=ratio>=0.95?'cutoff':ratio>=0.8?'last_resort':'normal';
    const health=this.store?.getSetting('ai.gateway.health',{})||{};
    return {configured,consent:consent===true,provider:configured?this.provider:null,model:configured?this.model:null,usage:used,quotaState,
      degradation:selectDegradation({consent,configured,failures:health.failures||0,quotaState,p95Ms:health.lastLatencyMs||0}),
      qualification:'not_homologated'};
  }
  async chat(messages,{consent=false,publicData=false,timeoutMs=12000,lastResort=false}={}) {
    if (!consent || !publicData || !this.configured()) return null;
    if (!Array.isArray(messages) || !messages.length || messages.length>8 ||
        !messages.every(m=>['system','user','assistant'].includes(m?.role)&&safeText(m.content))) return null;
    const maxTokensOut=220;
    const tokensIn=Buffer.byteLength(JSON.stringify(messages),'utf8');
    const reservation=this.ledger.reserve({id:randomUUID(),provider:this.provider,model:this.model,tokensIn,maxTokensOut,policy:this.policy,lastResort});
    if (!reservation.allowed) return null;
    const start=this.clock();
    try {
      const res=await this.fetcher(ENDPOINT,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:this.model,messages,max_tokens:maxTokensOut,temperature:0.2}),signal:AbortSignal.timeout(Math.max(100,Math.min(30000,timeoutMs))),redirect:'error'});
      if(!res.ok)throw Error('gateway_http');
      const body=await res.json();
      if(body.model!==this.model)throw Error('gateway_model_mismatch');
      const usage=body.usage;
      if(Number.isSafeInteger(usage?.prompt_tokens)&&usage.prompt_tokens>=0&&Number.isSafeInteger(usage?.completion_tokens)&&usage.completion_tokens>=0)this.ledger.settle(reservation.id,{tokensIn:usage.prompt_tokens,tokensOut:usage.completion_tokens});
      const text=body.choices?.[0]?.message?.content;
      if(typeof text!=='string'||!text.trim()||text.length>8000)throw Error('gateway_invalid_response');
      this.store.setSetting('ai.gateway.health',{failures:0,lastLatencyMs:Math.max(0,this.clock()-start)});
      return {provider:'cloud-gateway',model:this.model,text,fallback:false};
    } catch {
      const previous=this.store.getSetting('ai.gateway.health',{})||{};
      this.store.setSetting('ai.gateway.health',{failures:Math.min(100,(previous.failures||0)+1),lastLatencyMs:Math.max(0,this.clock()-start)});
      // A failed/unknown request may already have consumed tokens. Keep reservation.
      return null;
    }
  }
}
