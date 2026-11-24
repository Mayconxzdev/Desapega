import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const marker='desapega-audit-v1.json';
const hash=p=>{const st=fs.lstatSync(p);if(!st.isFile()||st.size>32*1024*1024)throw Error('Invalid audit input');return createHash('sha256').update(fs.readFileSync(p)).digest('hex');};
export function invalidateInstallProof(root){fs.rmSync(path.join(root,marker),{force:true});}
export function writeInstallProof(root,scope){
 const proof={schema:1,scope,manifest:hash(path.join(root,'package.json')),lock:hash(path.join(root,'package-lock.json'))};
 fs.writeFileSync(path.join(root,marker),JSON.stringify(proof),{flag:'wx',mode:0o600});
}
export function hasInstallProof(root,scope){
 try{const file=path.join(root,marker);const stat=fs.lstatSync(file);if(!stat.isFile()||stat.size>4096)return false;
 const p=JSON.parse(fs.readFileSync(file,'utf8'));return p.schema===1&&p.scope===scope&&p.manifest===hash(path.join(root,'package.json'))&&p.lock===hash(path.join(root,'package-lock.json'));}catch{return false;}
}
// This records successful installation/audit, not a signature of every installed file.
