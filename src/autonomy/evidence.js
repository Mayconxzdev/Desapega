import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {browserSessionDigest} from '../platforms/marketplace-permission-records.js';

const sha=value=>createHash('sha256').update(value).digest('hex');
const digestPattern=/^[a-f0-9]{64}$/;
const gatePattern=/^(?:C0[1-6]|D0[1-4]|A4-sample)$/;
const MAX_AGE=30*24*60*60*1000;

// Source and lockfile identity, independent of Git worktree/CRLF convention.
// Packaging injects the same fingerprint; an unknown build cannot be promoted.
export function sourceReleaseId(root){
 const hash=createHash('sha256');
 const files=[];
 const walk=rel=>{
  const full=path.join(root,rel);
  if(!fs.existsSync(full))throw Error('release_source_missing');
  if(fs.statSync(full).isDirectory()){
   for(const entry of fs.readdirSync(full).sort())if(!['__pycache__','.pytest_cache','node_modules'].includes(entry)&&!entry.endsWith('.pyc'))walk(path.join(rel,entry));
  }else files.push(rel.replaceAll('\\','/'));
 };
 for(const rel of ['src','tests','scripts','extensions','frontend/src','frontend/index.html','frontend/vite.config.js','frontend/package.json','frontend/package-lock.json','package.json','package-lock.json','src-tauri/src','src-tauri/build.rs','src-tauri/capabilities','src-tauri/icons','src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/tauri.conf.json'])walk(rel);
 for(const rel of files.sort()){
  let bytes=fs.readFileSync(path.join(root,rel));
  if(/\.(?:js|mjs|jsx|ts|tsx|json|toml|lock|rs|py|ps1|css|html|md|svg|yml|yaml)$/i.test(rel))bytes=Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
  hash.update(rel+'\0'+sha(bytes)+'\n');
 }
 return hash.digest('hex');
}
export function runtimeReleaseId(){
 if(typeof __DESAPEGA_RELEASE_ID__!=='undefined')return __DESAPEGA_RELEASE_ID__;
 try{return sourceReleaseId(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'));}catch{return null;}
}
const validTime=(value,at)=>Number.isSafeInteger(value)&&value>0&&value<=at&&at-value<=MAX_AGE;
const integer=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const platforms=['olx','facebook'];
const realPlatforms=value=>Array.isArray(value)&&value.length===platforms.length&&platforms.every(p=>value.includes(p));
const validRefs=refs=>Boolean(refs)&&platforms.every(p=>typeof refs[p]==='string'&&digestPattern.test(refs[p]));
const sameRefs=(a,b)=>validRefs(a)&&validRefs(b)&&platforms.every(p=>a[p]===b[p]);

export function accountQualificationRefs(store){
 return Object.fromEntries(platforms.map(platform=>{
  const account=store.getAccount(platform);
  const digest=browserSessionDigest(store.dataDir,platform);
  return [platform,account?.id&&digest?sha(JSON.stringify([platform,account.id,digest])):null];
 }));
}

export function validateQualification(record,{releaseId,at=Date.now()}={}){
 if(!record||!digestPattern.test(releaseId||'')||record.releaseId!==releaseId||!validTime(record.checkedAt,at))return false;
 if(record.kind==='technical'){
  const t=record.tests,a=record.audit;
  return record.scope==='isolated-qa'&&t?.full===true&&integer(t.files,1)&&integer(t.tests,1)&&t.pass===t.tests&&['fail','cancelled','skipped','todo'].every(k=>t[k]===0)&&a?.root===0&&a?.frontend===0&&digestPattern.test(record.artifactSha256||'');
 }
 if(record.kind!=='gate'||!gatePattern.test(record.gate||'')||!digestPattern.test(record.artifactSha256||'')||record.result!=='passed')return false;
 if(record.gate==='A4-sample'){
  const s=record.sample;
  return record.scope==='real-account'&&realPlatforms(record.platforms)&&validRefs(record.accountRefs)&&integer(s?.publications?.olx,20)&&integer(s?.publications?.facebook,20)&&s.draftLeak===0&&integer(s.sales,10)&&s.falseSales===0&&integer(s.replies,50)&&integer(s.guardRejects)&&s.guardRejects/s.replies<0.08&&s.floorViolations===0;
 }
 if(record.gate.startsWith('C'))return record.scope==='real-account'&&realPlatforms(record.platforms)&&validRefs(record.accountRefs);
 return record.scope==='physical-runtime';
}
const KEY='autonomy.evidence.v1';
export function recordQualification(store,record,{releaseId,at=Date.now()}={}){
 if(!validateQualification(record,{releaseId,at}))throw Error('invalid_qualification_evidence');
 // Persist only the closed, non-secret schema, not arbitrary uploaded content.
 const clean={kind:record.kind,scope:record.scope,releaseId,checkedAt:record.checkedAt,artifactSha256:record.artifactSha256,
  ...(record.kind==='technical'?{tests:Object.fromEntries(['full','files','tests','pass','fail','cancelled','skipped','todo'].map(k=>[k,record.tests[k]])),audit:{root:0,frontend:0}}:
  {gate:record.gate,result:'passed',...(record.scope==='real-account'?{platforms:[...platforms],accountRefs:Object.fromEntries(platforms.map(p=>[p,record.accountRefs[p]]))}:{})}),
  ...(record.gate==='A4-sample'?{sample:{publications:{olx:record.sample.publications.olx,facebook:record.sample.publications.facebook},draftLeak:0,sales:record.sample.sales,falseSales:0,replies:record.sample.replies,guardRejects:record.sample.guardRejects,floorViolations:0}}:{})};
 clean.ref=sha(JSON.stringify(clean));
 return store.transaction(()=>{
  if(clean.scope==='real-account'&&!sameRefs(clean.accountRefs,accountQualificationRefs(store)))throw Error('qualification_account_mismatch');
  const existing=store.getSetting(KEY,{});
  const key=clean.kind==='technical'?'technical':clean.gate;
  const previous=existing[key];
  if(previous?.releaseId===releaseId&&previous.checkedAt>clean.checkedAt)throw Error('older_qualification_evidence');
  store.setSetting(KEY,{...existing,[key]:clean});return clean.ref;
 });
}
export function qualificationStatus(store,releaseId,at=Date.now()){
 const records=store.getSetting(KEY,{});
 let accountRefs;
 return Object.fromEntries(Object.entries(records||{}).filter(([,v])=>{
  if(!validateQualification(v,{releaseId,at}))return false;
  if(v.scope==='real-account'&&!sameRefs(v.accountRefs,accountRefs??=accountQualificationRefs(store)))return false;
  const {ref,...body}=v;
  return digestPattern.test(ref||'')&&sha(JSON.stringify(body))===ref;
 }).map(([k,v])=>[k,{ref:v.ref,scope:v.scope,checkedAt:v.checkedAt}]));
}
export function artifactDigest(file){return sha(fs.readFileSync(file));}

/** Verify technical report against the actual saved TAP and audit output.
 * This is a host-reviewed artifact, not a remote attestation or marketplace proof.
 */
export function verifyTechnicalArtifact(record,file){
 if(artifactDigest(file)!==record.artifactSha256)throw Error('artifact_digest_mismatch');
 const artifact=JSON.parse(fs.readFileSync(file,'utf8'));
 const {logs,...report}=artifact;
 const {artifactSha256,...metadata}=record;
 if(JSON.stringify(report)!==JSON.stringify(metadata))throw Error('qualification_metadata_mismatch');
 const read=name=>{
  const filename=path.join(path.dirname(file),name+'.log');
  if(!digestPattern.test(logs?.[name]||'')||artifactDigest(filename)!==logs[name])throw Error('qualification_log_digest_mismatch');
  return fs.readFileSync(filename,'utf8');
 };
 const output=read('homologation'),summary=output.match(/^PHASE1_TEST_GATE=(.+)$/m),t=summary?JSON.parse(summary[1]):null;
 if(t?.ok!==true||t.full!==true||t.files!==record.tests.files)throw Error('qualification_suite_mismatch');
 for(const key of ['tests','pass','fail','cancelled','skipped','todo']){
  const values=[...output.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm)].filter(m=>m[1]===key);
  if(!values.length||Number(values.at(-1)[2])!==record.tests[key]||t[key]!==record.tests[key])throw Error('qualification_suite_mismatch');
 }
 for(const name of ['audit-root','audit-frontend']){
  const audit=JSON.parse(read(name));
  if(audit.error||audit.metadata?.vulnerabilities?.total!==0)throw Error('qualification_audit_mismatch');
 }
 return true;
}
