import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerOfferCents,sellerDecisionAmount} from '../src/sales/seller-intake.js';
test('buyer offers preserve Brazilian currency, including thousands and centavos',()=>{
 for(const [text,cents] of [['Aceita R$ 1.800?',180000],['faço 1800',180000],['pago R$ 1.850,50 no pix',185050],['R$ 1.500',150000],['1800 no pix',180000],['Fecha por R$ 1.800 no Pix?',180000],['Quero 1800, aceitam Pix?',180000]])assert.equal(buyerOfferCents(text),cents,text);
});
test('specifications, price questions and alternative amounts cannot create an offer',()=>{
 for(const text of ['Aceita 128 GB?','bateria 85%','qual o preço R$ 1.800?','aceita 1800 ou 1900','aceita R$ 1.800 ou R$ 1.900','aceita troca por 1000','Não quero 1800','Quero 1800 unidades'])assert.equal(buyerOfferCents(text),null,text);
});
test('seller approval reference and model number do not become a monetary amount; ambiguous values are blocked',()=>{
 assert.deepEqual(sellerDecisionAmount('Pode aceitar proposta #a1234567'),{amountCents:null,amountAmbiguous:false});
 assert.deepEqual(sellerDecisionAmount('Pode aceitar do iPhone 13'),{amountCents:null,amountAmbiguous:false});
 assert.equal(sellerDecisionAmount('Pode aceitar 1.800').amountCents,180000);
 assert.equal(sellerDecisionAmount('Pode aceitar R$ 1.800,50').amountCents,180050);
 assert.equal(sellerDecisionAmount('Pode aceitar 1800 ou 1900').amountAmbiguous,true);
 assert.equal(sellerDecisionAmount('Pode aceitar R$ 1.800 e R$ 1.900').amountAmbiguous,true);
});
