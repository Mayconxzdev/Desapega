import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {workAll} from '../src/worker.js';
function withStore(fn){
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-test-'));
  const store=new Store(dir);
  try {return fn(store,dir)}finally{store.close();rmSync(dir,{force:true,recursive:true});}
}
test('prepara dois rascunhos e uma tarefa por plataforma sem duplicar',()=>withStore(store=>{
  const product=store.addProduct({title:'Samsung Galaxy A54',price:900,description:'Exemplo'});
  const j1=store.addPrepareJob(product.id,'olx');
  const j2=store.addPrepareJob(product.id,'facebook');
  const j3=store.addPrepareJob(product.id,'olx');
  assert.equal(j1.id,j3.id);
  assert.notEqual(j1.id,j2.id);
  const finished=workAll(store);
  assert.equal(finished.length,2);
  assert.equal(store.listListings().length,2);
  assert.equal(store.listListings().every(l=>l.status==='draft'&&l.externalUrl===null),true);
  assert.equal(store.listJobs().every(j=>j.status==='prepared'),true);
  assert.equal(workAll(store).length,0);
}));
test('habilidades aprendidas começam como rascunho e são versionadas',()=>withStore(store=>{
  const r=store.createTeachRun('lab','publish');
  const skill=store.finishTeachRun(r.id,[{kind:'fill',selector:{css:'#lab-title'},input:'title'}]);
  assert.equal(skill.status,'draft');
  assert.equal(store.reviewSkill(skill.id).status,'reviewed');
  const r2=store.createTeachRun('lab','publish');
  const skill2=store.finishTeachRun(r2.id,[{kind:'click',selector:{css:'#lab-publish'},critical:true}]);
  assert.equal(skill2.version,2);
  assert.throws(()=>store.finishTeachRun(r.id,[]));
}));
test('dados persistem no arquivo SQLite após reiniciar',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'desapega-persist-'));
  try {
    let store=new Store(dir);
    const p=store.addProduct({title:'iPhone SE 2022',price:1200,description:'Uso normal'});
    store.close();store=new Store(dir);
    assert.equal(store.getProduct(p.id).title,'iPhone SE 2022');
    assert.ok(store.listAudit().some(a=>a.action==='product.created'));
    store.close();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
