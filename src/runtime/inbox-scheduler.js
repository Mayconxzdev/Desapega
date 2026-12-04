import {browserSessionDigest} from '../platforms/marketplace-permission-records.js';

const PLATFORMS=['olx','facebook'];
export const INBOX_INTERVAL_MINUTES=Object.freeze([5,10,15,20,30,60]);
export const DEFAULT_INBOX_INTERVAL_MINUTES=20;
export function inboxPreferences(store){
 const value=store.getSetting('sales.inbox-interval-minutes',DEFAULT_INBOX_INTERVAL_MINUTES);
 return {inboxIntervalMinutes:INBOX_INTERVAL_MINUTES.includes(value)?value:DEFAULT_INBOX_INTERVAL_MINUTES};
}
export function inboxIntervalMs(store,config){
 const saved=store.getSetting('sales.inbox-interval-minutes',null);
 if(INBOX_INTERVAL_MINUTES.includes(saved))return saved*60000;
 return Number.isSafeInteger(config.syncInboxIntervalMs)&&config.syncInboxIntervalMs>=1000?config.syncInboxIntervalMs:DEFAULT_INBOX_INTERVAL_MINUTES*60000;
}
export function hasActiveInventory(store,platform){
 return store.listListings({platform,status:'published'}).some(l=>l.externalUrl&&l.productId&&!store.getSetting('sales.confirmed-sold.'+l.productId,false));
}
function scope(store,config,platform){
 const account=store.getAccount(platform);
 const digest=browserSessionDigest(config.dataDir,platform);
 return account?.status==='connected'&&account.hasSession&&digest?{accountId:account.id,sessionDigest:digest}:null;
}
export function inboxJobCurrent(store,config,job){
 if(job.payload?.scheduled!==true)return true; // explicit legacy/manual read jobs still pass platform policy
 const current=scope(store,config,job.platform);
 return Boolean(current&&current.accountId===job.payload.accountId&&current.sessionDigest===job.payload.sessionDigest&&hasActiveInventory(store,job.platform));
}
export function scheduleInboxPolls({store,config,worker,authorize,at=Date.now(),onlyPlatform=null,trigger='poll',platformHint=null}){
 if(!config.livePublishingEnabled||worker.isPaused()||!Number.isSafeInteger(at))return [];
 if(platformHint!==null){if(!PLATFORMS.includes(platformHint)||onlyPlatform!==null&&onlyPlatform!==platformHint)return [];onlyPlatform=platformHint;trigger='extension_hint';}
 const wake=['extension_push','extension_hint','mobile_notification','email_intake'].includes(trigger);
 // In periodic mode, notifications remain passive hints. Only the regular
 // scheduler may open the marketplace. Internal QA may enable eager hints.
 if(wake&&config.inboxWakeOnHints!==true)return [];
 const created=[];
 for(const platform of PLATFORMS){
  if(onlyPlatform!==null&&platform!==onlyPlatform)continue;
  try{
   store.transaction(()=>{
    const current=scope(store,config,platform);
    const allowed=store.getSetting('homologation.platforms',{})?.[platform]?.homologatedOperations?.includes('readInbox');
    const jobs=store.listJobs({kind:'sync-inbox',platform});
    // Obsolete scheduled reads are safe to cancel before their execution.
    for(const job of jobs)if(job.status==='queued'&&job.payload?.scheduled===true&&!inboxJobCurrent(store,config,job))store.setJobStatus(job.id,'cancelled','Escopo ou inventário da leitura mudou.');
    if(!current||!allowed||!authorize(platform,'readInbox')?.allowed||!hasActiveInventory(store,platform)||worker.isCircuitOpen(platform,'sync-inbox'))return;
    const remaining=store.listJobs({kind:'sync-inbox',platform});
    if(remaining.some(j=>['queued','running'].includes(j.status)))return;
    const previous=remaining.find(j=>j.payload?.scheduled===true&&j.payload.accountId===current.accountId&&j.payload.sessionDigest===current.sessionDigest&&j.status!=='cancelled');
    // A missing/ambiguous inbox isn't evidence of success. Avoid a tight loop on
    // structural failures, while allowing the other platform to keep working.
    const interval=wake?10000:inboxIntervalMs(store,config);
    if(previous){
     const elapsed=at-Date.parse(previous.updatedAt);
     // Bucket keys alone allow two reads across a boundary a few ms apart.
     // Enforce the full interval since the last durable completed read.
     if(!Number.isFinite(elapsed)||elapsed<interval)return;
     if(previous.status!=='completed'&&elapsed<Math.max(60000,interval*4))return;
    }
    const key='sync-inbox:'+platform+':'+current.accountId+':'+current.sessionDigest+':'+Math.floor(at/interval);
    if(store.getJobByIdempotencyKey(key))return;
    created.push(store.addJob({platform,kind:'sync-inbox',idempotencyKey:key,payload:{scheduled:true,...current,trigger:wake?trigger:'poll'}}));
   });
  }catch(error){
   // One platform's local failure must not prevent the other's schedule.
   store.audit('inbox.schedule_failed',{platform,reason:String(error?.message||error).slice(0,200)});
  }
 }
 return created;
}
