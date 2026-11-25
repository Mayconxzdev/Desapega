import test from 'node:test';
import assert from 'node:assert/strict';
import {Provisioner,PROVISION_STATES} from '../src/provisioner.js';
import {setupReadiness,commercialOperations} from '../src/setup-readiness.js';
function memory(){const m=new Map();return {getSetting:(k,d)=>m.get(k)??d,setSetting:(k,v)=>m.set(k,v),audit(){}};}
test('browser installation error rechecks real capability before another attempt; concurrent setup calls share one install',async()=>{
 const store=memory();let calls=0,available=false,release;
 const wait=new Promise(r=>release=r);
 const p=new Provisioner({store,installerRunner:async()=>{calls++;await wait;available=true;throw Error('installer failed after browser became available');}});
 const opts={verifyIntegrity:async()=>({available,version:'verified-edge'})};
 const first=p.provisionBrowser(opts),second=p.provisionBrowser(opts);release();
 const results=await Promise.all([first,second]);assert.equal(calls,1);assert.equal(results[0].state,PROVISION_STATES.PRONTO);assert.deepEqual(results[0],results[1]);assert.equal(results[0].selectedMethod,'verified-existing-browser');assert.equal(p.getStatus().components.browser.integrityOk,true);
});
test('setup cannot confuse local readiness, account login or rules with permission for all commercial operations',()=>{
 const store=memory(),accounts={olx:{status:'connected'},facebook:{status:'connected'}};store.getAccount=id=>accounts[id];
 store.setSetting('setup_completed',true);store.setSetting('setup_rules_confirmed',true);
 store.setSetting('homologation.platforms',{olx:{homologatedOperations:[...commercialOperations]},facebook:{homologatedOperations:[...commercialOperations]}});
 const local={overallState:'pronto',components:{browser:{state:'pronto',integrityOk:true}}};
 let allow=false;
 const args={store,config:{livePublishingEnabled:true},provisioner:{getStatus:()=>local},whatsapp:{getStatus:()=>({status:'connected'})},telegram:{getStatus:()=>({enabled:false,running:false})},operationAuthorizationPolicy:()=>({allowed:allow}),aiStatus:{activeProvider:'deterministic'}};
 let r=setupReadiness(args);assert.equal(r.localReady,true);assert.equal(r.commercialReady,false);assert.equal(r.platforms.olx.reason,'authorization_required');
 allow=true;r=setupReadiness(args);assert.equal(r.commercialReady,true);
 accounts.facebook.status='disconnected';r=setupReadiness(args);assert.equal(r.commercialReady,false);assert.equal(r.platforms.facebook.reason,'login_required');
 accounts.facebook.status='connected';args.config.livePublishingEnabled=false;r=setupReadiness(args);assert.equal(r.commercialReady,false);
 args.config.livePublishingEnabled=true;store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish']},facebook:{homologatedOperations:[...commercialOperations]}});
 r=setupReadiness(args);assert.equal(r.commercialReady,false);assert.equal(r.platforms.olx.reason,'homologation_required');
 assert.equal(r.platforms.olx.pending.length,commercialOperations.length-1);
});
