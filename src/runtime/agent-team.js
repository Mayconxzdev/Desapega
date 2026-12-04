import { randomUUID } from 'node:crypto';
import PQueue from 'p-queue';
import {createScopedActionHub,createMcpHandler} from './action-hub.mjs';

const KEY='runtime.agent-team.v1';
const MAX_RECEIPTS=80;
export const AGENT_ACTIONS=Object.freeze({
  'seller.command':'vendedor',
  'listing.prepare':'produtor',
  'listing.publish':'publicador',
  'listing.edit':'publicador',
  'listing.availability':'publicador',
  'buyer.interpret':'negociador',
  'buyer.reply':'negociador',
  'inbox.sync':'vigia',
  'inbox.schedule':'vigia',
  'runtime.reconcile':'supervisor',
  'runtime.recover':'supervisor',
  'audit.report':'auditor',
});
export const JOB_ACTIONS=Object.freeze({
  'prepare-listing':'listing.prepare','publish-listing':'listing.publish',
  'edit-listing':'listing.edit','update-listing':'listing.availability',
  'sync-inbox':'inbox.sync','reply-buyer':'buyer.reply',
});
const CONCURRENCY=Object.freeze({vendedor:1,produtor:2,publicador:2,negociador:2,vigia:2,supervisor:1,auditor:1});
const VALID_PLATFORM=new Set(['olx','facebook','lab','system']);
const STATES=new Set(['prepared','published','completed','cancelled','failed','queued','running','awaiting_verification','needs_attention','assisted_required','blocked','paused','sold','needs_teaching']);
const blank=()=>({version:1,active:[],recent:[],totals:{},lastAudit:null});
const roles=Object.keys(CONCURRENCY);
function stateOf(value){
  if(value?.ok===false||value?.error)return 'failed';
  const status=value?.job?.status??value?.status;
  return STATES.has(status)?status:value?.duplicated===true?'deduplicated':'returned';
}

/** Trusted host dispatch only. Neither a prompt nor a remote agent receives a callback,
 * lease, credentials, browser, or arbitrary action authority. Core remains the effect owner. */
export class AgentTeam {
  constructor({store,clock=Date.now}={}){
    if(!store)throw Error('AgentTeam requires Store');
    this.store=store;this.clock=clock;this.closed=false;this.closing=false;this.telemetryFailures=0;
    this.queues=new Map(roles.map(role=>[role,new PQueue({concurrency:CONCURRENCY[role]})]));
    this.claimRuns=new Map();
  }
  read(){
    const state=this.store.getSetting(KEY,null);
    return state?.version===1&&Array.isArray(state.active)&&Array.isArray(state.recent)&&state.totals&&typeof state.totals==='object'?state:blank();
  }
  write(update){
    return this.store.transaction(()=>{const state=this.read();update(state);this.store.setSetting(KEY,state);return state;});
  }
  recover(){
    // A receipt is not a retry token. Durable jobs/outbox decide recovery.
    this.write(state=>{
      const active=state.active.filter(r=>Object.hasOwn(AGENT_ACTIONS,r.action));
      for(const row of active){
        state.recent.push({...row,execution:'interrupted',finishedAt:this.clock(),resultState:'unknown'});
        const total=state.totals[row.action]??{started:0,returned:0,failed:0,interrupted:0};
        total.interrupted++;state.totals[row.action]=total;
      }
      state.active=[];state.recent=state.recent.slice(-MAX_RECEIPTS);
    });
  }
  start(action,platform){
    const role=Object.hasOwn(AGENT_ACTIONS,action)?AGENT_ACTIONS[action]:null;
    if(this.closed||!role||!VALID_PLATFORM.has(platform))throw Error('agent_action_scope_denied');
    const row={id:randomUUID(),role,action,platform,startedAt:this.clock(),execution:'running'};
    this.write(state=>{
      const total=state.totals[action]??{started:0,returned:0,failed:0,interrupted:0};
      total.started++;state.totals[action]=total;state.active.push(row);
    });
    return row;
  }
  finish(row,execution,result){
    try{
      this.write(state=>{
        state.active=state.active.filter(r=>r.id!==row.id);
        const total=state.totals[row.action]??{started:1,returned:0,failed:0,interrupted:0};
        total[execution]++;state.totals[row.action]=total;
        state.recent.push({...row,execution,resultState:execution==='failed'?'failed':stateOf(result),finishedAt:this.clock()});
        state.recent=state.recent.slice(-MAX_RECEIPTS);
        if(row.action==='audit.report'&&execution==='returned')state.lastAudit=result;
      });
    }catch{this.telemetryFailures++;}
  }
  async run(action,fn,{platform='system',job=null}={}){
    const role=Object.hasOwn(AGENT_ACTIONS,action)?AGENT_ACTIONS[action]:null;
    if(this.closing||this.closed||!role||typeof fn!=='function'||!VALID_PLATFORM.has(platform))throw Error('agent_action_scope_denied');
    if(job&&(JOB_ACTIONS[job.kind]!==action||job.platform!==platform))throw Error('agent_job_scope_mismatch');
    // A claim can be delivered twice inside the host. Share its result, even
    // after the handler returns while the lease is still current. The durable
    // job and commit marker (not this cache) remain authoritative on restart.
    let claimKey=null;
    if(job){
      this.store.assertJobLease(job);
      for(const [key,entry] of this.claimRuns){
        try{this.store.assertJobLease(entry.job);}catch{this.claimRuns.delete(key);}
      }
      claimKey=job.id+":"+job.leaseToken;
      const existing=this.claimRuns.get(claimKey);
      if(existing)return existing.promise;
    }
    const receipt=claimKey?Promise.withResolvers():null;
    if(receipt)this.claimRuns.set(claimKey,{job:{...job},promise:receipt.promise});
    const promise=this.queues.get(role).add(async()=>{
      if(job)this.store.assertJobLease(job);
      const row=this.start(action,platform);
      try{
        const context=job?this.jobContext(role,job):null;
        const result=await fn(context);
        this.finish(row,'returned',result);
        return result;
      }catch(error){this.finish(row,'failed');throw error;}
    });
    if(receipt){promise.then(receipt.resolve,receipt.reject);return receipt.promise;}
    return promise;
  }
  jobContext(role,job){
    if(AGENT_ACTIONS[JOB_ACTIONS[job?.kind]]!==role)throw Error('action_hub_role_mismatch');
    return this.#leasedContext(role,job,'running','leased-job',()=>this.store.assertJobLease(job));
  }
  reconciliationContext(job){
    return this.#leasedContext('supervisor',job,'awaiting_verification','leased-reconciliation',()=>{
      if(!this.store.reconciliationCurrent(job))throw Error('action_hub_scope_denied');
    });
  }
  #leasedContext(role,job,expectedStatus,scope,assertScope){
    const hub=createScopedActionHub({db:this.store.db,role,jobId:job.id,assertScope});
    const handle=createMcpHandler(hub);
    let sequence=0;
    const request=(method,params={})=>{
      const response=handle({jsonrpc:'2.0',id:++sequence,method,params});
      if(response?.error||response?.result?.isError||!response?.result)throw Error('action_hub_scope_denied');
      return response.result;
    };
    request('initialize',{protocolVersion:'2025-11-25'});
    handle({jsonrpc:'2.0',method:'notifications/initialized'});
    const tools=request('tools/list').tools.map(t=>t.name);
    const read=name=>JSON.parse(request('tools/call',{name,arguments:{}}).content[0].text);
    const task=read('task.status');
    if(task.status!==expectedStatus||task.kind!==job.kind||task.platform!==job.platform||task.attempts!==job.attempts)
      throw Error('action_hub_scope_mismatch');
    return Object.freeze({scope,tools:Object.freeze(tools),read,task:Object.freeze(task)});
  }
  runJob(job,fn){
    const action=Object.hasOwn(JOB_ACTIONS,job?.kind)?JOB_ACTIONS[job.kind]:null;
    if(!action)throw Error('agent_job_scope_mismatch');
    return this.run(action,fn,{platform:job.platform,job});
  }
  runSync(action,fn,{platform='system'}={}){
    if(this.closing||this.closed||!['inbox.schedule','runtime.recover','audit.report'].includes(action)||typeof fn!=='function')throw Error('agent_sync_scope_denied');
    const row=this.start(action,platform);
    try{
      const result=fn();
      if(result&&typeof result.then==='function')throw Error('agent_sync_requires_sync_handler');
      this.finish(row,'returned',result);return result;
    }catch(error){this.finish(row,'failed');throw error;}
  }
  audit(){
    return this.runSync('audit.report',()=>{
      const count=(sql)=>Number(this.store.db.prepare(sql).get().n);
      return {
        scope:'local_records_only',checkedAt:this.clock(),
        jobsAwaitingVerification:count("SELECT COUNT(*) AS n FROM jobs WHERE status='awaiting_verification'"),
        jobsNeedingAttention:count("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('needs_attention','needs_teaching','failed')"),
        listingsMissingExternalIdentity:count("SELECT COUNT(*) AS n FROM listings WHERE status='published' AND (external_url IS NULL OR external_url='')"),
        preparedListings:count("SELECT COUNT(*) AS n FROM listings WHERE status IN ('draft','prepared')"),
      };
    });
  }
  status(){
    const state=this.read();
    const actions=Object.keys(AGENT_ACTIONS);
    return {scope:'native-core',actionHub:'lease-scoped-read-only',openClaw:'lab_not_activated',commercialProof:false,
      telemetryFailures:this.telemetryFailures,roles:roles.map(role=>({
        role,concurrency:CONCURRENCY[role],running:this.queues.get(role).pending,queued:this.queues.get(role).size,
        actions:actions.filter(a=>AGENT_ACTIONS[a]===role).map(action=>({action,...(state.totals[action]??{started:0,returned:0,failed:0,interrupted:0})})),
      })),recent:state.recent.slice(-20),lastAudit:state.lastAudit};
  }
  async close(){
    // Finish accepted work before closing the Store; do not start new work.
    this.closing=true;
    await Promise.all([...this.queues.values()].map(q=>q.onIdle()));
    this.claimRuns.clear();
    this.closed=true;
  }
}
