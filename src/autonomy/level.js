import {createHash} from 'node:crypto';
import {LEVELS,evaluateGate,monitorGate,recordIncident} from './gate.js';

export class AutonomyLevel{
 constructor({store,releaseId,clock=Date.now}){
  this.store=store;this.releaseId=releaseId;this.clock=clock;
 }
 current(){
  const raw=this.store.getSetting('autonomy.level','A0');
  return LEVELS.includes(raw)?raw:'A0';
 }
 transition(level,reason,evidenceRef=null){
  const previous=this.current();
  if(previous===level)return;
  this.store.setSetting('autonomy.level',level);
  this.store.setSetting('autonomy.evidence_ref',evidenceRef);
  this.store.setSetting('autonomy.release',this.releaseId);
  this.store.audit('autonomy.transition',{previous,level,reason,evidenceRef});
 }
 tick({ready=false,observe=true}={}){
  return this.store.transaction(()=>{
   const at=this.clock();
   const monitor=monitorGate(this.store,{at,releaseId:this.releaseId,observe,ready});
   const current=this.current();
   if(current!=='A0'){
    const gate=evaluateGate(this.store,current,{at,releaseId:this.releaseId,ready,monitor});
    // Transient availability suspends expanded use without revoking evidence.
    const proofLost=gate.missing.some(k=>!['open_effect_uncertain','clean_72h','ready_72h','runtime_readiness'].includes(k));
    if(this.store.getSetting('autonomy.release',null)!==this.releaseId||proofLost)this.transition('A0',monitor.thresholds[0]||'qualification_lost');
   }
   return monitor;
  });
 }
 status({ready=false}={}){
  const monitor=this.tick({ready,observe:false});
  const level=this.current(),next=LEVELS[Math.min(LEVELS.indexOf(level)+1,4)];
  const gate=evaluateGate(this.store,next,{releaseId:this.releaseId,at:this.clock(),ready,monitor});
  return {level,evidence_ref:this.store.getSetting('autonomy.evidence_ref',null),releaseId:this.releaseId,nextGate:gate,expandedAutonomy:level==='A4'&&monitor.pendingUncertain===0&&monitor.readyCleanMs>=72*60*60*1000};
 }
 promote(target,{ready=false}={}){
  return this.store.transaction(()=>{
   const monitor=this.tick({ready,observe:false});
   const current=this.current();
   if(!LEVELS.includes(target)||LEVELS.indexOf(target)!==LEVELS.indexOf(current)+1)return {ok:false,reason:'next_level_required',level:current};
   const gate=evaluateGate(this.store,target,{releaseId:this.releaseId,at:this.clock(),ready,monitor});
   if(!gate.allowed)return {ok:false,level:current,gate};
   const ref=createHash('sha256').update(JSON.stringify({target,release:this.releaseId,evidence:gate.evidence,at:this.clock()})).digest('hex');
   this.store.setSetting('autonomy.promotion',{ref,level:target,releaseId:this.releaseId,checkedAt:this.clock(),evidence:gate.evidence,monitor:gate.monitor});
   this.transition(target,'qualified',ref);
   return {ok:true,level:target,evidence_ref:ref,gate};
  });
 }
 incident(input,{ready=false}={}){
  return this.store.transaction(()=>{
   recordIncident(this.store,{...input,at:this.clock()});
   return this.tick({ready,observe:false});
  });
 }
}
