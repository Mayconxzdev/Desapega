import test from 'node:test';
import assert from 'node:assert/strict';
import {extractProductFields,detectSellerIntent} from '../src/sales/nlp.js';
test('comando real Samsung não incorpora preposição do preço ao modelo',()=>{
 const f=extractProductFields('vende esse samsung 25 cor preta por 3000');
 assert.equal(f.title,'Samsung 25 - preta');
 assert.equal(f.model,'Samsung 25');
 assert.equal(f.priceCents,300000);
});
test('legenda de venda com modelo e preço pode ser reconhecida quando acompanhada de foto',()=>{
 assert.equal(detectSellerIntent('samsung s25 cor preta por 3000',{hasMedia:true}).intent,'publish_product');
 assert.equal(detectSellerIntent('samsung s25 cor preta por 3000').intent,'unknown');
 assert.equal(detectSellerIntent('comprovante por 3000',{hasMedia:true}).intent,'unknown');
});
