import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {withSellerReceipt,readIntake,writeIntake,clearIntake,mergeIntake,sellerPrice,safeSellerDescription} from '../src/sales/seller-intake.js';
import {confirmProductSale,requestAvailability,availabilityJobCurrent,reconcileLatePublication,isPublicationHeld,setPublicationHold} from '../src/sales/inventory-runtime.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';
function settings(path){
 const db=new DatabaseSync(path);db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL)');
 return {db,getSetting(k,f=null){const r=db.prepare('SELECT value FROM settings WHERE key=?').get(k);return r?JSON.parse(r.value):f;},setSetting(k,v){db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(k,JSON.stringify(v));},deleteSetting(k){db.prepare('DELETE FROM settings WHERE key=?').run(k);},transaction(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
test('seller receipt survives a real SQLite reopen and a failed command rolls back',()=>{
 const dir=mkdtempSync(join(tmpdir(),'desapega-intake-'));const path=join(dir,'test.db');let s=settings(path);
 try{
  assert.throws(()=>withSellerReceipt(s,'wa:1',['a'],()=>{writeIntake(s,'wa:1',{fields:{title:'Phone'}});throw Error('failure');}),/failure/);
  assert.equal(readIntake(s,'wa:1'),null);
  const run=()=>withSellerReceipt(s,'wa:1',['a'],()=>{writeIntake(s,'wa:1',{fields:{title:'Phone'}});return {action:'draft'};});
  assert.equal(run().action,'draft');s.db.close();s=settings(path);
  assert.equal(run().action,'duplicate_command');assert.equal(readIntake(s,'wa:1').fields.title,'Phone');
  assert.equal(withSellerReceipt(s,'wa:1',['a','b'],()=>assert.fail()).action,'partial_duplicate_command');
  assert.equal(withSellerReceipt(s,'wa:2',['a'],()=>({action:'other'})).action,'other');
  clearIntake(s,'wa:1');assert.equal(readIntake(s,'wa:1'),null);
 }finally{s.db.close();rmSync(dir,{recursive:true,force:true});}
});
test('explicit monetary values, ambiguity, storage and battery are distinguished',()=>{
 assert.equal(sellerPrice('iPhone 13 128 GB, bateria 89%, R$ 1.850,50'),185050);
 assert.equal(sellerPrice('iPhone 13, 1800'),180000);
 assert.equal(sellerPrice('128 GB, bateria 90%'),null);
 assert.equal(sellerPrice('R$ 1000 ou R$ 1200'),null);
 assert.equal(sellerPrice('por 128 GB'),null);
 assert.equal(sellerPrice('95',{allowBare:true}),9500);
});
test('separate photos, price and model merge without leaking private fields or inventing data',()=>{
 const first=mergeIntake(null,{text:'iPhone 13 128 GB',fields:{model:'iPhone 13',storage:'128 GB'},photos:['/api/media/a.jpg']});
 const next=mergeIntake(first,{text:'R$ 1800; Rua Exemplo 22; bateria 89%',fields:{batteryHealth:89},photos:['/api/media/a.jpg','/api/media/b.jpg']});
 assert.equal(next.fields.priceCents,180000);assert.equal(next.fields.storage,'128 GB');assert.equal(next.fields.batteryHealth,89);assert.equal(next.photos.length,2);assert.ok(!next.descriptions.join(' ').includes('Rua'));
 assert.equal(mergeIntake(next,{text:'Galaxy S23',fields:{model:'Galaxy S23'}}).conflict,true);
 assert.equal(safeSellerDescription('CPF 12345678900; aparelho conservado'),'aparelho conservado');
});
function inventory(){
 let data={settings:{},products:[{id:'p',title:'Phone'}],listings:[{id:'a',productId:'p',platform:'olx',status:'published',externalUrl:'https://olx.com.br/a'},{id:'b',productId:'p',platform:'facebook',status:'published',externalUrl:'https://facebook.com/b'}],jobs:[{id:'publish',productId:'p',kind:'publish-listing',status:'queued'},{id:'reply',productId:'p',kind:'reply-buyer',status:'queued'}],approvals:[{id:'offer',productId:'p',status:'pending'}]};
 const store={transaction(fn){const prev=structuredClone(data);try{return fn();}catch(e){data=prev;throw e;}},getSetting(k,f){return data.settings[k]??f;},setSetting(k,v){data.settings[k]=v;},getProduct(id){return data.products.find(p=>p.id===id);},getListing(id){return data.listings.find(l=>l.id===id);},listListings(){return data.listings;},listJobs(q){return data.jobs.filter(j=>Object.entries(q).every(([k,v])=>j[k]===v));},getJob(id){return data.jobs.find(j=>j.id===id);},setJobStatus(id,status){this.getJob(id).status=status;},addJob(j){const old=data.jobs.find(x=>x.idempotencyKey===j.idempotencyKey);if(old)return old;const job={...j,status:'queued',id:'j'+data.jobs.length};data.jobs.push(job);return job;},updateListingStatus(id,status){const l=this.getListing(id);l.status=status;return l;},listApprovals(q){return data.approvals.filter(a=>a.status===q.status);},resolveApproval(id,v){Object.assign(data.approvals.find(a=>a.id===id),v);},audit(){}};
 return {store,state:()=>data};
}
test('sale closes approvals and cancels unstarted work while external listings await confirmation',()=>{
 const f=inventory(),s=f.store;const result=confirmProductSale(s,'p',{soldPlatform:'olx'});
 assert.equal(result.listings.length,2);assert.equal(f.state().approvals[0].status,'expired');assert.equal(s.getJob('publish').status,'cancelled');assert.equal(s.getJob('reply').status,'cancelled');
 assert.equal(s.getListing('a').status,'published');assert.equal(s.getJob(result.listings[0].jobId).payload.availability,'sold');assert.equal(s.getJob(result.listings[1].jobId).payload.availability,'paused');
 const count=f.state().jobs.length;assert.equal(confirmProductSale(s,'p',{soldPlatform:'olx'}).duplicate,true);assert.equal(f.state().jobs.length,count);assert.throws(()=>requestAvailability(s,'a','active'),/vendido/);
});
test('new availability supersedes queued work, and a late publication is closed after sale',()=>{
 const f=inventory(),s=f.store;const first=requestAvailability(s,'a','paused');const second=requestAvailability(s,'a','active');
 assert.equal(s.getJob(first.jobId).status,'cancelled');assert.equal(availabilityJobCurrent(s,s.getJob(first.jobId)),false);assert.equal(availabilityJobCurrent(s,s.getJob(second.jobId)),true);
 confirmProductSale(s,'p',{soldPlatform:'facebook'});const late=reconcileLatePublication(s,s.getListing('a'));assert.equal(s.getJob(late.jobId).payload.availability,'paused');
});
function outbox(){const items=[];return {items,getSetting(k,f){return f;},enqueueOutbox(v){const row={...v,id:String(items.length),status:'pending'};items.push(row);return row;},listOutbox(q){return items.filter(x=>x.status===q.status);},claimPendingOutbox(n,topic){return items.filter(x=>x.status==='pending'&&x.topic===topic).slice(0,n).map(x=>{x.status='sending';return x;});},markOutboxSent(id){items.find(x=>x.id===id).status='sent';},markOutboxFailed(id,error,{retryable}){Object.assign(items.find(x=>x.id===id),{status:retryable?'pending':'failed',error});}};}
test('notifications choose Telegram only if WhatsApp is unavailable; bound recipient never changes',async()=>{
 const store=outbox(),sent=[];const whatsapp={status:'disconnected',authorizedSellerPhone:'111',sendMessage:async(...a)=>{sent.push(a);return {messageId:'m'};}};let ids=['222'];const telegram={getStatus:()=>({allowedChatIds:ids,enabled:true,running:true}),sendMessage:async(...a)=>{sent.push(a);return {message_id:7};}};
 const n=new NotificationRuntime({store,whatsapp,telegram});n.enqueue('offer','k');whatsapp.status='connected';assert.equal(await n.flush(),1);assert.deepEqual(sent,[['222','offer']]);
 n.enqueue('next','l');assert.equal(await n.flush(),1);assert.deepEqual(sent.at(-1),['111','next']);
 n.enqueue('private','z',{channel:'telegram',recipient:'222'});ids=['333'];assert.equal(await n.flush(),0);assert.equal(store.items.at(-1).status,'failed');assert.equal(sent.length,2);
});
test('uncertain send and interrupted sending are never automatically retried',async()=>{
 const store=outbox(),whatsapp={status:'connected',authorizedSellerPhone:'111',sendMessage:async()=>{throw Error('connection lost');}};const n=new NotificationRuntime({store,whatsapp});
 n.enqueue('offer','k');assert.equal(await n.flush(),0);assert.equal(store.items[0].status,'failed');assert.equal(await n.flush(),0);
 const item=n.enqueue('restart','r');item.status='sending';n.recover();assert.equal(item.status,'failed');
});
test('global and product publication holds survive independent resume and late publication',()=>{
 const f=inventory(),s=f.store;
 setPublicationHold(s,true);assert.equal(isPublicationHeld(s,'p'),true);
 setPublicationHold(s,true,'p');setPublicationHold(s,false);assert.equal(isPublicationHeld(s,'p'),true);
 const late=reconcileLatePublication(s,s.getListing('a'));assert.equal(s.getJob(late.jobId).payload.availability,'paused');
 setPublicationHold(s,false,'p');assert.equal(isPublicationHeld(s,'p'),false);
 assert.throws(()=>setPublicationHold(s,true,'missing'),/não encontrado/);
});
