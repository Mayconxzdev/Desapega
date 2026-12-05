import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectBuyerReply,guardBuyerReply,guardedGeneratedReply,safeReplyFallback} from '../../src/sales/guard-text.js';

const product={title:'iPhone 13 128 GB',priceCents:180000,minPriceCents:165000,description:'Bom estado'};
const listing={data:{title:product.title,priceCents:180000}};
const inspect=(text,extra={})=>inspectBuyerReply({text,product,listing,...extra});

test('guard allows current public price and a separately authorized quote, never guesses a discount',()=>{
 assert.equal(inspect('O iPhone 13 128 GB está por R$ 1.800,00.').ok,true);
 assert.equal(inspect('Consigo fazer por R$ 1.700,00.',{quoteCents:170000}).ok,true);
 assert.equal(inspect('Consigo fazer por R$ 1.700,00.').reason,'price_mismatch');
 assert.equal(inspect('Consigo fazer por 1700.',{quoteCents:170000}).ok,true);
 assert.equal(inspect('Por R$ 1.600,00.',{quoteCents:160000}).reason,'invalid_quote');
 assert.equal(inspect('Fecho por R$ 1.900,00.',{quoteCents:190000}).reason,'invalid_quote');
 assert.equal(inspect('O preço é R$ 1.800,00 e R$ 1.700,00.',{quoteCents:170000}).ok,true);
 assert.equal(inspect('O preço é R$ 1.800,00 e R$ 1.600,00.',{quoteCents:170000}).reason,'price_mismatch');
});
test('guard refuses excessive discount and stale published listing amount',()=>{
 assert.equal(inspect('Faço por R$ 1.650,00.',{quoteCents:165000,maxDiscountPct:5}).reason,'invalid_quote');
 assert.equal(inspect('Faço por R$ 1.700,00.',{quoteCents:170000,maxDiscountPct:10}).ok,true);
 const edited={data:{priceCents:185000}};
 assert.equal(inspectBuyerReply({text:'R$ 1.800,00',product,listing:edited}).reason,'price_mismatch');
});
test('guard refuses unconfirmed warranties, delivery, reservation, payment promises and PII',()=>{
 for(const text of [
  'Eu reservo para você.', 'Dou garantia de seis meses.', 'Garantia de 12 meses.',
  'Entrego em casa.', 'Faço frete grátis.', 'Parcelo em 12 vezes.', 'Chave Pix por mensagem.',
  'Seu CPF 12345678901.', 'Acesse https://example.org'
 ])assert.equal(inspect(text).ok,false,text);
 assert.equal(inspect('Pagamento no Pix ou dinheiro, encontro em local público.').ok,true);
});
test('guard limits text to 400 characters and 4 lines and checks a mentioned model',()=>{
 assert.equal(inspect('a'.repeat(401)).reason,'length_or_lines');
 assert.equal(inspect('a\nb\nc\nd\ne').reason,'length_or_lines');
 assert.equal(inspect('Está disponível.',{buyerText:'Esse iPhone 13 está disponível?',requireCurrentModel:true}).reason,'model_not_confirmed');
 assert.equal(inspect('O iPhone 13 128 GB está disponível.',{buyerText:'Esse iPhone 13 está disponível?',requireCurrentModel:true}).ok,true);
});
test('bad generated text degrades to deterministic template with current published price; no secret floor',()=>{
 const guarded=guardedGeneratedReply({text:'Dou garantia de 12 meses. Faço por R$ 1.500,00.',product,listing,quoteCents:170000,buyerText:'Qual o valor do iPhone 13?',requireCurrentModel:true});
 assert.equal(guarded.fallback,true);
 assert.match(guarded.text,/iPhone 13/);
 assert.match(guarded.text,/R\$ 1.800,00/);
 assert.doesNotMatch(guarded.text,/1\.650|1\.500/);
 assert.equal(inspect(guarded.text,{quoteCents:170000,buyerText:'Qual o valor do iPhone 13?',requireCurrentModel:true}).ok,true);
 assert.equal(safeReplyFallback({product,listing}).includes('R$ 1.800,00'),true);
});
test('guard fails closed for missing product, unknown price and unsafe text',()=>{
 assert.equal(inspectBuyerReply({text:'Tudo certo.',product:null}).reason,'unknown_price');
 assert.throws(()=>guardBuyerReply({text:'O valor é R$ 1.400,00.',product,listing}),/conferência comercial/);
 assert.equal(inspect('Tudo certo.').ok,true);
});

test('authenticated seller can propose a unique value above private floor, never below or equal',async()=>{
 const {sellerAuthorizedQuote}=await import('../../src/sales/guard-text.js');
 const product={title:'iPhone 13',priceCents:280000,minPriceCents:260000};
 assert.equal(sellerAuthorizedQuote({text:'Consigo fechar por R$ 2.700 no Pix.',product}),270000);
 assert.equal(sellerAuthorizedQuote({text:'Consigo fechar por R$ 2.500 no Pix.',product}),null);
 assert.equal(sellerAuthorizedQuote({text:'Consigo fechar por R$ 2.600 no Pix.',product}),null);
 assert.equal(sellerAuthorizedQuote({text:'R$ 2.700?',product}),null);
 assert.equal(sellerAuthorizedQuote({text:'Consigo fechar por R$ 2.700 ou R$ 2.800.',product}),null);
});
