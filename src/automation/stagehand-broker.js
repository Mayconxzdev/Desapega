import http from 'node:http';
import {randomBytes,timingSafeEqual} from 'node:crypto';
export async function createStagehandBroker({model,owned,fetcher,endpoint='http://127.0.0.1:11434',signal}){
 if(typeof fetcher!=='function'||await owned()!==true||signal?.aborted)throw Error('Managed runtime unavailable');
 const url=new URL(endpoint);if(!['http://127.0.0.1:11434','http://127.0.0.1:11435'].includes(url.origin)||url.username||url.password)throw Error('Invalid managed endpoint');
 const token=randomBytes(32).toString('hex');let calls=0,closed=false;
 const server=http.createServer(async(req,res)=>{
  const reply=(status,value)=>{if(!res.writableEnded){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));}};
  try{
   const given=String(req.headers.authorization||'');
   if(closed||req.method!=='POST'||req.url!=='/api/chat'||given.length!==71||!timingSafeEqual(Buffer.from(given),Buffer.from('Bearer '+token)))return reply(403,{error:'Denied'});
   if(++calls>4)return reply(429,{error:'Limit'});
   let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>128000){reply(413,{error:'Too large'});req.destroy();return;}}
   const b=JSON.parse(raw);
   if(b.model!==model||b.stream!==false||!Array.isArray(b.messages)||b.messages.length>21||b.messages.some(m=>!['system','user','assistant'].includes(m?.role)||typeof m.content!=='string')||!b.format||typeof b.format!=='object'||Array.isArray(b.format))return reply(400,{error:'Invalid request'});
   if(await owned()!==true||signal?.aborted)return reply(503,{error:'Runtime unavailable'});
   const abort=AbortSignal.timeout(15000);
   const r=await fetcher(new URL('/api/chat',url),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model,messages:b.messages,format:b.format,stream:false,think:false,options:{temperature:0,num_predict:256,num_ctx:8192}}),redirect:'error',signal:signal?AbortSignal.any([signal,abort]):abort});
   if(!r.ok||await owned()!==true)return reply(502,{error:'Inference failed'});
   const data=await r.json();if(data.model!==model||typeof data.message?.content!=='string'||data.message.content.length>16000)return reply(502,{error:'Identity mismatch'});
   reply(200,{model,message:{content:data.message.content}});
  }catch{reply(502,{error:'Inference failed'});}
 });
 server.requestTimeout=17000;server.headersTimeout=3000;server.maxConnections=2;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const close=async()=>{if(closed)return;closed=true;signal?.removeEventListener('abort',abortHandler);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));};
 const abortHandler=()=>{void close();};signal?.addEventListener('abort',abortHandler,{once:true});if(signal?.aborted){await close();throw Error('Cancelled');}
 return {url:'http://127.0.0.1:'+server.address().port,token,close};
}
