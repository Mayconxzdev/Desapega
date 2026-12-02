import {createServer} from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {cloudClassificationRequest,parseBuyerCategory} from './buyer-agent-contract.js';

export const OPENCLAW_VERSION='2026.11.13';
const MODEL='desapega-classification';
const AGENT='desapega-classifier';
const markerPrefix='DESAPEGA_JOB:';
const random=()=>randomBytes(32).toString('base64url');
const secureEqual=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const validSecret=s=>typeof s==='string'&&s.length>=32&&s.length<=128&&/^[A-Za-z0-9_-]+$/.test(s);
const validPort=p=>Number.isInteger(p)&&p>1024&&p<=65535;
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close'});res.end(JSON.stringify(data));};
function contentText(content){if(typeof content==='string')return content;return Array.isArray(content)?content.filter(p=>p?.type==='text'&&typeof p.text==='string').map(p=>p.text).join('\n'):'';}
async function readBody(req){let n=0;const chunks=[];for await(const b of req){n+=b.length;if(n>256*1024)throw Error('body_too_large');chunks.push(b);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
function completion(res,category,stream){
 const id='chatcmpl-'+random(),created=Math.floor(Date.now()/1000);
 if(stream===true){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'close'});
   const send=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({id,object:'chat.completion.chunk',created,model:MODEL,choices:[{index:0,delta,finish_reason}]})+'\n\n');
   send({role:'assistant'});send({content:category});send({},'stop');res.end('data: [DONE]\n\n');return;
 }
 json(res,200,{id,object:'chat.completion',created,model:MODEL,choices:[{index:0,message:{role:'assistant',content:category},finish_reason:'stop'}],usage:{prompt_tokens:0,completion_tokens:0,total_tokens:0}});
}

/** An experimental single-job bridge. No tools, account credentials, product data, or arbitrary provider prompts. */
export class OpenClawBridge {
 constructor({gatewayPort,gatewayToken,infer,fetcher=fetch}={}){
   if(!validPort(gatewayPort)||!validSecret(gatewayToken)||typeof infer!=='function')throw TypeError('Invalid bridge configuration');
   this.gatewayPort=gatewayPort;this.gatewayToken=gatewayToken;this.infer=infer;this.fetcher=fetcher;
   this.relayToken=random();this.server=null;this.pending=null;
 }
 async start(){
   if(this.server)throw Error('Relay already started');
   const server=createServer({maxHeaderSize:8192,requestTimeout:20000,headersTimeout:5000},(req,res)=>{void this.handle(req,res).catch(()=>{if(!res.headersSent)json(res,500,{error:'relay_failure'});else res.destroy();});});
   server.maxConnections=8;this.server=server;
   try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});}catch(e){this.server=null;throw e;}
   return {baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',apiKey:this.relayToken};
 }
 async close(){
   if(this.pending)this.pending.controller.abort();this.pending=null;
   const server=this.server;this.server=null;
   if(server){server.closeAllConnections?.();await new Promise(resolve=>server.close(()=>resolve()));}
 }
 async handle(req,res){
   if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+this.server?.address()?.port||req.method!=='POST'||req.url!=='/v1/chat/completions')return json(res,404,{error:'not_found'});
   if(!secureEqual(req.headers.authorization,'Bearer '+this.relayToken))return json(res,401,{error:'unauthorized'});
   const job=this.pending;
   if(!job||job.used||job.controller.signal.aborted)return json(res,409,{error:'no_active_job'});
   let body;try{body=await readBody(req);}catch{return json(res,400,{error:'invalid_body'});}
   if(this.pending!==job||job.used||job.controller.signal.aborted)return json(res,409,{error:'no_active_job'});
   const userTexts=Array.isArray(body?.messages)?body.messages.filter(m=>m?.role==='user').map(m=>contentText(m.content)):[];
   const text=userTexts.join('\n');
   // The model-facing message is reconstructed from the trusted pending job, not the agent prompt.
   if(body?.model!==MODEL||!Array.isArray(body.messages))return json(res,400,{error:'invalid_job_model'});
   if((Array.isArray(body.tools)&&body.tools.length)||body.messages.some(m=>m?.role==='tool'||m?.tool_calls?.length))return json(res,400,{error:'invalid_job_tools'});
   // OpenClaw may wrap the user turn with runtime context. Authenticate the
   // exact opaque, one-use marker and reconstruct the original request; never
   // pass the wrapper or other caller-controlled content to inference.
   const marker=markerPrefix+job.id;
   const offset=text.indexOf(marker);
   if(offset<0||text.indexOf(marker,offset+marker.length)>=0||
      (offset>0&&/[A-Za-z0-9_:-]/.test(text[offset-1]))||
      /[A-Za-z0-9_-]/.test(text[offset+marker.length]||''))return json(res,400,{error:'invalid_job_marker',diagnostic:{roles:body.messages.map(m=>typeof m?.role==='string'?m.role.slice(0,16):'unknown').slice(0,20),userLengths:userTexts.map(t=>t.length).slice(0,20),prefixPresent:text.includes(markerPrefix),markerPresent:offset>=0,duplicate:offset>=0&&text.indexOf(marker,offset+marker.length)>=0,boundaryBefore:offset>0&&/[A-Za-z0-9_:-]/.test(text[offset-1]),boundaryAfter:offset>=0&&/[A-Za-z0-9_-]/.test(text[offset+marker.length]||'')}});
   job.used=true;
   try{
     const result=await this.infer(job.messages,{signal:job.controller.signal,timeoutMs:12000});
     const category=parseBuyerCategory(result?.text);
     if(this.pending!==job||job.controller.signal.aborted||!category||!['free-cloud','free-cloud-cache','lab-fixture'].includes(result?.provider))return json(res,503,{error:'inference_unavailable'});
     job.category=category;completion(res,category,body.stream);
   }catch{return json(res,503,{error:'inference_unavailable'});}
 }
 async classify(messages,{signal,timeoutMs=20000}={}){
   const request=cloudClassificationRequest(messages);
   if(!request||!this.server||this.pending||signal?.aborted)return null;
   const controller=new AbortController(), timeout=AbortSignal.timeout(Math.max(100,Math.min(30000,Number(timeoutMs)||20000)));
   const combined=signal?AbortSignal.any([signal,timeout,controller.signal]):AbortSignal.any([timeout,controller.signal]);
   const abort=()=>controller.abort();combined.addEventListener('abort',abort,{once:true});
   const job={id:random(),messages:request,controller,used:false,category:null};this.pending=job;
   try{
     const res=await this.fetcher('http://127.0.0.1:'+this.gatewayPort+'/v1/chat/completions',{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+this.gatewayToken,'Content-Type':'application/json'},signal:combined,body:JSON.stringify({model:'openclaw/'+AGENT,user:job.id,messages:[{role:'user',content:markerPrefix+job.id}],stream:false})});
     if(!res.ok||combined.aborted)return null;
     const data=await res.json(),category=parseBuyerCategory(data?.choices?.[0]?.message?.content);
     if(!job.used||!job.category||category!==job.category||combined.aborted)return null;
     return {provider:'openclaw-bridge',model:MODEL,text:category,fallback:false};
   }catch{return null;}finally{combined.removeEventListener('abort',abort);controller.abort();if(this.pending===job)this.pending=null;}
 }
}

export function buildOpenClawConfig({gatewayPort,gatewayToken,relay,workspace}){
 if(!validPort(gatewayPort)||!validSecret(gatewayToken)||!validSecret(relay?.apiKey)||typeof workspace!=='string'||!workspace)throw TypeError('Invalid configuration');
 const url=new URL(relay.baseUrl);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!validPort(Number(url.port))||url.pathname!=='/v1'||url.username||url.password||url.search||url.hash)throw TypeError('Invalid relay');
 return {gateway:{mode:'local',port:gatewayPort,bind:'loopback',auth:{mode:'token',token:gatewayToken,allowTailscale:false},tailscale:{mode:'off'},controlUi:{enabled:false},http:{endpoints:{chatCompletions:{enabled:true},responses:{enabled:false}}}},
  models:{mode:'replace',providers:{desapega:{baseUrl:relay.baseUrl,apiKey:relay.apiKey,api:'openai-completions',models:[{id:MODEL,name:'Desapega Classification',reasoning:false,input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:32768,maxTokens:220,compat:{supportsTools:false}}]}}},
  agents:{ownership:'explicit',defaults:{workspace,systemAgent:{agentId:AGENT},authInheritance:{agentId:AGENT},sessionStore:{agentId:AGENT},model:{primary:'desapega/'+MODEL,fallbacks:[]},skipBootstrap:true,maxConcurrent:1,timeoutSeconds:30},entries:{[AGENT]:{workspace}}},
  cron:{enabled:false,triggers:{enabled:false}},tools:{deny:['*'],elevated:{enabled:false}},browser:{enabled:false},plugins:{enabled:false}};
}
