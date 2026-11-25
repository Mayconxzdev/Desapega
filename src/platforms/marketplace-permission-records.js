
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
// Permission record is a locally configured declaration of external authorization,
// not proof of a platform's grant. Never derive it from a job or from login alone.
export function browserSessionDigest(dataDir,platform){
 if(!['olx','facebook'].includes(platform)||!dataDir)return null;
 try{
  const file=path.join(path.resolve(dataDir),'sessions',platform+'.state.enc');
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.size<1||st.size>16*1024*1024)return null;
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 }catch{return null;}
}
export function loadMarketplacePermissionRecords(file){
 if(typeof file!=='string'||!path.isAbsolute(file))return [];
 try{
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.size>65536)return [];
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  return data?.schema===1&&Array.isArray(data.grants)&&data.grants.length<=16?data.grants:[];
 }catch{return [];}
}
const validDate=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)&&Number.isFinite(Date.parse(value));
const validReference=value=>typeof value==='string'&&value.trim().length>=8&&value.length<=256&&!/[\u0000-\u001f]/.test(value);
export function resolveMarketplacePermission({grants=[],platform,operation,account,sessionDigest,now=Date.now()}={}){
 if(!['olx','facebook'].includes(platform)||!account?.hasSession||account.status!=='connected'||account.platform!==platform||typeof account.id!=='string'||!account.id||typeof sessionDigest!=='string'||!(/^[a-f0-9]{64}$/).test(sessionDigest))return false;
 return grants.some(g=>g&&g.platform===platform&&g.transport==='browser'&&g.accountId===account.id&&g.sessionDigest===sessionDigest&&
  validReference(g.permissionReference)&&validDate(g.expiresAt)&&Date.parse(g.expiresAt)>now&&
  Array.isArray(g.operations)&&g.operations.length<=12&&g.operations.includes(operation)&&g.operations.every(op=>typeof op==='string'));
}
