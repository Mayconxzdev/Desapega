import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {createBackup,restoreBackup,computeSha256} from '../src/backup.js';
import {uploadImage} from '../src/uploads.js';

const jpeg=Buffer.from([255,216,255,224,0,2,255,217]).toString('base64');
function fixture(run){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-media-restore-'));
 const source=new Store(path.join(dir,'source')),dest=new Store(path.join(dir,'dest'));
 try{
  const photo=uploadImage(source.dataDir,{mime:'image/jpeg',base64:jpeg});
  const original=dest.addProduct({title:'Destino preservado',price:100});
  const product=source.addProduct({title:'Origem',price:200,photos:[photo.url]});
  const backup=createBackup({store:source,dataDir:source.dataDir});
  const bundle=JSON.parse(fs.readFileSync(backup.filePath,'utf8'));
  const restore=(edit=()=>{})=>{
   edit(bundle.payload);
   bundle.payloadSha256=computeSha256(JSON.stringify(bundle.payload));
   const file=path.join(dir,'import.json');fs.writeFileSync(file,JSON.stringify(bundle));
   return restoreBackup(file,{store:dest});
  };
  const imagePath=path.join(dest.dataDir,'uploads',photo.id);
  const unchanged=()=>assert.ok(dest.getProduct(original.id),'destination must survive failed restore');
  run({source,dest,photo,product,restore,imagePath,unchanged});
 }finally{source.close();dest.close();fs.rmSync(dir,{recursive:true,force:true});}
}
test('corrupt media fails before replacing destination database',()=>fixture(({restore,unchanged,imagePath})=>{
 assert.throws(()=>restore(p=>{p.uploads[0].sha256='0'.repeat(64);}),/corromp|integridade/i);
 unchanged();assert.equal(fs.existsSync(imagePath),false);
}));
test('duplicate and traversal media names fail closed',()=>fixture(({restore,unchanged})=>{
 assert.throws(()=>restore(p=>{p.uploads[0].name='../outside.jpg';}),/nome|upload|mídia/i);unchanged();
}));
test('restore refuses conflicting existing media and preserves bytes and database',()=>fixture(({restore,imagePath,unchanged})=>{
 fs.mkdirSync(path.dirname(imagePath),{recursive:true});fs.writeFileSync(imagePath,'existing');
 assert.throws(()=>restore(),/conflito|existente/i);unchanged();
 assert.equal(fs.readFileSync(imagePath,'utf8'),'existing');
}));
test('valid media restores and repeating the same restore is idempotent',()=>fixture(({restore,dest,product,imagePath})=>{
 assert.equal(restore().restoredUploads,1);assert.ok(dest.getProduct(product.id));
 assert.equal(fs.readFileSync(imagePath).toString('base64'),jpeg);
 assert.equal(restore().restoredUploads,1);
}));

test('duplicate valid media records are rejected',()=>fixture(({restore,unchanged})=>{
 assert.throws(()=>restore(p=>p.uploads.push({...p.uploads[0]})),/duplicad/i);unchanged();
}));
test('valid checksum cannot authorize a non-image payload',()=>fixture(({restore,unchanged})=>{
 assert.throws(()=>restore(p=>{
  const bytes=Buffer.from('not a photograph');
  Object.assign(p.uploads[0],{base64:bytes.toString('base64'),sha256:computeSha256(bytes),sizeBytes:bytes.length});
 }),/imagem|formato/i);unchanged();
}));
test('invalid database record does not create restored media',()=>fixture(({restore,unchanged,imagePath})=>{
 assert.throws(()=>restore(p=>{p.products.push({...p.products[0]});}));unchanged();
 assert.equal(fs.existsSync(imagePath),false);
}));

test('noncanonical base64 is rejected even with valid decoded checksum',()=>fixture(({restore,unchanged})=>{
 assert.throws(()=>restore(p=>{p.uploads[0].base64+='\n';}),/corromp|integridade/i);unchanged();
}));
test('later collision rolls back earlier restored file and database',()=>fixture(({restore,unchanged,imagePath,dest})=>{
 const conflicting='87654321-1234-1234-1234-123456789abc.jpg';
 const target=path.join(dest.dataDir,'uploads',conflicting);
 fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,'existing');
 assert.throws(()=>restore(p=>{p.uploads.push({...p.uploads[0],name:conflicting});}),/conflito/i);
 unchanged();assert.equal(fs.existsSync(imagePath),false);
 assert.equal(fs.readFileSync(target,'utf8'),'existing');
}));
