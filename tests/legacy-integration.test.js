import test from 'node:test';
import assert from 'node:assert/strict';
import { listingIdentity,verifyListingCard,displayedPrices } from '../src/platforms/listing-evidence.js';
import { WorkerQueue } from '../src/worker.js';

for (const [platform,url] of [['olx','https://www.olx.com.br/item-123456789'],['facebook','https://www.facebook.com/marketplace/item/123456789/']]) {
  test(platform+': confirmação exige identidade, título, preço e estado no mesmo card',()=>{
    const card={url,title:'iPhone 13',text:'iPhone 13 R$ 1.900,00',active:true};
    const input={platform,expectedUrl:url,title:card.title,priceCents:190000};
    assert.ok(verifyListingCard({...input,cards:[card]}));
    for (const cards of [[{...card,active:false}],[{...card,title:'iPhone 13 Pro'}],[{...card,text:'R$ 1.900,01'}],[{...card,text:'R$ 1.900,00 R$ 2.000,00'}],[card,card],[{...card,text:'iPhone 13'},{...card,title:'Outro'}]]) {
      assert.equal(verifyListingCard({...input,cards}),null);
    }
    assert.equal(listingIdentity(platform,'https://example.org/item-123456789'),null);
    assert.equal(listingIdentity(platform,url.replace('https://','https://user:pass@')),null);
  });
}
test('preço exibido é interpretado sem truncamento',()=>{
  assert.deepEqual(displayedPrices('R$ 1.999,99'),[199999]);
  assert.deepEqual(displayedPrices('R$ 1999,99'),[199999]);
});
test('payload não pode liberar operação não homologada nem substituir chave global desligada',()=>{
  const flags={approved:true,validatedAdapter:true,complianceApproved:true};
  const make=(live,ops)=>new WorkerQueue({config:{livePublishingEnabled:live},store:{getSetting:()=>({olx:{homologatedOperations:ops}})}});
  assert.equal(make(false,['publish'])._isOperationAllowed('olx','publish',flags),false);
  assert.equal(make(true,[])._isOperationAllowed('olx','publish',flags),false);
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../src/store.js';
import {SalesNlpProcessor} from '../src/sales/nlp.js';
test('fotos do vendedor persistem após reinício e intenção respeita homologação de cada plataforma',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desapega-legacy-'));
  let store=new Store(dir);
  try {
    const sender='seller-fixture';
    await new SalesNlpProcessor({store}).handleSellerMessage({senderKey:sender,media:[{id:'img',url:'/api/media/mock.jpg'}]});
    store.close();store=new Store(dir);
    const result=await new SalesNlpProcessor({store}).handleSellerMessage({senderKey:sender,text:'Publica iPhone 13 128 GB, bateria 85%, R$ 1.900'});
    assert.equal(result.action,'product_queued');
    assert.deepEqual(result.product.photos,['/api/media/mock.jpg']);
    assert.equal(result.jobs.length,2);
    assert.ok(result.jobs.every(j=>j.payload.publishRequested));
    // In-memory fixture only: one platform authenticated and reviewed.
    store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish']}});
    store.upsertAccount({platform:'olx',status:'connected'});
    const run=store.createTeachRun('olx','publish');
    const skill=store.finishTeachRun(run.id,[{kind:'fill',selector:{css:'#title'},input:'title'}]);
    store.reviewSkill(skill.id);
    const worker=new WorkerQueue({store,config:{livePublishingEnabled:true},operationAuthorizationPolicy: (platform,operation) => ({allowed:platform==='olx'&&['publish','uploadPhotos','readInbox','verifyOperation','listListings','prepareForm'].includes(operation),mode:'synthetic-fixture'}),});
    await worker.processNext();await worker.processNext();
    assert.equal(store.listJobs({kind:'publish-listing'}).length,0,'upload must also be homologated');
    store.setSetting('homologation.platforms',{olx:{homologatedOperations:['publish','uploadPhotos']}});
    assert.equal(worker.promotePendingPublications().length,1);
    assert.equal(worker.promotePendingPublications().length,0,'promotion must be idempotent');
    const jobs=store.listJobs({kind:'publish-listing'});
    assert.equal(jobs.length,1);
    assert.equal(jobs[0].platform,'olx');
    assert.equal(jobs[0].status,'queued');
  } finally {store.close();fs.rmSync(dir,{recursive:true,force:true});}
});

import {inspectListingCard,resolveNewListing,listingStatus} from '../src/platforms/listing-evidence.js';
test('explicit inactive status wins even with an active flag and conflicting same-id cards never verify',()=>{
 const platform='facebook',expectedUrl='https://www.facebook.com/marketplace/item/123456789',title='iPhone 13',priceCents=190000;
 const card={url:expectedUrl,title,text:'R$ 1.900,00',active:true,status:'Ativo'};
 for(const [badge,state] of [['Rascunho','draft'],['Em análise','review'],['Reprovado','rejected'],['Vendido','sold'],['Pausado','paused']]){
  const negative={...card,status:badge};
  assert.deepEqual(inspectListingCard({platform,expectedUrl,title,priceCents,cards:[negative]}),{verified:false,status:state,id:'123456789',url:expectedUrl});
  assert.equal(verifyListingCard({platform,expectedUrl,title,priceCents,cards:[card,negative]}),null);
 }
 assert.equal(listingStatus('não publicado'),'draft');
 assert.equal(verifyListingCard({platform,expectedUrl,title,priceCents,cards:[card,{...card,text:'R$ 2.000,00'}]}),null);
});
test('URL-less submission requires unique new active external identity, not a matching old title',()=>{
 const platform='facebook',title='iPhone 13',priceCents=190000;
 const card=id=>({url:'https://www.facebook.com/marketplace/item/'+id,title,text:'R$ 1.900,00',active:true,status:'Em estoque'});
 const old=card('123456789'),fresh=card('123456790'),other=card('123456791');
 const resolve=(beforeCards,afterCards)=>resolveNewListing({platform,title,priceCents,beforeCards,afterCards});
 assert.equal(resolve(null,[fresh]),null);
 assert.equal(resolve([old],[old]),null);
 assert.equal(resolve([{...old,url:null}],[old,fresh]),null);
 assert.equal(resolve([old],[old,fresh,other]),null);
 assert.equal(resolve([old],[old,{...fresh,status:'Rascunho'}]),null);
 assert.equal(resolve([old],[old,fresh]).id,'123456790');
});
