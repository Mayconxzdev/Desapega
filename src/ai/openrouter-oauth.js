import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const AUTH_URL='https://openrouter.ai/auth';
const EXCHANGE_URL='https://openrouter.ai/api/v1/auth/keys';
const nonce=()=>randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const reply=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'",'Connection':'close','X-Content-Type-Options':'nosniff'});res.end(body);};

/** A single short-lived, loopback-only authorization. Secrets never leave the backend. */
export class OpenRouterOAuth {
  constructor({connect,fetcher=fetch,ttlMs=300000}={}) {
    if(typeof connect!=='function')throw new TypeError('connect obrigatório');
    this.connect=connect;this.fetcher=fetcher;this.ttlMs=Math.max(1000,Math.min(600000,ttlMs));
    this.active=null;this.last={state:'idle'};
  }
  status(){return {...this.last};}
  #finish(entry,state,details={}){
    if(this.active!==entry)return;
    this.active=null;clearTimeout(entry.timer);entry.controller.abort();entry.verifier=null;entry.state=null;
    entry.server.close();entry.server.closeIdleConnections?.();
    this.last={state,...details};
  }
  cancel(){if(this.active)this.#finish(this.active,'cancelled');return this.status();}
  async start(){
    if(this.active)return this.active.url?{...this.status(),authorizationUrl:this.active.url}:this.status();
    // OpenRouter may replace callback query parameters and omits state on denial.
    // A random path binds both responses to the attempt independently of that query.
    const entry={verifier:nonce(),state:nonce(),path:'/api/ai/oauth/callback/'+nonce(),controller:new AbortController(),url:null};
    const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},(req,res)=>{void this.#callback(entry,req,res);});
    entry.server=server;server.maxConnections=8;this.active=entry;this.last={state:'starting'};
    try{
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
      server.unref();
      if(this.active!==entry){server.close();return this.status();}
      entry.host='127.0.0.1:'+server.address().port;
      const url=new URL(AUTH_URL);
      const callback=new URL(entry.path,'http://'+entry.host);
      url.search=new URLSearchParams({callback_url:callback.href,state:entry.state,
        code_challenge:createHash('sha256').update(entry.verifier).digest('base64url'),code_challenge_method:'S256',
        key_label:'Desapega',expiration:'never'}).toString();
      entry.url=url.href;this.last={state:'awaiting'};
      entry.timer=setTimeout(()=>this.#finish(entry,'expired'),this.ttlMs);entry.timer.unref();
      return {...this.status(),authorizationUrl:entry.url};
    }catch{this.#finish(entry,'unavailable');return this.status();}
  }
  async #callback(entry,req,res){
    let url;
    try{url=new URL(req.url,'http://'+entry.host);}catch{return reply(res,400,'Solicitação inválida.');}
    if(this.active!==entry||req.method!=='GET'||req.headers.host!==entry.host||url.origin!=='http://'+entry.host||url.pathname!==entry.path||req.socket.remoteAddress!=='127.0.0.1'||this.last.state!=='awaiting')return reply(res,404,'Solicitação não encontrada.');
    const code=url.searchParams.get('code');
    if(url.searchParams.getAll('error').length===1&&!url.searchParams.has('code')){
      const states=url.searchParams.getAll('state');
      if(states.length>1||(states.length===1&&!equal(states[0],entry.state)))return reply(res,400,'Autorização inválida. Volte ao Desapega.');
      reply(res,200,'Autorização cancelada. Volte ao Desapega.');this.#finish(entry,'denied');return;
    }
    if(url.searchParams.has('error')||url.searchParams.getAll('state').length!==1||!equal(url.searchParams.get('state'),entry.state)||url.searchParams.getAll('code').length!==1||typeof code!=='string'||!code||code.length>1024||/\s/.test(code))return reply(res,400,'Autorização inválida. Volte ao Desapega.');
    this.last={state:'exchanging'};reply(res,200,'Autorização recebida. Volte ao Desapega para conferir o resultado.');
    try{
      const signal=AbortSignal.any([entry.controller.signal,AbortSignal.timeout(15000)]);
      const result=await this.fetcher(EXCHANGE_URL,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({code,code_verifier:entry.verifier,code_challenge_method:'S256'})});
      if(!result.ok)throw Error('exchange failed');
      const {key}=await result.json();
      if(this.active!==entry||signal.aborted)return;
      const connected=await this.connect(key,{signal});
      if(this.active!==entry)return;
      const state=['eligible','quota_exhausted','ineligible_account','quota_unknown','invalid_key','unavailable'].includes(connected?.state)?connected.state:'unavailable';
      this.#finish(entry,state);
    }catch{this.#finish(entry,'unavailable');}
  }
}
