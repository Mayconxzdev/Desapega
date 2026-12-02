/** Read-only diagnostic. A candidate report is not an authorization to dispatch inference. */
export const OMNIROUTE_VERSION='3.8.54';
const CHANNEL='fast';
const blocked=reason=>({status:'blocked',reason,eligibleCandidates:0,dispatchEnabled:false});
function localBase(port){if(!Number.isInteger(port)||port<1025||port>65535)throw new TypeError('Invalid loopback port');return 'http://127.0.0.1:'+port;}
function credential(value){return typeof value==='string'&&value.length>0&&value.length<=4096&&!/[\r\n]/.test(value);}
async function getJson(fetcher,url,key,signal){
 const response=await fetcher(url,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal});
 if(!response.ok)throw Error('http_error');
 const reader=response.body?.getReader();if(!reader)throw Error('missing_body');
 const decoder=new TextDecoder();let length=0,body='';
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>1024*1024)throw Error('response_too_large');body+=decoder.decode(value,{stream:true});}return JSON.parse(body+decoder.decode());}finally{await reader.cancel().catch(()=>{});}
}
export async function inspectOmniRoute({port=20128,managementToken,inferenceToken,fetcher=fetch,signal}={}){
 let base;try{base=localBase(port);}catch{return blocked('invalid_loopback_port');}
 if(!credential(managementToken)||!credential(inferenceToken))return blocked('credentials_required');
 const deadline=AbortSignal.timeout(5000),combined=signal?AbortSignal.any([signal,deadline]):deadline;
 try{
  const settings=await getJson(fetcher,base+'/api/settings',managementToken,combined);
  if(settings?.freeAccessPolicy!=='strict'||settings?.hidePaidModels!==true||settings?.excludeTosAvoid!==true)return blocked('strict_policy_not_verified');
  const report=await getJson(fetcher,base+'/v1/auto-combo/'+CHANNEL+'/candidates',inferenceToken,combined);
  if(report?.channel!=='auto/'+CHANNEL||!Array.isArray(report.candidates))return blocked('invalid_candidate_report');
  const eligible=report.candidates.filter(c=>c&&typeof c.provider==='string'&&c.provider.length>0&&typeof c.modelStr==='string'&&c.modelStr.length>0&&typeof c.connectionId==='string'&&c.connectionId.length>0&&c.freeAccessExclusion===null&&c.excluded===false&&c.reachable===true&&c.connectionCooldown===false&&c.modelLocked===false&&c.breakerState==='CLOSED');
  if(!eligible.length)return blocked('no_eligible_candidates_reported');
  return {status:'diagnostic_passed',reason:null,eligibleCandidates:eligible.length,dispatchEnabled:false};
 }catch{return blocked('diagnostic_unavailable');}
}
