import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {createBackup,restoreBackup,computeSha256} from '../src/backup.js';
import {confirmProductSale} from '../src/sales/inventory-runtime.js';
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-authority-'));
 const source=new Store(path.join(dir,'source')),dest=new Store(path.join(dir,'dest'));
 try{fn({source,dest,dir});}finally{source.close();dest.close();fs.rmSync(dir,{recursive:true,force:true});}
}
test('account status refresh preserves own encrypted session and label; explicit null revokes',()=>fixture(({source})=>{
 const saved={storageStatePath:'fixture-state'};
 source.upsertAccount({platform:'olx',status:'connected',accountLabel:'Fixture',session:saved});
 source.upsertAccount({platform:'olx',status:'connected',capabilities:{readInbox:true}});
 assert.deepEqual(source.getAccountSession('olx'),saved);assert.equal(source.getAccount('olx').accountLabel,'Fixture');
 source.upsertAccount({platform:'olx',status:'disconnected',session:null});
 assert.equal(source.getAccountSession('olx'),null);
}));
test('backup exports no machine authority and restore ignores injected proof, preserving destination credentials only',()=>fixture(({source,dest,dir})=>{
 const p=source.addProduct({title:'Celular QA',price:500});
 const dangerous={'homologation.platforms':{olx:{homologatedOperations:['publish']}},'homologated_operations':['publish'],'setup_completed':true,'setup_rules_confirmed':true,'worker.paused':false,'ai.provision.verified':{modelId:'fake'},'ai.config':{provider:'ollama'},'telegram_allowed_chats':['12345'],'integrations.lab.controls.v1':{externalObserversEnabled:true},'unknown.future':{arbitrary:'private'}};
 for(const [k,v] of Object.entries(dangerous))source.setSetting(k,v);
 const receipt='sales.receipt.'+'a'.repeat(64);
 source.setSetting(receipt,{action:'product_queued',at:1000});
 source.setSetting('sales.facts.'+p.id,{invoice:{value:true,revision:1}});
 const backup=createBackup({store:source});
 const bundle=JSON.parse(fs.readFileSync(backup.filePath,'utf8'));
 for(const k of Object.keys(dangerous))assert.equal(Object.hasOwn(bundle.payload.settings,k),false,k);
 Object.assign(bundle.payload.settings,dangerous);bundle.payloadSha256=computeSha256(JSON.stringify(bundle.payload));
 const file=path.join(dir,'legacy.json');fs.writeFileSync(file,JSON.stringify(bundle));
 dest.upsertAccount({platform:'olx',status:'connected',accountLabel:'Own',session:{storageStatePath:'own-state'}});
 dest.setSetting('homologation.platforms',dangerous['homologation.platforms']);dest.setSetting('homologated_operations',['publish']);
 dest.setSetting('ai.config',{provider:'deterministic'});dest.setSetting('telegram_allowed_chats',['67890']);
 dest.setSetting(receipt,{action:'product_queued',at:2000});
 restoreBackup(file,{store:dest});
 assert.equal(dest.getSetting('homologation.platforms',null),null);assert.equal(dest.getSetting('homologated_operations',null),null);
 assert.equal(dest.getAccount('olx').status,'session_unverified');assert.deepEqual(dest.getAccountSession('olx'),{storageStatePath:'own-state'});
 assert.deepEqual(dest.getSetting('ai.config'),{provider:'deterministic'});assert.deepEqual(dest.getSetting('telegram_allowed_chats'),['67890']);
 assert.equal(dest.getSetting('ai.provision.verified',null),null);assert.equal(dest.getSetting('setup_completed'),false);
 assert.equal(dest.getSetting('worker.paused'),true);assert.equal(dest.getSetting('sales.publication-hold'),true);
 assert.equal(dest.getSetting(receipt).at,2000);assert.equal(dest.getSetting('sales.facts.'+p.id).invoice.value,true);
 assert.equal(dest.getSetting('unknown.future',null),null);
}));
test('stale backup cannot roll back a confirmed sale in the destination',()=>fixture(({source})=>{
 const p=source.addProduct({title:'Celular QA',price:500});
 const backup=createBackup({store:source});
 confirmProductSale(source,p.id,{soldPlatform:'olx'});
 assert.throws(()=>restoreBackup(backup.filePath,{store:source}),/venda|antigo/i);
 assert.equal(source.getSetting('sales.confirmed-sold.'+p.id),true);
}));
