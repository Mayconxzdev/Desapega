const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_.:/-]{1,160}$/.test(value);
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const positive = value => nonnegative(value) && value > 0;

function state(used, limit) {
  const ratio = used / limit;
  return ratio >= 0.95 ? 'cutoff' : ratio >= 0.8 ? 'last_resort' : 'normal';
}

// Provider-wide caps: switching model aliases cannot reset the daily budget.
// Reservations count before dispatch and remain charged if the process crashes.
export class QuotaLedger {
  constructor({ store, clock = Date.now }) { this.store = store; this.clock = clock; }
  day() { return new Date(this.clock()).toISOString().slice(0,10); }
  usage(provider, day = this.day()) {
    if (!validId(provider) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Escopo de quota inválido.');
    return this.store.db.prepare('SELECT COALESCE(SUM(tokens_in),0) AS tokensIn, COALESCE(SUM(tokens_out),0) AS tokensOut, COALESCE(SUM(requests),0) AS requests FROM quota WHERE provider=? AND day=?').get(provider,day);
  }
  reserve({ id, provider, model, tokensIn, maxTokensOut, policy, lastResort = false }) {
    if (![id,provider,model].every(validId) || !nonnegative(tokensIn) || !positive(maxTokensOut)) throw Error('Reserva de quota inválida.');
    if (policy?.costModel !== 'free' || !positive(policy.dailyRequests) || !positive(policy.dailyTokens)) return { allowed:false, reason:'free_policy_required' };
    return this.store.transaction(() => {
      const db = this.store.db, day = this.day();
      if (db.prepare('SELECT 1 FROM quota_reservation WHERE id=?').get(id)) return { allowed:false, reason:'already_reserved' };
      const used = this.usage(provider,day);
      const nextRequests = used.requests+1, nextTokens = used.tokensIn+used.tokensOut+tokensIn+maxTokensOut;
      const current = [state(used.requests,policy.dailyRequests),state(used.tokensIn+used.tokensOut,policy.dailyTokens)];
      if (current.includes('cutoff') || nextRequests > Math.floor(policy.dailyRequests*0.95) || nextTokens > Math.floor(policy.dailyTokens*0.95)) return { allowed:false, reason:'quota_cutoff' };
      if (!lastResort && current.includes('last_resort')) return { allowed:false, reason:'last_resort_only' };
      db.prepare('INSERT INTO quota(provider,model,day,tokens_in,tokens_out,requests) VALUES(?,?,?,?,?,1) ON CONFLICT(provider,model,day) DO UPDATE SET tokens_in=tokens_in+excluded.tokens_in,tokens_out=tokens_out+excluded.tokens_out,requests=requests+1').run(provider,model,day,tokensIn,maxTokensOut);
      db.prepare("INSERT INTO quota_reservation(id,provider,model,day,tokens_in,tokens_out,state,created_at) VALUES(?,?,?,?,?,?,'reserved',?)").run(id,provider,model,day,tokensIn,maxTokensOut,new Date(this.clock()).toISOString());
      return {allowed:true,id,day};
    });
  }
  settle(id, { tokensIn, tokensOut }) {
    if (!validId(id) || !nonnegative(tokensIn) || !nonnegative(tokensOut)) throw Error('Uso de quota inválido.');
    return this.store.transaction(() => {
      const db=this.store.db;
      const row=db.prepare('SELECT * FROM quota_reservation WHERE id=?').get(id);
      if (!row || row.state !== 'reserved') return false;
      // Record actual consumption, including any provider-side overrun.
      db.prepare('UPDATE quota SET tokens_in=tokens_in+?,tokens_out=tokens_out+? WHERE provider=? AND model=? AND day=?').run(tokensIn-row.tokens_in,tokensOut-row.tokens_out,row.provider,row.model,row.day);
      db.prepare("UPDATE quota_reservation SET state='settled',tokens_in=?,tokens_out=? WHERE id=?").run(tokensIn,tokensOut,id);
      return true;
    });
  }
}
