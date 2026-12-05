import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {appConfig,acquireInstanceLock} from '../config.js';
import {Store} from '../store.js';
import {accountQualificationRefs,artifactDigest,verifyTechnicalArtifact,recordQualification,runtimeReleaseId} from './evidence.js';
import {recordIncident,reviewIncident} from './gate.js';

export function applyAutonomyAdmin(store,command,args,{releaseId=runtimeReleaseId()}={}){
 if(command==='autonomy-account-refs'&&args.length===0)return {accountRefs:accountQualificationRefs(store)};
 if(command==='autonomy-evidence'&&args.length===2){
  const record=JSON.parse(fs.readFileSync(args[0],'utf8'));
  if(artifactDigest(args[1])!==record.artifactSha256)throw Error('artifact_digest_mismatch');
  if(record.kind==='technical')verifyTechnicalArtifact(record,args[1]);
  return {evidence_ref:recordQualification(store,record,{releaseId})};
 }
 if(command==='autonomy-incident'&&args.length===2){
  const [type,file]=args,ref=artifactDigest(file);
  return {recorded:recordIncident(store,{type,ref}),ref};
 }
 if(command==='autonomy-review-incident'&&args.length===3){
  const [type,ref,file]=args;
  return {reviewed:reviewIncident(store,{type,ref,reviewRef:artifactDigest(file)})};
 }
 throw Error('invalid_autonomy_admin_command');
}

// Standalone local host utility. The app must be closed; no HTTP/LLM caller
// has this authority. The explicit data directory is resolved as usual.
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const config=appConfig(),lease=acquireInstanceLock(config.dataDir);
 if(!lease.acquired)throw Error('Feche o Desapega antes de importar evidencias.');
 let store;
 try{
  store=new Store(config.dataDir);
  console.log(JSON.stringify(applyAutonomyAdmin(store,process.argv[2],process.argv.slice(3))));
 }finally{try{store?.close();}finally{lease.release();}}
}
