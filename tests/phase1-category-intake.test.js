import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {SalesNlpProcessor,extractProductFields} from '../src/sales/nlp.js';
import {WorkerQueue} from '../src/worker.js';
import {createBackup,restoreBackup} from '../src/backup.js';

test('explicit category travels from the seller caption to SQLite, both listing drafts and backup',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-category-'));
 let store=new Store(dir),other;
 try{
  const nlp=new SalesNlpProcessor({store});
  const input={senderKey:'fixture',messageId:'category-1',isFromMe:true,text:'iPhone 13, usado; Categoria: Celulares; Quero 1900.',media:[{url:'/uploads/fixture.jpg'}]};
  const r=await nlp.handleSellerMessage(input);
  assert.equal(r.action,'product_queued');assert.equal(r.product.category,'Celulares');
  assert.equal(extractProductFields('iPhone 13, quero 1900').category,'');
  assert.equal(extractProductFields('Categoria: Celulares; Categoria: Outros').category,'');
  store.close();store=new Store(dir);
  assert.equal(store.getProduct(r.product.id).category,'Celulares');
  await new WorkerQueue({store}).processAll();
  for(const platform of ['olx','facebook'])assert.equal(store.getListingByProductAndPlatform(r.product.id,platform).data.category,'Celulares');
  const backup=createBackup({store,dataDir:dir});other=new Store(path.join(dir,'restore'));
  restoreBackup(backup.filePath,{store:other});
  assert.equal(other.getProduct(r.product.id).category,'Celulares');
 }finally{other?.close();store.close();fs.rmSync(dir,{recursive:true,force:true});}
});
