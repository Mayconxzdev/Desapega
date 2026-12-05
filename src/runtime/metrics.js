// Privacy-safe local metrics. Empty samples are unknown, never 100% successful.
const daysDefault=30;
const rate=(n,total)=>({value:total?Math.round(1000*n/total)/10:null,count:n,total});
const iso=value=>new Date(value).toISOString();
export function computeCommercialMetrics(store,{at=Date.now(),days=daysDefault}={}){
 if(!Number.isSafeInteger(at)||at<0||!Number.isSafeInteger(days)||days<1||days>90)throw Error('invalid_metric_window');
 const since=iso(at-days*86400000),day=iso(at).slice(0,10),db=store.db;
 const published=db.prepare("SELECT id,status,attempts FROM jobs WHERE kind='publish-listing' AND platform IN ('olx','facebook') AND created_at>=?").all(since).filter(j=>j.attempts>0);
 const verified=new Set(db.prepare("SELECT DISTINCT e.entity_id id FROM evidence e JOIN jobs j ON j.id=e.entity_id WHERE e.entity_type='job' AND e.action='publish-listing' AND e.status='completed' AND j.platform IN ('olx','facebook') AND e.created_at>=? AND json_extract(e.details_json,'$.verified')=1 AND json_type(e.details_json,'$.externalUrl')='text' AND length(json_extract(e.details_json,'$.externalUrl'))>0").all(since).map(r=>r.id));
 const success=published.filter(j=>j.status==='completed'&&verified.has(j.id)).length;
 const replies=db.prepare("SELECT status,created_at,updated_at FROM jobs WHERE kind='reply-buyer' AND platform IN ('olx','facebook') AND created_at>=?").all(since);
 const durations=replies.filter(j=>j.status==='completed').map(j=>{
  const start=Date.parse(j.created_at),end=Date.parse(j.updated_at);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null;
 }).filter(v=>v!==null).sort((a,b)=>a-b);
 const rejected=db.prepare("SELECT COUNT(*) n FROM audit WHERE action='reply.guard_fallback' AND created_at>=?").get(since).n;
 const statuses=db.prepare("SELECT json_extract(e.details_json,'$.listingStatus') status FROM evidence e JOIN jobs j ON j.id=e.entity_id WHERE e.entity_type='job' AND e.action='publish-listing' AND e.status='completed' AND j.platform IN ('olx','facebook') AND e.created_at>=? AND json_type(e.details_json,'$.listingStatus')='text'").all(since);
 const sales=db.prepare("SELECT COUNT(*) n FROM sale_signal WHERE state='confirmed' AND updated_at>=?").get(at-days*86400000).n;
 const incidents=store.getSetting('autonomy.incidents.v1',[]);
 const falseSales=Array.isArray(incidents)?incidents.filter(r=>r?.type==='false_sale'&&r.at>=at-days*86400000&&r.at<=at).length:0;
 const openrouter=store.getSetting('ai.freeCloud.openrouter.key',null),free=store.getSetting('ai.freeCloud.ledger',{})||{};
 const groq=store.getSetting('ai.groq.speech.key',null),voice=store.getSetting('ai.groq.speech.ledger',{})||{};
 const voiceRequests=voice.day===day?voice.requests||0:0,voiceSeconds=voice.day===day?voice.seconds||0:0;
 return {
  window:{days,start:since,end:iso(at),scope:'authorized_marketplace_jobs'},
  publish_success_rate:rate(success,published.length),
  reply_p95:{ms:durations.length?durations[Math.ceil(0.95*durations.length)-1]:null,sample:durations.length,basis:'queued_to_effect'},
  guard_reject_rate:rate(rejected,replies.length),
  quota_burn_pct:{openrouter:openrouter?rate(free.day===day?free.count||0:0,45):rate(0,0),
   groq:groq?{value:Math.round(1000*Math.max(voiceRequests/20,voiceSeconds/900))/10,requests:voiceRequests,seconds:voiceSeconds}:{value:null,requests:0,seconds:0}},
  draft_leak:{value:statuses.length?statuses.filter(r=>r.status==='draft').length:null,observed:statuses.length,basis:'independent_status_observed'},
  false_sale_rate:rate(falseSales,sales+falseSales),
  autonomy_level:store.getSetting('autonomy.level','A0')
 };
}
