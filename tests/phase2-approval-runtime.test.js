import test from 'node:test';
import assert from 'node:assert/strict';
import {decideOffer,matchOffer,approvalReplyCurrent} from '../src/sales/approval-runtime.js';
function fixture(){
 let state={approval:{id:'abc12345-test',type:'discount',status:'pending',productId:'p',conversationId:'c',payload:{offeredCents:180000,platform:'olx',sourceMessageId:'m1'}},jobs:[],sold:false,latest:'m1',minPriceCents:175000};
 const store={transaction(fn){const previous=structuredClone(state);try{return fn();}catch(e){state=previous;throw e;}},getApproval:id=>id===state.approval.id?state.approval:null,getSetting:()=>state.sold,getConversation:()=>({id:'c',platform:'olx',productId:'p'}),getProduct:()=>({priceCents:190000,minPriceCents:state.minPriceCents}),listMessages:()=>[{direction:'inbound',externalId:state.latest}],resolveApproval(id,{status}){state.approval={...state.approval,status};return state.approval;},addJob(j){state.jobs.push(j);return j;},audit(){}};
 return {store,state:()=>state};
}
test('shared decision writes one reply, never marks a sale, and repeated approval is idempotent',()=>{
 const f=fixture(),result=decideOffer(f.store,'abc12345-test',{status:'approved',channel:'telegram'});
 assert.equal(result.approval.status,'approved');assert.equal(result.queuedJobs.length,1);
 assert.equal(f.state().jobs[0].kind,'reply-buyer');assert.equal(f.state().jobs[0].payload.sourceMessageId,'m1');assert.equal(f.state().sold,false);
 assert.equal(decideOffer(f.store,'abc12345-test',{status:'approved'}).duplicate,true);assert.equal(f.state().jobs.length,1);
 assert.throws(()=>decideOffer(f.store,'abc12345-test',{status:'rejected'}),/decidida/);
});
test('stale offer, sold product and failure to enqueue cannot leave an approved offer',()=>{
 const f=fixture();f.state().latest='m2';assert.throws(()=>decideOffer(f.store,'abc12345-test',{status:'approved'}),/recente/);
 f.state().latest='m1';f.state().sold=true;assert.throws(()=>decideOffer(f.store,'abc12345-test',{status:'approved'}),/confirmada/);
 f.state().sold=false;f.store.addJob=()=>{throw Error('disk');};assert.throws(()=>decideOffer(f.store,'abc12345-test',{status:'approved'}),/disk/);assert.equal(f.state().approval.status,'pending');
});

test('an offer approval is rejected when its conversation points to another product or platform',()=>{
 const wrongProduct=fixture();wrongProduct.store.getConversation=()=>({id:'c',platform:'olx',productId:'other'});
 assert.throws(()=>decideOffer(wrongProduct.store,'abc12345-test',{status:'approved'}),/divergente/);
 assert.equal(wrongProduct.state().approval.status,'pending');assert.equal(wrongProduct.state().jobs.length,0);
 const wrongPlatform=fixture();wrongPlatform.store.getConversation=()=>({id:'c',platform:'facebook',productId:'p'});
 assert.throws(()=>decideOffer(wrongPlatform.store,'abc12345-test',{status:'approved'}),/divergente/);
 assert.equal(wrongPlatform.state().approval.status,'pending');assert.equal(wrongPlatform.state().jobs.length,0);
});
test('amount ambiguity requires reference or unique product and ignores non-offer approvals',()=>{
 const a={id:'abcd1234-first',type:'closing',status:'pending',productId:'p1',payload:{offeredCents:180000}},b={...a,id:'efgh1234-second',productId:'p2'},c={...a,id:'aaaa1111-third',type:'publish'};
 assert.equal(matchOffer([a,b,c],{amountCents:180000}),null);
 assert.equal(matchOffer([a,b,c],{reference:'abcd1234'}),a);
 assert.equal(matchOffer([a,b,c],{amountCents:180000,products:[{id:'p2',model:'Galaxy S23'}],query:'Aceitar Galaxy S23'}),b);
});
test('explicit model never matches a shorter model name inside another phone model',()=>{
 const a={id:'abcd1234-first',type:'closing',status:'pending',productId:'p1',payload:{offeredCents:180000}},b={...a,id:'efgh1234-second',productId:'p2'};
 const products=[{id:'p1',model:'iPhone 13'},{id:'p2',model:'iPhone 13 Pro'}];
 assert.equal(matchOffer([a,b],{amountCents:180000,products,query:'Aceitar iPhone 13 Pro',explicitModel:'iPhone 13 Pro'}),b);
 assert.equal(matchOffer([a,b],{reference:'abcd1234',products,query:'Aceitar iPhone 13 Pro',explicitModel:'iPhone 13 Pro'}),null);
});

test('queued seller decision is fenced against a later buyer message, changed identity or sale',()=>{
 const f=fixture(),{queuedJobs:[job]}=decideOffer(f.store,'abc12345-test',{status:'approved'});
 assert.equal(approvalReplyCurrent(f.store,job),true);
 f.state().minPriceCents=185000;assert.equal(approvalReplyCurrent(f.store,job),false);
 f.state().minPriceCents=175000;
 f.state().latest='m2';assert.equal(approvalReplyCurrent(f.store,job),false);
 f.state().latest='m1';f.state().sold=true;assert.equal(approvalReplyCurrent(f.store,job),false);
 f.state().sold=false;assert.equal(approvalReplyCurrent(f.store,{...job,platform:'facebook'}),false);
 assert.equal(approvalReplyCurrent(f.store,{...job,productId:'other'}),false);
 assert.equal(approvalReplyCurrent(f.store,{...job,payload:{...job.payload,body:'Texto diferente'}}),false);
});
