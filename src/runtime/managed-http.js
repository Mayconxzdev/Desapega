import http from 'node:http';
import net from 'node:net';
import { tcpConnectionOwnedBy } from './windows-tcp-owner.js';

const validPid=pid=>Number.isSafeInteger(Number(pid))&&Number(pid)>0;
export const VERIFIED_MANAGED_FETCH=Symbol.for('desapega.verifiedManagedFetch');
export const isVerifiedManagedFetch=fetcher=>fetcher?.[VERIFIED_MANAGED_FETCH]===true;
const abortError=signal=>signal?.reason instanceof Error?signal.reason:new Error('managed_runtime_request_aborted');
function responseLimit(pathname){
 if(pathname==='/api/version')return 32*1024;
 if(pathname==='/v1/models')return 256*1024;
 if(pathname==='/api/tags')return 2*1024*1024;
 if(pathname==='/api/pull')return 64*1024;
 if(pathname==='/api/chat'||pathname==='/v1/chat/completions')return 1024*1024;
 return 2*1024*1024;
}

function responseHeaders(source){
 const headers=new Headers();
 for(const [name,value] of Object.entries(source||{})){
  if(value===undefined)continue;
  if(Array.isArray(value)){for(const item of value)headers.append(name,String(item));}
  else headers.set(name,String(value));
 }
 return headers;
}

export function createVerifiedLoopbackFetch({
 port=11434,
 platform=process.platform,
 getOwnerPid=()=>null,
 isOwnerCurrent=()=>true,
 verifyConnection=tcpConnectionOwnedBy,
 connectionTimeoutMs=3000,
 maxRequestBytes=12*1024*1024,
}={}){
 if(!Number.isInteger(port)||port<1||port>65535)throw new Error('managed_runtime_invalid_port');
 if(typeof getOwnerPid!=='function'||typeof isOwnerCurrent!=='function'||typeof verifyConnection!=='function')throw new Error('managed_runtime_invalid_verifier');
 const verifiedLoopbackFetch=async function(input,init={}){
  const url=input instanceof URL?new URL(input.href):new URL(String(input));
  if(platform!=='win32'||url.protocol!=='http:'||url.hostname!=='127.0.0.1'||Number(url.port)!==port||url.username||url.password)
   throw new Error('managed_runtime_endpoint_rejected');
  const signal=init.signal;
  if(signal?.aborted)throw abortError(signal);
  const ownerPid=Number(await getOwnerPid());
  if(!validPid(ownerPid)||await isOwnerCurrent(ownerPid)!==true)throw new Error('managed_runtime_not_owned');
  const method=String(init.method||'GET').toUpperCase();
  const headers=new Headers(init.headers||{});
  headers.set('accept-encoding','identity');
  const body=init.body;
  if(body!==undefined&&typeof body!=='string'&&!Buffer.isBuffer(body)&&!(body instanceof Uint8Array))
   throw new Error('managed_runtime_body_type_rejected');
  if(headers.has('transfer-encoding'))throw new Error('managed_runtime_transfer_encoding_rejected');
  const requestBytes=body===undefined?0:typeof body==='string'?Buffer.byteLength(body):body.byteLength;
  if(requestBytes>maxRequestBytes)throw new Error('managed_runtime_request_too_large');
  const declaredRequestLength=headers.get('content-length');
  if(declaredRequestLength!==null&&Number(declaredRequestLength)!==requestBytes)throw new Error('managed_runtime_content_length_mismatch');
  if(body!==undefined)headers.set('content-length',String(requestBytes));
  const streamPull=init.streamResponse===true&&url.pathname==='/api/pull'&&method==='POST';
  const maxResponseBytes=responseLimit(url.pathname);

  return new Promise((resolve,reject)=>{
   const agent=new http.Agent({keepAlive:false,maxSockets:1,maxFreeSockets:0});
   let settled=false;
   let request=null;
   const cleanup=()=>{
    signal?.removeEventListener('abort',onAbort);
    agent.destroy();
   };
   const finish=(error,response)=>{
    if(settled)return;
    settled=true;cleanup();
    if(error)reject(error);else resolve(response);
   };
   const onAbort=()=>request?.destroy(abortError(signal));

   agent.createConnection=(_options,callback)=>{
    const socket=net.connect({host:url.hostname,port});
    let connected=false;
    const timer=setTimeout(()=>complete(new Error('managed_runtime_connection_timeout')),connectionTimeoutMs);
    timer.unref?.();
    const onSocketAbort=()=>complete(abortError(signal));
    const complete=error=>{
     if(connected)return;
     connected=true;clearTimeout(timer);signal?.removeEventListener('abort',onSocketAbort);
     if(error){socket.destroy();callback(error);return;}
     callback(null,socket);
    };
    socket.once('error',complete);
    socket.once('connect',()=>{
     void (async()=>{
      if(signal?.aborted)throw abortError(signal);
      if(await isOwnerCurrent(ownerPid)!==true)throw new Error('managed_runtime_owner_changed');
      if(socket.remoteAddress!=='127.0.0.1'||socket.remotePort!==port||!Number.isInteger(socket.localPort))
       throw new Error('managed_runtime_connection_endpoint_mismatch');
      const tuple={localAddress:socket.remoteAddress,localPort:port,remoteAddress:socket.localAddress,remotePort:socket.localPort};
      if(await verifyConnection(ownerPid,tuple)!==true)throw new Error('managed_runtime_connection_owner_unverified');
      if(await isOwnerCurrent(ownerPid)!==true)throw new Error('managed_runtime_owner_changed');
      complete(null);
     })().catch(complete);
    });
    if(signal)signal.addEventListener('abort',onSocketAbort,{once:true});
    return undefined;
   };

   signal?.addEventListener('abort',onAbort,{once:true});
   request=http.request(url,{method,headers:Object.fromEntries(headers.entries()),agent,maxHeaderSize:16*1024});
   request.once('error',error=>finish(error));
   request.once('response',response=>{
    if(init.redirect==='error'&&response.statusCode>=300&&response.statusCode<400){
     response.destroy();finish(new Error('managed_runtime_redirect_rejected'));return;
    }
    const encoding=response.headers['content-encoding'];
    if(encoding&&String(encoding).toLowerCase()!=='identity'){
     response.destroy();finish(new Error('managed_runtime_content_encoding_rejected'));return;
    }
    const streaming=streamPull&&response.statusCode===200;
    const limit=streaming?16*1024*1024:maxResponseBytes;
    const declaredResponseLength=Number(response.headers['content-length']);
    if(Number.isFinite(declaredResponseLength)&&declaredResponseLength>limit){
     response.destroy();finish(new Error('managed_runtime_response_too_large'));return;
    }
    if(streaming){
     let done=false,controller,bytes=0;
     const finishStream=error=>{
      if(done)return;done=true;
      if(error){response.destroy();controller.error(error);}else controller.close();
      cleanup();
     };
     const stream=new ReadableStream({
      start(c){
       controller=c;response.pause();
       response.on('data',chunk=>{
        if(done)return;
        bytes+=chunk.length;
        if(bytes>limit){finishStream(new Error('managed_runtime_response_too_large'));return;}
        controller.enqueue(new Uint8Array(chunk));if(controller.desiredSize<=0)response.pause();
       });
       response.once('end',()=>finishStream(null));
       response.once('aborted',()=>finishStream(new Error('managed_runtime_response_aborted')));
       response.once('error',finishStream);response.once('close',()=>{if(!done)finishStream(new Error('managed_runtime_response_closed'));});
       request.once('error',finishStream);
      },
      pull(){if(!done)response.resume();},
      cancel(){if(!done){done=true;response.destroy();cleanup();}}
     },{highWaterMark:65536,size:chunk=>chunk.byteLength});
     settled=true;resolve(new Response(stream,{status:200,statusText:response.statusMessage||'',headers:responseHeaders(response.headers)}));
     if(signal?.aborted)finishStream(abortError(signal));
     return;
    }
    const chunks=[];let bytes=0;
    response.on('data',chunk=>{
     bytes+=chunk.length;
     if(bytes>maxResponseBytes){response.destroy();finish(new Error('managed_runtime_response_too_large'));return;}
     chunks.push(chunk);
    });
    response.once('aborted',()=>finish(new Error('managed_runtime_response_aborted')));
    response.once('error',error=>finish(error));
    response.once('end',()=>{
     const status=response.statusCode||500;
     const payload=status===204||status===304?null:Buffer.concat(chunks);
     finish(null,new Response(payload,{status,statusText:response.statusMessage||'',headers:responseHeaders(response.headers)}));
    });
   });
   if(body===undefined)request.end();else request.end(body);
  });
 };
 Object.defineProperty(verifiedLoopbackFetch,VERIFIED_MANAGED_FETCH,{value:true});
 return verifiedLoopbackFetch;
}
