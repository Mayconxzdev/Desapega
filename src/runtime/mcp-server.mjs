import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const roles = Object.freeze({
  vendedor:['task.status','listing.status'],
  produtor:['task.status'],
  publicador:['task.status','listing.status','session.health'],
  negociador:['task.status','listing.status'],
  supervisor:['task.status','listing.status','session.health'],
  vigia:['task.status','session.health'],
  auditor:['task.status','listing.status'],
});
const descriptions = Object.freeze({
  'task.status':'Read the current local task state for this scoped job.',
  'listing.status':'Read local listing state for the scoped product and platform; not proof of an external effect.',
  'session.health':'Read the stored local session status; not a live authentication check.',
});
const protocols = ['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const idPattern=/^[a-zA-Z0-9_-]{1,100}$/;
const maxFrame=65536;

function compact(value){
  const text=JSON.stringify(value);
  if(Buffer.byteLength(text,'utf8')>800)throw Error('result_too_large');
  return {content:[{type:'text',text}]};
}

export function createScopedActionHub({db,role,jobId}){
  if(!Object.hasOwn(roles,role)||!idPattern.test(String(jobId||'')))throw Error('invalid_scope');
  const allowed=roles[role];
  const task=()=>db.prepare('SELECT id,product_id,platform,kind,status,attempts FROM jobs WHERE id=?').get(jobId);
  if(!task())throw Error('scope_not_found');
  return {
    list:()=>allowed.map(name=>({name,description:descriptions[name],inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}})),
    call(name,args={}){
      if(!allowed.includes(name)||!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)throw Error('tool_scope_denied');
      const job=task();
      if(!job)throw Error('scope_not_found');
      if(name==='task.status')return compact({status:job.status,kind:job.kind,platform:job.platform,attempts:job.attempts});
      if(name==='listing.status'){
        const listing=job.product_id?db.prepare('SELECT status,external_url FROM listings WHERE product_id=? AND platform=?').get(job.product_id,job.platform):null;
        return compact({platform:job.platform,status:listing?.status||'missing',hasExternalUrl:Boolean(listing?.external_url),externalVerification:false,scope:'local_record'});
      }
      if(name==='session.health'){
        const account=db.prepare('SELECT status,last_checked_at FROM accounts WHERE platform=?').get(job.platform);
        return compact({platform:job.platform,status:account?.status||'disconnected',lastCheckedAt:account?.last_checked_at||null,scope:'local_record'});
      }
      throw Error('tool_scope_denied');
    },
  };
}

export function createMcpHandler(hub){
  let initialized=false, ready=false;
  return request=>{
    if(!request||request.jsonrpc!=='2.0'||typeof request.method!=='string')return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}};
    const id=request.id;
    if(id!==undefined&&id!==null&&!['string','number'].includes(typeof id))return {jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request id'}};
    const result=value=>({jsonrpc:'2.0',id,result:value});
    const error=(code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
    if(request.method==='notifications/initialized'){if(initialized)ready=true;return null;}
    if(id===undefined)return null;
    if(request.method==='initialize'){
      if(initialized)return error(-32600,'Already initialized');
      initialized=true;
      const protocolVersion=protocols.includes(request.params?.protocolVersion)?request.params.protocolVersion:protocols[0];
      return result({protocolVersion,capabilities:{tools:{}},serverInfo:{name:'desapega-action-hub',version:'1.0.0'}});
    }
    if(request.method==='ping')return result({});
    if(!ready)return error(-32000,'Not initialized');
    if(request.method==='tools/list')return result({tools:hub.list()});
    if(request.method==='tools/call'){
      try{return result(hub.call(request.params?.name,request.params?.arguments??{}));}
      catch{return result({isError:true,content:[{type:'text',text:'Tool rejected: invalid or out-of-scope operation.'}]});}
    }
    return error(-32601,'Method not found');
  };
}

function main(){
  const home=process.env.DESAPEGA_HOME;
  if(!home||!path.isAbsolute(home))throw Error('trusted_home_required');
  const db=new DatabaseSync(path.join(home,'desapega.sqlite'),{readOnly:true});
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000;');
  const handler=createMcpHandler(createScopedActionHub({db,role:process.env.DESAPEGA_ACTION_ROLE,jobId:process.env.DESAPEGA_ACTION_JOB_ID}));
  // Limit input before readline would retain an unbounded frame.
  let buffer='',discard=false;
  process.stdin.setEncoding('utf8');
  process.stdin.on('data',chunk=>{
    for(const part of chunk.split(/(?<=\n)/)){
      if(!discard){
        buffer+=part;
        if(Buffer.byteLength(buffer,'utf8')>maxFrame){buffer='';discard=true;}
      }
      if(!part.endsWith('\n'))continue;
      if(!discard){
        let reply;
        try{reply=handler(JSON.parse(buffer));}catch{reply={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}};}
        if(reply)process.stdout.write(JSON.stringify(reply)+'\n');
      }else process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Frame too large'}})+'\n');
      buffer='';discard=false;
    }
  });
  process.stdin.on('end',()=>db.close());
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  try{main();}catch{process.stderr.write('Desapega Action Hub: scope or local database unavailable.\n');process.exitCode=1;}
}
