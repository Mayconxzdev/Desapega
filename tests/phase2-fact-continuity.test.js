import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.js';
import {SalesNlpProcessor} from '../src/sales/nlp.js';
import {NegotiationEngine} from '../src/sales/negotiation.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';
import {factReplyCurrent,confirmedFacts,previousFactReply} from '../src/sales/fact-runtime.js';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'desapega-facts-')),store=new Store(dir);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const p=store.addProduct({title:'iPhone 13',price:1900});
 const notifications=new NotificationRuntime({store});
 const engine=new NegotiationEngine({store,notifications}),nlp=new SalesNlpProcessor({store,notifications});
 const query=(platform,thread,id,text,product=p)=>engine.processIncomingBuyerMessage({platform,productId:product.id,conversationExternalId:thread,messageExternalId:id,text,enqueueReply:true});
 const cmd=(id,text)=>nlp.handleSellerMessage({senderKey:'fixture',messageId:id,text,isFromMe:true});
 return {store,p,query,cmd};
}
test('fact answer only follows up latest relevant questions across platforms',async t=>{
 const {store,p,query,cmd}=fixture(t);
 const old=await query('olx','a','q1','Tem nota fiscal?');
 await query('olx','a','q2','Desisti, obrigado.');
 const active=await query('facebook','b','q3','Tem nota fiscal?');
 const result=await cmd('s1','Tem nota fiscal #'+p.id.slice(0,8));
 assert.equal(result.action,'fact_confirmed');assert.equal(result.jobs.length,1);
 assert.equal(result.jobs[0].platform,'facebook');assert.equal(result.jobs[0].payload.sourceMessageId,'q3');
 assert.equal(store.getJob(old.replyJob.id).status,'cancelled');
 assert.equal(store.getJob(active.replyJob.id).status,'cancelled');
 assert.equal(factReplyCurrent(store,result.jobs[0]),true);
 await query('facebook','b','q4','Não tenho mais interesse.');
 assert.equal(factReplyCurrent(store,result.jobs[0]),false);
});
test('explicit correction invalidates queued prior revision and replaces only current unsent replies',async t=>{
 const {store,p,query,cmd}=fixture(t);
 await query('olx','a','q1','Tem nota fiscal?');
 const initial=await cmd('s1','Tem nota fiscal #'+p.id.slice(0,8));
 assert.equal(initial.jobs.length,1);
 const other=store.addProduct({title:'Outro aparelho',price:1000});
 await query('facebook','other','q2','Tem nota fiscal?',other);
 const correction=await cmd('s2','Desapega, corrigindo: não tem nota fiscal #'+p.id.slice(0,8));
 assert.equal(correction.action,'fact_confirmed');assert.equal(correction.jobs.length,1);
 assert.equal(store.getJob(initial.jobs[0].id).status,'cancelled');
 assert.equal(factReplyCurrent(store,initial.jobs[0]),false);
 assert.match(correction.jobs[0].payload.body,/não acompanha nota fiscal/);
 assert.equal(confirmedFacts(store,p.id).invoice.revision,2);
 assert.equal(confirmedFacts(store,other.id).invoice,undefined);
 assert.equal((await cmd('s2','Desapega, corrigindo: não tem nota fiscal #'+p.id.slice(0,8))).action,'duplicate_command');
});
test('battery question gives a typed answer example and no raw buyer data',async t=>{
 const {store,p,query}=fixture(t);
 await query('olx','a','q1','Qual a saúde da bateria?');
 const notice=store.listOutbox().find(x=>x.idempotencyKey==='missing-fact:'+p.id+':battery');
 assert.ok(notice);assert.match(notice.payload.text,/bateria 87%/i);assert.doesNotMatch(notice.payload.text,/tem nota fiscal/i);
});

test('completed acknowledgement needs its own verified external identity for fact follow-up',async t=>{
 const {store,p,query,cmd}=fixture(t);
 const good=await query('olx','a','question1','Tem nota fiscal?');
 const unknown=await query('facebook','b','question2','Tem nota fiscal?');
 for(const r of [good,unknown])store.setJobStatus(r.replyJob.id,'completed');
 const old=store.getJob(good.replyJob.id);
 store.recordEvidence({entityType:'job',entityId:old.id,action:'reply-buyer',status:'completed',details:{platform:old.platform,attempt:old.attempts,verified:true,messageExternalId:'acknowledged-1'}});
 const result=await cmd('s1','Tem nota fiscal #'+p.id.slice(0,8));
 assert.equal(result.jobs.length,1);
 const job=result.jobs[0];
 assert.equal(job.payload.priorReplyJobId,old.id);
 assert.deepEqual(previousFactReply(store,job),{id:'acknowledged-1',text:old.payload.body});
 assert.equal(factReplyCurrent(store,job),true);
 store.recordEvidence({entityType:'job',entityId:old.id,action:'reconciled',status:'verified',details:{platform:old.platform,attempt:old.attempts,verified:true,messageExternalId:'conflicting-2'}});
 assert.equal(previousFactReply(store,job),null);
 assert.equal(factReplyCurrent(store,job),false);
});
