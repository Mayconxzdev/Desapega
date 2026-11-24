import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// Dedicated SQLite file holds an OS-backed exclusive transaction; it is never deleted.
// The JSON file remains compatible with earlier releases and provides diagnostic ownership.
const readOwner=lockPath=>{try{return JSON.parse(fs.readFileSync(lockPath,'utf8'));}catch{return null;}};
const alive=pid=>{
 if(!Number.isSafeInteger(pid)||pid<=0)return false;
 try{process.kill(pid,0);return true;}catch(error){return error.code!=='ESRCH';}
};
export function acquireProcessLease(dataDir,{lockFileName='desapega.lock'}={}){
 if(path.basename(lockFileName)!==lockFileName||!lockFileName)throw Error('Nome de lock inválido');
 const root=path.resolve(dataDir);fs.mkdirSync(root,{recursive:true,mode:0o700});
 const lockPath=path.join(root,lockFileName),dbPath=lockPath+'.sqlite';
 const denied=()=>({acquired:false,pid:readOwner(lockPath)?.pid??null,lockPath,release:()=>{}});
 let db;
 try{
  db=new DatabaseSync(dbPath);db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE;');
 }catch(error){try{db?.close();}catch{}if(error.errcode===5||error.errcode===6||/database is locked|database table is locked/i.test(error.message))return denied();throw error;}
 const unlock=()=>{try{db.exec('ROLLBACK');}finally{db.close();}};
 const token=randomUUID();
 try{
  if(fs.existsSync(lockPath)){
   const owner=readOwner(lockPath);
   // An unreadable legacy lock is ambiguous. Do not remove it while an old writer might be creating it.
   if(!owner||!Number.isSafeInteger(owner.pid)||owner.pid<=0||alive(owner.pid)){unlock();return denied();}
   fs.unlinkSync(lockPath);
  }
  const staging=lockPath+'.'+token+'.tmp';
  try{
   fs.writeFileSync(staging,JSON.stringify({pid:process.pid,token,startedAt:new Date().toISOString(),execPath:process.execPath}),{flag:'wx',mode:0o600});
   // Atomically publish a complete owner record; a crash cannot leave a half-written lock.
   fs.linkSync(staging,lockPath);
  }finally{try{fs.unlinkSync(staging);}catch{}}
 }catch(error){unlock();if(error.code==='EEXIST')return denied();throw error;}
 let released=false;
 return {acquired:true,pid:process.pid,lockPath,release(){
  if(released)return;released=true;
  try{const owner=readOwner(lockPath);if(owner?.pid===process.pid&&owner?.token===token)fs.unlinkSync(lockPath);}catch{}
  finally{unlock();}
 }};
}
