// Read-only strategies only. A timeout never authorizes retrying a mutation.
const safeKey=/^[a-z0-9_-]+(?::[a-z0-9_-]+){1,2}$/i;
const clamp=(x,min,max,fallback)=>Number.isFinite(Number(x))?Math.max(min,Math.min(max,Number(x))):fallback;
const clean=(value={})=>{
 const attempts=Math.floor(clamp(value.attempts,0,1e9,0));
 return {attempts,successes:Math.floor(clamp(value.successes,0,attempts,0)),failures:Math.floor(clamp(value.failures,0,attempts,0)),timeouts:Math.floor(clamp(value.timeouts,0,attempts,0)),meanMs:clamp(value.meanMs,0,120000,0),consecutiveFailures:Math.floor(clamp(value.consecutiveFailures,0,100,0)),retryAt:clamp(value.retryAt,0,Number.MAX_SAFE_INTEGER,0),lastAt:clamp(value.lastAt,0,Number.MAX_SAFE_INTEGER,0)};
};
async function bounded(task,ms){
 const controller=new AbortController();let timer;const error=Object.assign(Error('Executor excedeu o tempo limite.'),{code:'EXECUTOR_TIMEOUT'});
 try{return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise((_,reject)=>{timer=setTimeout(()=>{reject(error);controller.abort(error);},ms);})]);}finally{clearTimeout(timer);}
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
}
