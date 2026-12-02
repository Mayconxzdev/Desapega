import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import {createScopedActionHub,createMcpHandler} from './action-hub.mjs';
export {createScopedActionHub,createMcpHandler} from './action-hub.mjs';
const maxFrame=65536;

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
