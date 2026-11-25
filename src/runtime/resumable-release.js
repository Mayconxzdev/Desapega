import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {acquireProcessLease} from './instance-lease.js';

const io=fs.promises;
const strongETag=value=>typeof value==='string'&&/^"[\x21\x23-\x7e]*"$/.test(value)&&value.length<=256;
const integer=value=>typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value))?Number(value):null;
const validRelease=r=>/^[0-9]+\.[0-9]+\.[0-9]+$/.test(r.version)&&/^[a-f0-9]{64}$/.test(r.sha256)&&Number.isSafeInteger(r.maxBytes)&&r.maxBytes>0;
function paths(cacheDir,release){
 if(!validRelease(release))throw Error('Release inválida');
 const base=path.join(cacheDir,release.version+'-'+release.sha256);
 return {part:base+'.part',meta:base+'.json'};
}
function regular(file){
 const st=fs.lstatSync(file,{throwIfNoEntry:false});
 if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1))throw Error('Cache de download inseguro');
 return st??null;
}
function readPartial(cacheDir,release){
 const p=paths(cacheDir,release),m=regular(p.meta),s=regular(p.part);
 if(!m||!s||m.size>4096||s.size<1||s.size>release.maxBytes)return null;
 let info;try{info=JSON.parse(fs.readFileSync(p.meta,'utf8'));}catch{return null;}
 if(info.release!==release.sha256||!Number.isSafeInteger(info.total)||info.total<1||info.total>release.maxBytes||s.size>info.total)return null;
 if(info.schema===2&&info.complete===true&&s.size===info.total)return {etag:null,total:info.total,bytes:s.size};
 if(info.schema!==1||!strongETag(info.etag))return null;
 return {etag:info.etag,total:info.total,bytes:s.size};
}
export function releaseDownloadProgress(cacheDir,release){
 try{
  const directory=fs.lstatSync(cacheDir,{throwIfNoEntry:false});
  if(!directory?.isDirectory()||directory.isSymbolicLink())return null;
  const partial=readPartial(cacheDir,release);
  return partial?{bytes:partial.bytes,total:partial.total,complete:partial.bytes===partial.total,verified:false}:null;
 }catch{return null;}
}
async function discard({part,meta}){
 // Only files created by this cache; no traversal or following symbolic links.
 regular(part);regular(meta);
 await io.rm(part,{force:true});await io.rm(meta,{force:true});
}
async function sha256(file){const hash=createHash('sha256');for await(const chunk of fs.createReadStream(file))hash.update(chunk);return hash.digest('hex');}
async function getResponse(url,{fetcher,signal,allowHost,headers}){
 for(let i=0;i<5;i++){
  if(!allowHost(url))throw Error('Origem de download não autorizada');
  const res=await fetcher(url,{signal,headers,redirect:'manual'});
  if([301,302,303,307,308].includes(res.status)){
   const next=res.headers.get('location');await res.body?.cancel();if(!next)throw Error('Redirecionamento inválido');url=new URL(next,url);continue;
  }
  return res;
 }
 throw Error('Redirecionamentos demais');
}
async function failResponse(res,message){await res.body?.cancel().catch(()=>{});throw Error(message);}
function responseSize(res,limit){
 const raw=res.headers.get('content-length'),size=raw===null?null:integer(raw);
 if(raw!==null&&(size===null||size===0||size>limit))return false;
 return size;
}

/** A partial file is never executable. Only the pinned full digest can expose
 * the archive to the caller. A lock excludes concurrent cache writers. */
export async function downloadResumableRelease(destination,{cacheDir,release,url,allowHost,fetcher=fetch,signal,retainComplete=false}){
 const directory=path.resolve(cacheDir);
 await io.mkdir(directory,{recursive:true,mode:0o700});
 const dirStat=await io.lstat(directory);
 if(!dirStat.isDirectory()||dirStat.isSymbolicLink())throw Error('Diretório de cache inseguro');
 const p=paths(directory,release);
 const lease=acquireProcessLease(directory,{lockFileName:'release-download.lock'});
 if(!lease.acquired)throw Error('Download do runtime já em andamento');
 try{
  if(fs.lstatSync(destination,{throwIfNoEntry:false}))throw Error('EEXIST: arquivo de destino já existe');
  let partial=readPartial(directory,release);
  if(!partial)await discard(p);
  const expose=async()=>{
   if(await sha256(p.part)!==release.sha256){await discard(p);throw Error('SHA-256 da release não confere');}
   const bytes=regular(p.part).size;
   // Retain the verified cache until the caller commits installation.
   // Metadata is not proof: every reuse hashes the complete archive again.
   if(retainComplete&&!readPartial(directory,release)){
    regular(p.meta);await io.rm(p.meta,{force:true});
    await io.writeFile(p.meta,JSON.stringify({schema:2,release:release.sha256,total:bytes,complete:true}),{flag:'wx',mode:0o600});
   }
   signal?.throwIfAborted();
   await io.copyFile(p.part,destination,fs.constants.COPYFILE_EXCL);
   if(!retainComplete)await discard(p);
   return {bytes,digest:release.sha256};
  };
  if(partial&&partial.bytes===partial.total)return await expose();

  const headers=new Headers({'accept-encoding':'identity'});
  if(partial){headers.set('range','bytes='+partial.bytes+'-');headers.set('if-range',partial.etag);}
  const res=await getResponse(url,{fetcher,signal,allowHost,headers});
  const encoding=res.headers.get('content-encoding');
  if(encoding&&encoding.toLowerCase()!=='identity')await failResponse(res,'Codificação incompatível com a verificação do arquivo');
  if(!res.body||![200,206].includes(res.status))await failResponse(res,'Download indisponível');
  const length=responseSize(res,release.maxBytes);
  if(length===false)await failResponse(res,'Arquivo excede limite ou tamanho inválido');
  let offset=0,expected=length,total=length,keep=false;
  if(res.status===206){
   const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get('content-range')||'');
   const start=integer(range?.[1]),end=integer(range?.[2]),size=integer(range?.[3]);
   if(!partial||start!==partial.bytes||size!==partial.total||end===null||end<start||end>=size||res.headers.get('etag')!==partial.etag||(length!==null&&length!==end-start+1)){
    await discard(p);await failResponse(res,'Intervalo ou versão do arquivo não confere');
   }
   offset=start;expected=end-start+1;total=size;keep=true;
  }else{
   // If-Range failed or Range was ignored: do not concatenate different versions.
   await discard(p);partial=null;
   const etag=res.headers.get('etag');
   keep=strongETag(etag)&&total!==null;
   if(keep)await io.writeFile(p.meta,JSON.stringify({schema:1,release:release.sha256,etag,total}),{flag:'wx',mode:0o600});
  }
  let bytes=0,invalid=false;
  let handle;
  try{
   handle=await io.open(p.part,offset?'a':'wx',0o600);
   const st=await handle.stat();if(st.size!==offset||!st.isFile()||st.nlink!==1){invalid=true;throw Error('Cache mudou durante a transferência');}
   // Write explicitly; the handle remains under this function's ownership.
   for await(const chunk of Readable.fromWeb(res.body,{signal})){
    if(offset+bytes+chunk.length>release.maxBytes||(expected!==null&&bytes+chunk.length>expected)){
     invalid=true;throw Error('Arquivo excede limite ou intervalo');
    }
    let written=0;
    while(written<chunk.length){
     signal?.throwIfAborted();
     const result=await handle.write(chunk,written,chunk.length-written,null);
     if(result.bytesWritten<1)throw Error('Falha na gravação do download');
     written+=result.bytesWritten;bytes+=result.bytesWritten;
    }
   }
   await handle.sync();
   await handle.close();handle=null;
   const size=regular(p.part).size;
   if(size!==offset+bytes||!size){invalid=true;throw Error('Tamanho de arquivo inválido');}
   if((expected!==null&&bytes!==expected)||(total!==null&&size!==total))throw Error('Download incompleto; retome a preparação');
   return await expose();
  }catch(error){
   await handle?.close().catch(()=>{});
   await res.body.cancel().catch(()=>{});
   const retained=readPartial(directory,release);
   if(invalid||!retained||(!keep&&!(retainComplete&&retained.bytes===retained.total)))await discard(p);
   throw error;
  }
 }finally{lease.release();}
}

/** Delete the matching completed cache only after installation is committed. */
export async function discardCompletedRelease(cacheDir,release){
 const directory=path.resolve(cacheDir),stat=fs.lstatSync(directory,{throwIfNoEntry:false});
 if(!stat?.isDirectory()||stat.isSymbolicLink())return false;
 const lease=acquireProcessLease(directory,{lockFileName:'release-download.lock'});
 if(!lease.acquired)return false;
 try{
  const partial=readPartial(directory,release);
  if(!partial||partial.bytes!==partial.total)return false;
  await discard(paths(directory,release));return true;
 }finally{lease.release();}
}
