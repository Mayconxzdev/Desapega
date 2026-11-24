import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {NotificationRuntime} from '../src/sales/notification-runtime.js';
test('notificação sobrevive a reinício, espera conexão e não duplica entrega',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-notify-'));
 let store=new Store(dir);
 const wa={status:'disconnected',dedicatedMode:true,authorizedSellerPhone:'5500000000000',sendMessage:async()=>({messageId:'fixture-id'})};
 try{
  let rt=new NotificationRuntime({store,whatsapp:wa});
  rt.enqueue('teste','same-key');rt.enqueue('teste','same-key');
  assert.equal(await rt.flush(),0);
  store.close();store=new Store(dir);
  rt=new NotificationRuntime({store,whatsapp:wa});
  wa.status='connected';
  assert.equal(await rt.flush(),1);
  assert.equal(await rt.flush(),0);
  assert.equal(store.listOutbox({status:'sent'}).length,1);
  rt.enqueue('incerta','another-key');wa.sendMessage=async()=>{throw Error('network')};
  assert.equal(await rt.flush(),0);assert.equal(await rt.flush(),0);
  assert.equal(store.listOutbox({status:'failed'}).length,1);
  rt.enqueue('interrompida','third-key');store.claimPendingOutbox(1,'seller-notification');
  rt.recover();
  assert.equal(store.listOutbox({status:'failed'}).length,2);
 }finally{store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
