// Only bounded, typed progress from the owned runtime leaves this module.
const MAX_BYTES=16*1024*1024,MAX_LINE=64*1024;
export function upgradeRequired(message){
 return typeof message==='string'&&/^pull model manifest:\s*412:/i.test(message)&&/requires a newer version of Ollama/i.test(message);
}
function pullFailure(code='download_failed'){const error=new Error('Model pull failed');error.code=code;return error;}
export async function readModelPull(response,onProgress=()=>{}){
 if(!response.ok||!response.body)throw pullFailure();
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let pending='',bytes=0,success=false,lines=0;
 const consume=line=>{
  if(!line.trim())return;
  if(line.length>MAX_LINE||success||++lines>100000)throw pullFailure();
  const item=JSON.parse(line);
  if(!item||typeof item!=='object'||Array.isArray(item))throw pullFailure();
  if(item.error)throw pullFailure(upgradeRequired(item.error)?'runtime_upgrade_required':'download_failed');
  if(typeof item.status!=='string'||item.status.length>1024)throw pullFailure();
  if(item.status==='success'){success=true;onProgress({phase:'verifying'});return;}
  let phase='working';
  if(/^pulling manifest$/i.test(item.status))phase='manifest';
  else if(/^pulling /i.test(item.status))phase='downloading';
  else if(/^verifying /i.test(item.status))phase='verifying';
  else if(/^writing manifest$/i.test(item.status))phase='finalizing';
  const total=item.total,completed=item.completed;
  const valid=Number.isSafeInteger(total)&&total>0&&Number.isSafeInteger(completed)&&completed>=0&&completed<=total;
  onProgress({phase,...(valid?{total,completed}:{})});
 };
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   bytes+=value.byteLength;if(bytes>MAX_BYTES)throw pullFailure();
   pending+=decoder.decode(value,{stream:true});
   let newline;
   while((newline=pending.indexOf('\n'))!==-1){const line=pending.slice(0,newline);pending=pending.slice(newline+1);consume(line);}
   if(pending.length>MAX_LINE)throw pullFailure();
  }
  pending+=decoder.decode();consume(pending);
  if(!success)throw pullFailure();
  return {status:'success'};
 }finally{await reader.cancel().catch(()=>{});}
}
