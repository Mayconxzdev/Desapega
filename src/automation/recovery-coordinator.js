// Read-only strategies only. A timeout never authorizes retrying a mutation.
const safeKey=/^[a-z0-9_-]+(?::[a-z0-9_-]+){1,2}$/i;
const clamp=(x,min,max,fallback)=>Number.isFinite(Number(x))?Math.max(min,Math.min(max,Number(x))):fallback;
const clean=(value={})=>{
 const attempts=Math.floor(clamp(value.attempts,0,1e9,0));
 return {attempts,successes:Math.floor(clamp(value.successes,0,attempts,0)),failures:Math.floor(clamp(value.failures,0,attempts,0)),timeouts:Math.floor(clamp(value.timeouts,0,attempts,0)),meanMs:clamp(value.meanMs,0,120000,0),consecutiveFailures:Math.floor(clamp(value.consecutiveFailures,0,100,0)),retryAt:clamp(value.retryAt,0,Number.MAX_SAFE_INTEGER,0),lastAt:clamp(value.lastAt,0,Number.MAX_SAFE_INTEGER,0)};
};
async function bounded(task,ms,parentSignal=null){
 const controller=new AbortController();let timer;const error=Object.assign(Error('Executor excedeu o tempo limite.'),{code:'EXECUTOR_TIMEOUT'});
 const onParentAbort=()=>{controller.abort(parentSignal.reason??error);};
 if(parentSignal){if(parentSignal.aborted){controller.abort(parentSignal.reason??error);}else parentSignal.addEventListener('abort',onParentAbort,{once:true});}
 try{return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(error);controller.abort(error);},ms);})]);}finally{clearTimeout(timer);if(parentSignal)parentSignal.removeEventListener('abort',onParentAbort);}
}
export class RecoveryCoordinator {
 constructor({clock=Date.now,load=()=>[],save=()=>{},budgetMs=15000,strategyTimeoutMs=3000}={}){
  this.clock=clock;this.save=save;this.budgetMs=budgetMs;this.strategyTimeoutMs=strategyTimeoutMs;this.stats=new Map();
  try{const rows=load();if(Array.isArray(rows))for(const row of rows.slice(0,256)){if(row&&typeof row.id==='string'&&row.id.length<=128&&safeKey.test(row.id))this.stats.set(row.id,clean(row));}}catch{}
 }
 snapshot(){return [...this.stats.entries()].map(([id,value])=>({id,...value}));}
 persist(){try{this.save(this.snapshot());}catch{/* Recovery remains available if diagnostics storage fails. */}}
 async resolve(strategies,context={}){
  const platform=String(context.platform||'unknown').replace(/[^a-z0-9_-]/gi,'').slice(0,32)||'unknown';
  const kind=String(context.kind||'').replace(/[^a-z0-9_-]/gi,'').slice(0,32);
  const key=s=>platform+(kind?':'+kind:'')+':'+s.id;
  const score=s=>{const h=this.stats.get(key(s));return h?(h.successes+1)/(h.attempts+2)-Math.min(h.meanMs/10000,.25):.5;};
  const ordered=[...strategies].filter(s=>typeof s.id==='string'&&/^[a-z0-9_-]{1,64}$/i.test(s.id)).sort((a,b)=>a.tier-b.tier||score(b)-score(a));
  const deadline=performance.now()+clamp(context.budgetMs??this.budgetMs,1,60000,15000);
  if(context.cooperative===true&&typeof context.identify==='function')return this.resolveReadOnlyGroups(ordered,context,key,deadline);
  try{
   for(const strategy of ordered){
    if(strategy.eligible&&!strategy.eligible(context))continue;
    const id=key(strategy),stats=this.stats.get(id)||clean();
    if(stats.retryAt>this.clock()&&stats.retryAt-this.clock()<=300000)continue;
    const remaining=Math.floor(deadline-performance.now());if(remaining<1)break;
    if(context.beforeAttempt)await bounded(()=>context.beforeAttempt(strategy.id),Math.min(remaining,2000));
    const ms=Math.min(clamp(strategy.timeoutMs??this.strategyTimeoutMs,1,60000,3000),Math.floor(deadline-performance.now()));if(ms<1)break;
    const started=this.clock();let result=null;
    try{
     result=await bounded(async signal=>{const candidate=await strategy.resolve({...context,signal});if(signal.aborted)return null;return candidate&&typeof candidate.locator?.count==='function'&&await candidate.locator.count()===1&&!signal.aborted?candidate:null;},ms);
     stats.consecutiveFailures=0;stats.retryAt=0;
    }catch(error){
     if(['SECURITY_CHALLENGE','PERMISSION_DENIED'].includes(error?.code))throw error;
     stats.failures++;stats.consecutiveFailures++;
     if(error?.code==='EXECUTOR_TIMEOUT')stats.timeouts++;
     if(stats.consecutiveFailures>=3)stats.retryAt=this.clock()+Math.min(300000,30000*2**Math.min(3,stats.consecutiveFailures-3));
    }
    stats.attempts++;if(result)stats.successes++;
    stats.meanMs+=(Math.max(0,this.clock()-started)-stats.meanMs)/stats.attempts;stats.lastAt=this.clock();
    if(!this.stats.has(id)&&this.stats.size>=256)this.stats.delete(this.stats.keys().next().value);
    this.stats.set(id,stats);
    if(result)return {...result,executor:strategy.id};
   }
   return null;
  }finally{this.persist();}
 }
 // Bounded parallel observation; never invoke this for mutations. Same-tier specialists
 // corroborate the actual target, not just textual selector equality.
 async resolveReadOnlyGroups(ordered,context,key,deadline){
  try{
   for(let i=0;i<ordered.length;){
    const tier=ordered[i].tier,group=[];
    while(i<ordered.length&&ordered[i].tier===tier&&group.length<2){
     const s=ordered[i++];
     if(s.eligible&&!s.eligible(context))continue;
     if(s.dependencyGroup&&context.capabilityRegistry&&!context.capabilityRegistry.isGroupHealthy(s.dependencyGroup))continue;
     const h=this.stats.get(key(s));
     if(h?.retryAt>this.clock()&&h.retryAt-this.clock()<=300000)continue;
     group.push(s);
    }
    if(!group.length)continue;
    const remaining=Math.floor(deadline-performance.now());if(remaining<1)break;
    if(context.beforeAttempt)await bounded(()=>context.beforeAttempt(group.map(s=>s.id).join('+')),Math.min(remaining,2000));
    const groupAbort=new AbortController();
    const seenIdentities=new Set();
    const results=await Promise.all(group.map(async s=>{
     const id=key(s),stats=this.stats.get(id)||clean(),started=this.clock();let result=null,identity=null,error=null;
     try{const ms=Math.min(clamp(s.timeoutMs??this.strategyTimeoutMs,1,60000,3000),Math.floor(deadline-performance.now()));if(ms<1)throw Object.assign(Error('Budget exhausted'),{code:'EXECUTOR_TIMEOUT'});
      const observed=await bounded(async signal=>{const c=await s.resolve({...context,signal});if(signal.aborted||!c||typeof c.locator?.count!=='function'||await c.locator.count()!==1)return null;const identity=await context.identify(c);return !signal.aborted&&typeof identity==='string'&&identity.length>0?{candidate:c,identity}:null;},ms,groupAbort.signal);
      result=observed?.candidate??null;identity=observed?.identity??null;stats.consecutiveFailures=0;stats.retryAt=0;
      if(identity){
       seenIdentities.add(identity);
       if(seenIdentities.size>1)groupAbort.abort(Object.assign(Error('Conflito de observação'),{code:'OBSERVATION_CONFLICT'}));
       if(context.observationStore&&context.operationId&&context.snapshotId){
        try{context.observationStore.record(context.operationId,{producer:s.id,snapshotId:context.snapshotId,targetKind:context.kind||'field',semanticRole:context.semanticRole||'unknown',candidateRef:identity,confidenceEvidence:{tier:s.tier}});}catch{}
       }
      }
     }catch(e){error=e;if(['SECURITY_CHALLENGE','PERMISSION_DENIED'].includes(e?.code))groupAbort.abort(e);stats.failures++;stats.consecutiveFailures++;if(e?.code==='EXECUTOR_TIMEOUT')stats.timeouts++;if(stats.consecutiveFailures>=3)stats.retryAt=this.clock()+Math.min(300000,30000*2**Math.min(3,stats.consecutiveFailures-3));}
     const elapsed=Math.max(0,this.clock()-started);
     stats.attempts++;stats.meanMs+=(elapsed-stats.meanMs)/stats.attempts;stats.lastAt=this.clock();
     context.capabilityRegistry?.recordOutcome(s.id,{ok:Boolean(result),latencyMs:elapsed,errorClass:error?.code==='EXECUTOR_TIMEOUT'?'network_transient':error?'dependency_unhealthy':null});
     return {id,stats,result,identity,error,executor:s.id};
    }));
    const fatal=results.find(r=>['SECURITY_CHALLENGE','PERMISSION_DENIED'].includes(r.error?.code));
    const matches=results.filter(r=>r.result),conflict=new Set(matches.map(r=>r.identity)).size>1;
    // Check the page again after observations; a navigation or drift cannot authorize a stale target.
    if(fatal)throw fatal.error;
    if(context.beforeAttempt)await bounded(()=>context.beforeAttempt('cooperative-verification'),Math.max(1,Math.min(2000,Math.floor(deadline-performance.now()))));
    let verified=[];
    if(!conflict&&matches.length&&performance.now()<deadline){
     verified=await bounded(async signal=>{const list=[];for(const r of matches){if(signal.aborted)return [];if(await context.identify(r.result)===r.identity)list.push(r);}return list;},Math.max(1,Math.floor(deadline-performance.now()))).catch(()=>[]);
    }
    for(const r of results){if(verified.includes(r))r.stats.successes++;if(!this.stats.has(r.id)&&this.stats.size>=256)this.stats.delete(this.stats.keys().next().value);this.stats.set(r.id,r.stats);}
    if(conflict){context.onConflict?.();return null;}
    if(verified.length===matches.length&&verified.length){const first=verified[0];return {...first.result,executor:first.executor,contributors:verified.map(r=>r.executor)};}
   }
   return null;
  }finally{this.persist();}
 }
}
