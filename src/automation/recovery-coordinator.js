// Runs only read-only locator strategies; never retries an external mutation.
export class RecoveryCoordinator {
  constructor({ clock = Date.now } = {}) {
    this.clock = clock;
    this.stats = new Map();
  }
  snapshot() { return [...this.stats.entries()].map(([id, value]) => ({ id, ...value })); }
  async resolve(strategies, context = {}) {
    const key = strategy => (context.platform || 'unknown') + ':' + strategy.id;
    const score = strategy => {
      const s = this.stats.get(key(strategy));
      return s ? (s.successes+1)/(s.attempts+2) - Math.min(s.meanMs/10000,0.25) : 0.5;
    };
    // Priority tiers are trust boundaries: lower-trust vision cannot precede semantic recovery.
    const ordered = [...strategies].sort((a,b)=>(a.tier-b.tier)||score(b)-score(a));
    for (const strategy of ordered) {
      if (strategy.eligible && !strategy.eligible(context)) continue;
      const id=key(strategy), started=this.clock();
      const stats=this.stats.get(id)||{attempts:0,successes:0,failures:0,meanMs:0};
      let result=null;
      try {
        result=await strategy.resolve(context);
        if (result && (typeof result.locator?.count!=='function' || await result.locator.count()!==1)) result=null;
      } catch (err) {
        if (err?.code==='SECURITY_CHALLENGE' || err?.code==='PERMISSION_DENIED') throw err;
        result=null;
        stats.failures++;
      }
      stats.attempts++;
      if (result) stats.successes++;
      stats.meanMs += (Math.max(0,this.clock()-started)-stats.meanMs)/stats.attempts;
      this.stats.set(id,stats);
      if (result) return {...result, executor:strategy.id};
    }
    return null;
  }
}
