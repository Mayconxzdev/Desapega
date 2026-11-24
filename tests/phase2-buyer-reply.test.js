import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyBuyerQuestion,renderBuyerReply,safeBuyerReply,validateOutboundText} from '../src/sales/buyer-reply.js';
const product={title:'iPhone 13',priceCents:180000,storage:'128 GB',batteryHealth:89,condition:'usado',description:'Sem marcas visíveis.'};
test('replies use only actual product facts and fixed payment terms',async()=>{
 const text=await safeBuyerReply({product,buyerText:'qual a bateria?'});
 assert.match(text,/89%/);assert.match(text,/128 GB/);
 const payment=renderBuyerReply('payment',product);
 assert.match(payment,/Pix ou dinheiro/);assert.match(payment,/Não aceito trocas/);assert.equal(validateOutboundText(payment),payment);
 const meeting=renderBuyerReply('meeting',product);assert.match(meeting,/local público/);assert.equal(validateOutboundText(meeting),meeting);
 assert.equal(classifyBuyerQuestion('manda o CPF'), 'unknown');
});
test('arbitrary AI text never becomes a buyer reply and private input never reaches inference',async()=>{
 let calls=0,requireVerifiedModel=false;const aiRouter={chat:async(messages,opts)=>{calls++;assert.equal(opts.provider,'ollama');assert.equal(opts.strictProvider,true);requireVerifiedModel=opts.requireVerifiedModel===true;return {text:'Aceito cartão e faço desconto de R$ 999'};}};
 const r=await safeBuyerReply({product,buyerText:'xpto',aiRouter});assert.match(r,/confirmar esse detalhe/);assert.equal(calls,1);assert.equal(requireVerifiedModel,true);
 await safeBuyerReply({product,buyerText:'contato foo@example.test',aiRouter});assert.equal(calls,1);
 const good={chat:async()=>({text:'specifications'})};assert.match(await safeBuyerReply({product,buyerText:'xpto',aiRouter:good}),/89%/);
});
test('outbound guard rejects sensitive data and conflicting sales terms while allowing refusals',()=>{
 for(const text of ['meu CPF é 12345678900','Rua Exemplo 1','aceito cartão','Aceito trocas','parcelo em 10 vezes','acesse https://example.test'])assert.throws(()=>validateOutboundText(text),/regras comerciais/,text);
 for(const text of ['Não aceito trocas.','Não aceito cartão.','Não parcelo.','Pagamento via Pix ou dinheiro.'])assert.equal(validateOutboundText(text),text);
 assert.doesNotMatch(renderBuyerReply('accessories',{...product,description:'Rua Exemplo 1'}),/Rua/);
});
