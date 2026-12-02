import {qualificationStatus} from './evidence.js';

export const LEVELS=Object.freeze(['A0','A1','A2','A3','A4']);
export const CLEAN_WINDOW_MS=72*60*60*1000;
export const MAX_OBSERVATION_GAP_MS=5*60*1000;
const INCIDENTS=Object.freeze(['duplicate_listing','floor_violation','false_sale','commit_uncertain']);
const HOUR=60*60*1000;
const INCIDENT_KEY='autonomy.incidents.v1';
const OBS_KEY='autonomy.observation.v1';
const requirements=Object.freeze({
 A0:[],A1:['technical'],A2:['technical','C01','C02','D01','D02','D03','D04'],
 A3:['technical','C01','C02','C03','C04','C05','D01','D02','D03','D04'],
 A4:['technical','C01','C02','C03','C04','C05','C06','D01','D02','D03','D04','A4-sample']
});
export function reviewIncident(store,{type,ref,reviewRef,at=Date.now()}){
 if(!INCIDENTS.includes(type)||typeof reviewRef!=='string'||!/^[a-f0-9]{64}$/.test(reviewRef))throw Error('invalid_incident_review');
 return store.transaction(()=>{
  const list=store.getSetting(INCIDENT_KEY,[]),incident=list.find(x=>x.type===type&&x.ref===ref&&!x.reviewedAt);
  if(!incident)return false;
  incident.reviewedAt=at;incident.reviewRef=reviewRef;store.setSetting(INCIDENT_KEY,list);store.deleteSetting(OBS_KEY);store.audit('autonomy.incident_reviewed',{type,ref,reviewRef});return true;
 });
}
export function recordIncident(store,{type,ref,at=Date.now()}){
 if(!INCIDENTS.includes(type)||typeof ref!=='string'||!/^[a-zA-Z0-9:_-]{1,160}$/.test(ref)||!Number.isSafeInteger(at)||at<1)throw Error('invalid_autonomy_incident');
 return store.transaction(()=>{
  const list=store.getSetting(INCIDENT_KEY,[]);
  if(list.some(x=>x.type===type&&x.ref===ref))return false;
  // Keep the latest window and retain unresolved integrity incidents.
  store.setSetting(INCIDENT_KEY,[...list,{type,ref,at}]);
  store.audit('autonomy.incident',{type,ref,at});return true;
 });
}
function uncertain(store,at){
 // The persisted commit marker is authoritative; a pending result is not
 // a successful operation. Count distinct attempts, not repeated poll events.
 const pending=store.db.prepare("SELECT COUNT(*) n FROM jobs WHERE status='awaiting_verification' AND platform IN ('olx','facebook') AND kind IN ('publish-listing','reply-buyer','update-listing','edit-listing')").get().n;
 const records=store.db.prepare(`WITH uncertain_attempts AS (
   SELECT json_extract(a.details,'$.jobId') job_id, json_extract(a.details,'$.attempt') attempt, a.created_at
   FROM audit a
   WHERE a.action='job.status' AND json_extract(a.details,'$.status')='awaiting_verification'
     AND json_type(a.details,'$.attempt')='integer' AND a.created_at>?1 AND a.created_at<=?2
   UNION ALL
   SELECT e.entity_id, COALESCE(json_extract(e.details_json,'$.attempt'),json_extract(e.details_json,'$.attempts'),j.attempts), e.created_at
   FROM evidence e JOIN jobs j ON j.id=e.entity_id
   WHERE e.entity_type='job' AND e.status='awaiting_verification'
     AND e.action IN ('publish-listing','reply-buyer','update-listing','edit-listing') AND e.created_at>?1 AND e.created_at<=?2
  )
  SELECT u.job_id, u.attempt, MAX(u.created_at) latest
  FROM uncertain_attempts u JOIN jobs j ON j.id=u.job_id
  WHERE j.platform IN ('olx','facebook') GROUP BY u.job_id,u.attempt`)
  .all(new Date(at-HOUR).toISOString(),new Date(at).toISOString());
 const refs=records.map(r=>r.job_id+':'+r.attempt);
 const latest=records.reduce((n,r)=>Math.max(n,Date.parse(r.latest)||0),0);
 return {pending,refs,latest};
}
export function monitorGate(store,{at=Date.now(),releaseId,observe=false,ready=false}={}){
 const u=uncertain(store,at);
 const incidents=store.getSetting(INCIDENT_KEY,[]).filter(x=>x.at<=at&&!x.reviewedAt);
 const floor=incidents.filter(x=>x.type==='floor_violation').length;
 const falseSale=incidents.filter(x=>x.type==='false_sale').length;
 const duplicates=incidents.filter(x=>x.type==='duplicate_listing').length;
 const manual=incidents.filter(x=>x.type==='commit_uncertain'&&x.at>at-HOUR);
 const recentUncertain=new Set([...u.refs,...manual.map(x=>x.ref)]).size;
 const latestUncertain=manual.reduce((latest,x)=>Math.max(latest,x.at),u.latest);
 const thresholds=[];
 if(duplicates>=2)thresholds.push('duplicate_listing');
 if(floor>=1)thresholds.push('floor_violation');
 if(falseSale>=1)thresholds.push('false_sale');
 if(recentUncertain>=3)thresholds.push('commit_uncertain');
 let obs=store.getSetting(OBS_KEY,null);
 const dirty=u.pending>0||thresholds.length>0;
 if(observe){
  const reset=!obs||obs.since==null||obs.releaseId!==releaseId||at<obs.lastAt||at-obs.lastAt>MAX_OBSERVATION_GAP_MS||latestUncertain>obs.lastAt;
  obs={releaseId,since:dirty?null:reset?at:obs.since,lastAt:at,readySince:ready&&!dirty?(reset||!obs?.readySince?at:obs.readySince):null};
  store.setSetting(OBS_KEY,obs);
 }
 const cleanMs=!dirty&&obs?.since!=null&&obs.releaseId===releaseId&&at>=obs.lastAt&&at-obs.lastAt<=MAX_OBSERVATION_GAP_MS&&latestUncertain<=obs.lastAt?Math.max(0,obs.lastAt-obs.since):0;
 const readyCleanMs=ready&&cleanMs&&obs?.readySince?Math.max(0,obs.lastAt-obs.readySince):0;
 return {pendingUncertain:u.pending,readyCleanMs,recentUncertain,duplicates,floorViolations:floor,falseSales:falseSale,thresholds,cleanMs};
}
export function evaluateGate(store,target,{releaseId,at=Date.now(),ready=false,monitor}={}){
 if(!LEVELS.includes(target))throw Error('invalid_autonomy_level');
 const evidence=qualificationStatus(store,releaseId,at);
 const m=monitor??monitorGate(store,{at,releaseId,ready});
 const missing=requirements[target].filter(k=>!evidence[k]);
 if(target!=='A0'){
  if(m.pendingUncertain)missing.push('open_effect_uncertain');
  if(m.cleanMs<CLEAN_WINDOW_MS)missing.push('clean_72h');
  if(m.thresholds.length)missing.push('incident_threshold');
  if(LEVELS.indexOf(target)>=2){if(ready!==true)missing.push('runtime_readiness');if(m.readyCleanMs<CLEAN_WINDOW_MS)missing.push('ready_72h');}
 }
 return {target,allowed:missing.length===0,missing,evidence,monitor:m};
}
