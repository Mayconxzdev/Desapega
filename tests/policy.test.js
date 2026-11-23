import test from 'node:test';
import assert from 'node:assert/strict';
import { SALES_POLICY, validateProduct, assessOffer, prepareListingCopy, canCommitLiveAction } from '../src/policy.js';

test('produto simples não exige IMEI, preço mínimo ou custo',()=>{
  const p=validateProduct({title:'iPhone 13 128 GB',price:1900,description:'Usado'});
  assert.equal(p.ok,true);
  assert.equal(p.value.priceCents,190000);
  assert.equal(p.value.photos.length,0);
});
test('não admite preço negativo e dados inválidos',()=>{
  assert.equal(validateProduct({title:'iPhone 13',price:-3}).ok,false);
  assert.equal(validateProduct({title:'x',price:100}).ok,false);
  assert.equal(validateProduct({title:'iPhone 13',price:'not number'}).ok,false);
});
test('negociação não fecha automaticamente mesmo se comprador oferece valor anunciado',()=>{
  const product={priceCents:190000};
  assert.equal(assessOffer(product,190000).decision,'escalate');
  assert.equal(assessOffer(product,175000).decision,'escalate');
  assert.equal(assessOffer(product,160000,170000).decision,'decline_discount');
  assert.equal(assessOffer(product,175000,170000).decision,'escalate');
  assert.equal(SALES_POLICY.tradeIns,false);
  assert.equal(SALES_POLICY.humanApprovalForClosing,true);
});
test('texto dos anúncios não cria características não fornecidas',()=>{
  const p={title:'iPhone 13 128 GB',priceCents:190000,description:'Bateria 85%',condition:'Usado',location:'Rio de Janeiro',photos:[]};
  const a=prepareListingCopy(p,'olx');
  assert.match(a.description,/Bateria 85%/);
  assert.doesNotMatch(a.description,/lacrado|garantia de 1 ano/i);
  assert.equal(a.platform,'olx');
});
test('não habilita compromissos externos sem gates explícitos',()=>{
  assert.equal(canCommitLiveAction({platform:'facebook',approved:true,validatedAdapter:false,complianceApproved:true}),false);
  assert.equal(canCommitLiveAction({platform:'olx',approved:false,validatedAdapter:true,complianceApproved:true}),false);
  assert.equal(canCommitLiveAction({platform:'lab'}),true);
});
