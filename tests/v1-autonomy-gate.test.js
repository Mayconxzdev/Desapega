import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {AutonomyLevel} from '../src/autonomy/level.js';
import {recordQualification,validateQualification,accountQualificationRefs} from '../src/autonomy/evidence.js';
import {CLEAN_WINDOW_MS,MAX_OBSERVATION_GAP_MS,recordIncident} from '../src/autonomy/gate.js';

const releaseId='a'.repeat(64),artifactSha256='b'.repeat(64);
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-autonomy-fixture-'));
 const store=new Store(dir);t.after(()=>{store.close();fs.rmSync(dir,{recursive:true,force:true});});
 fs.mkdirSync(path.join(dir,'sessions'));
 for(const platform of ['olx','facebook']){
  store.upsertAccount({platform,status:'connected'});
  fs.writeFileSync(path.join(dir,'sessions',platform+'.state.enc'),'fixture-'+platform);
 }
 let now=Date.now()-CLEAN_WINDOW_MS-1000;
 const level=new AutonomyLevel({store,releaseId,clock:()=>now});
 const tick=()=>level.tick({ready:true});
 const advance=ms=>{for(let i=0;i<ms;i+=MAX_OBSERVATION_GAP_MS){now+=Math.min(MAX_OBSERVATION_GAP_MS,ms-i);tick();}};
 const record=(kind,fields={})=>recordQualification(store,{kind,releaseId,checkedAt:now,artifactSha256,...(fields.scope==='real-account'?{accountRefs:accountQualificationRefs(store)}:{}),...fields},{releaseId,at:now});
 const technical=()=>record('technical',{scope:'isolated-qa',tests:{full:true,files:139,tests:500,pass:500,fail:0,cancelled:0,skipped:0,todo:0},audit:{root:0,frontend:0}});
 const commercial=gate=>record('gate',{gate,scope:'real-account',platforms:['olx','facebook'],result:'passed'});
 const physical=gate=>record('gate',{gate,scope:'physical-runtime',result:'passed'});
 const all=()=>{technical();for(const g of ['C01','C02','C03','C04','C05','C06'])commercial(g);for(const g of ['D01','D02','D03','D04'])physical(g);
 record('gate',{gate:'A4-sample',scope:'real-account',platforms:['olx','facebook'],result:'passed',sample:{publications:{olx:20,facebook:20},draftLeak:0,sales:10,falseSales:0,replies:50,guardRejects:3,floorViolations:0}});};
 const promoteAll=()=>{all();tick();advance(CLEAN_WINDOW_MS);for(const l of ['A1','A2','A3','A4'])assert.equal(level.promote(l,{ready:true}).ok,true);};
 return {store,dir,level,tick,advance,record,technical,commercial,physical,all,promoteAll,now:()=>now,jump:ms=>{now+=ms}};
}
test('promotion is sequential, rejects forged scope, and requires continuously observed clean window',t=>{
 const f=fixture(t);f.technical();f.tick();
 assert.equal(f.level.promote('A4',{ready:true}).ok,false);
 assert.ok(f.level.promote('A1',{ready:true}).gate.missing.includes('clean_72h'));
 f.jump(CLEAN_WINDOW_MS);f.tick();
 assert.equal(f.level.promote('A1',{ready:true}).ok,false);
 f.advance(CLEAN_WINDOW_MS);
 assert.equal(f.level.promote('A1',{ready:true}).ok,true);
 assert.ok(f.level.promote('A2',{ready:true}).gate.missing.includes('C02'));
 assert.throws(()=>f.record('gate',{gate:'C02',scope:'isolated-qa',result:'passed',platforms:['olx','facebook']}),/invalid/);
});
test('full evidence allows synthetic promotion in fixture only and is tied to release identity',t=>{
 const f=fixture(t);f.promoteAll();
 assert.equal(f.level.status({ready:true}).expandedAutonomy,true);
 assert.match(f.level.status({ready:true}).evidence_ref,/^[a-f0-9]{64}$/);
 const changed=new AutonomyLevel({store:f.store,releaseId:'c'.repeat(64),clock:f.now});
 assert.equal(changed.status({ready:true}).level,'A0');
});
test('commercial proof cannot be reused after switching the verified browser session',t=>{
 const f=fixture(t);f.promoteAll();
 fs.writeFileSync(path.join(f.dir,'sessions','olx.state.enc'),'new-account-fixture');
 const status=f.level.status({ready:true});
 assert.equal(status.level,'A0');
 assert.equal(status.nextGate.evidence.C02,undefined);
 assert.equal(status.nextGate.evidence['A4-sample'],undefined);
});
for(const [type,n] of [['duplicate_listing',2],['floor_violation',1],['false_sale',1],['commit_uncertain',3]]){
 test('automatic demotion: '+type,t=>{
  const f=fixture(t);f.promoteAll();
  for(let i=0;i<n;i++){f.level.incident({type,ref:'fixture-'+i},{ready:true});if(i<n-1)assert.equal(f.level.current(),'A4');}
  assert.equal(f.level.current(),'A0');
  assert.equal(f.level.status({ready:true}).expandedAutonomy,false);
  assert.equal(recordIncident(f.store,{type,ref:'fixture-0',at:f.now()}),false);
 });
}
test('open uncertain jobs block promotion and restart clean observation; repeated evidence is deduplicated',t=>{
 const f=fixture(t);f.all();f.tick();f.advance(CLEAN_WINDOW_MS);
 const job=f.store.addJob({platform:'olx',kind:'publish-listing'});
 f.store.setJobStatus(job.id,'awaiting_verification');
 f.tick();
 assert.ok(f.level.promote('A1',{ready:true}).gate.missing.includes('open_effect_uncertain'));
 f.jump(60000);f.store.setJobStatus(job.id,'published');f.tick();
 assert.equal(f.level.status({ready:true}).nextGate.monitor.cleanMs,0);
 assert.equal(f.level.promote('A1',{ready:true}).ok,false);
});
test('recovered and manually registered attempts share the same incident threshold',t=>{
 const f=fixture(t);f.promoteAll();f.jump(Date.now()-f.now()+1000);
 const job=f.store.addJob({platform:'olx',kind:'publish-listing'});
 f.store.claimNextJob({kinds:['publish-listing']});
 f.store.recoverInterruptedJobs();
 assert.equal(f.level.status({ready:true}).nextGate.monitor.recentUncertain,1);
 f.level.incident({type:'commit_uncertain',ref:job.id+':1'},{ready:true});
 f.level.incident({type:'commit_uncertain',ref:'other-attempt'},{ready:true});
 assert.equal(f.level.status({ready:true}).nextGate.monitor.recentUncertain,2);
 assert.equal(f.level.current(),'A4');
 f.level.incident({type:'commit_uncertain',ref:'third-attempt'},{ready:true});
 assert.equal(f.level.current(),'A0');
});
test('a channel startup gap suspends expanded autonomy without discarding qualification',t=>{
 const f=fixture(t);f.promoteAll();
 f.level.tick({ready:false});
 const status=f.level.status({ready:false});
 assert.equal(status.level,'A4');
 assert.equal(status.expandedAutonomy,false);
 assert.equal(f.tick().readyCleanMs,0);
});
test('the release fingerprint includes the frontend entry point and build config',async t=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const {sourceReleaseId}=await import('../src/autonomy/evidence.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-release-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 for(const name of ['src','tests','scripts','extensions','frontend/src','src-tauri/src','src-tauri/capabilities','src-tauri/icons'])fs.mkdirSync(path.join(dir,name),{recursive:true});
 for(const name of ['frontend/index.html','frontend/vite.config.js','frontend/package.json','frontend/package-lock.json','package.json','package-lock.json','src-tauri/build.rs','src-tauri/Cargo.toml','src-tauri/Cargo.lock','src-tauri/tauri.conf.json'])fs.writeFileSync(path.join(dir,name),'original');
 for(const name of ['frontend/index.html','frontend/vite.config.js']){
  const original=sourceReleaseId(dir);
  fs.appendFileSync(path.join(dir,name),' changed');
  assert.notEqual(sourceReleaseId(dir),original,name);
 }
});
test('three distinct pending external attempts in an hour automatically demote',t=>{
 const f=fixture(t);f.promoteAll();f.jump(Date.now()-f.now()+1000);
 for(let i=0;i<3;i++){
  const j=f.store.addJob({platform:'olx',kind:'publish-listing'});
  f.store.recordEvidence({entityType:'job',entityId:j.id,action:'publish-listing',status:'awaiting_verification',details:{attempt:1}});
  f.store.setJobStatus(j.id,'awaiting_verification');
 }
 f.tick();assert.equal(f.level.current(),'A0');
});
test('nonzero audit or incomplete suite cannot qualify; fixture never qualifies real account gates',t=>{
 const f=fixture(t);
 for(const audit of [{root:1,frontend:0},{root:0,frontend:1}]){
 assert.equal(validateQualification({kind:'technical',scope:'isolated-qa',releaseId,artifactSha256,checkedAt:f.now(),tests:{full:true,files:1,tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0},audit},{releaseId,at:f.now()}),false);}
 assert.throws(()=>f.record('gate',{gate:'C06',scope:'isolated-qa',result:'passed'}),/invalid/);
});

test('technical artifact import verifies TAP summary and both audit logs; tampering is rejected',async t=>{
 const fs=await import('node:fs'),os=await import('node:os'),path=await import('node:path');
 const {verifyTechnicalArtifact,artifactDigest}=await import('../src/autonomy/evidence.js');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-qualification-fixture-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const testSummary={full:true,files:1,tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0};
 const metadata={kind:'technical',scope:'isolated-qa',releaseId,checkedAt:Date.now(),tests:testSummary,audit:{root:0,frontend:0}};
 const log=path.join(dir,'homologation.log');
 fs.writeFileSync(log,'# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\nPHASE1_TEST_GATE='+JSON.stringify({...testSummary,ok:true})+'\n');
 for(const name of ['audit-root','audit-frontend'])fs.writeFileSync(path.join(dir,name+'.log'),JSON.stringify({metadata:{vulnerabilities:{total:0}}}));
 const artifact=path.join(dir,'qualification-artifact.json');
 const logs=Object.fromEntries(['homologation','audit-root','audit-frontend'].map(name=>[name,artifactDigest(path.join(dir,name+'.log'))]));
 fs.writeFileSync(artifact,JSON.stringify({...metadata,logs}));
 const record={...metadata,artifactSha256:artifactDigest(artifact)};
 assert.equal(verifyTechnicalArtifact(record,artifact),true);
 assert.throws(()=>verifyTechnicalArtifact({...record,tests:{...testSummary,tests:999}},artifact),/metadata_mismatch/);
 fs.appendFileSync(log,'tampered');
 assert.throws(()=>verifyTechnicalArtifact(record,artifact),/log_digest_mismatch/);
});
test('reviewing a confirmed incident preserves audit and restarts the clean window',async t=>{
 const {reviewIncident}=await import('../src/autonomy/gate.js');
 const f=fixture(t);f.promoteAll();f.level.incident({type:'floor_violation',ref:'fixture-review'},{ready:true});
 assert.equal(f.level.current(),'A0');
 assert.equal(reviewIncident(f.store,{type:'floor_violation',ref:'fixture-review',reviewRef:artifactSha256,at:f.now()}),true);
 assert.equal(reviewIncident(f.store,{type:'floor_violation',ref:'fixture-review',reviewRef:artifactSha256,at:f.now()}),false);
 assert.equal(f.level.status({ready:true}).nextGate.monitor.floorViolations,0);
 assert.ok(f.level.promote('A1',{ready:true}).gate.missing.includes('clean_72h'));
});
