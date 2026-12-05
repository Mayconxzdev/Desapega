import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedPhoneCards} from '../../src/sales/own-listings.js';

test('importação de anúncios próprios exige identidade única, status ativo e preço inequívoco',()=>{
  const active={url:'https://www.olx.com.br/d/iphone-13-128gb-123456789',title:'iPhone 13 128 GB usado',
    status:'Publicado',priceText:'R$ 1.900,00',category:'Celulares'};
  const out=verifiedPhoneCards('olx',[active]);
  assert.equal(out.length,1);
  assert.equal(out[0].externalId,'123456789');
  assert.equal(out[0].priceCents,190000);
  assert.equal(out[0].model.toLowerCase(),'iphone 13');
  assert.equal(verifiedPhoneCards('olx',[active,{...active,status:'Rascunho'}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,status:'Em análise'}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,visible:false}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,priceText:'R$ 1.900,00 R$ 1.850,00'}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,url:'https://example.com/d/iphone-13-128gb-123456789'}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,title:'Capa iPhone 13 128 GB'}]).length,0);
  assert.equal(verifiedPhoneCards('olx',[{...active,title:'iPhone 13 CPF 12345678901'}]).length,0);
});
test('Facebook Marketplace só importa cards de anúncio ativo inequivocamente reconhecido',()=>{
  const base={url:'https://www.facebook.com/marketplace/item/123456789123456',
    title:'Samsung Galaxy S23 128 GB',status:'Em estoque',priceText:'R$ 2.200,00',category:'Celulares e smartphones'};
  const items=verifiedPhoneCards('facebook',[base]);
  assert.equal(items.length,1);
  assert.equal(items[0].externalId,'123456789123456');
  assert.equal(verifiedPhoneCards('facebook',[{...base,status:'Vendido'}]).length,0);
  assert.equal(verifiedPhoneCards('facebook',[{...base,url:'https://www.facebook.com/marketplace/item/123456789123456?x=1'},base]).length,0);
  assert.equal(verifiedPhoneCards('facebook',[{...base,category:'Capinhas',title:'Capinha para Galaxy S23'}]).length,0);
});
