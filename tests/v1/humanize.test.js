import test from 'node:test';
import assert from 'node:assert/strict';
import {renderNaturalBuyerReply,validateOutboundText} from '../../src/sales/buyer-reply.js';
const product={title:'Samsung Galaxy S23 128GB',priceCents:180000,condition:'Usado em bom estado'};
for(const kind of ['availability','payment','meeting','unknown']){
 test(kind+': five sequential replies vary openings without inventing conditions',()=>{
  const previousReplies=[];
  for(let i=0;i<5;i++){
   const reply=renderNaturalBuyerReply(kind,product,{previousReplies});
   assert.equal(validateOutboundText(reply),reply);
   assert.ok(reply.length<400);
   const opening=reply.slice(0,24).toLowerCase();
   assert.ok(!previousReplies.slice(-3).some(p=>p.slice(0,24).toLowerCase()===opening),'same opener in last 3: '+opening);
   assert.doesNotMatch(reply,/reserva|garantia de \d+ meses|entrego em casa|frete gr?tis/i);
   previousReplies.push(reply);
  }
 });
}
test('last three similar replies are avoided even when earlier history has different formatting',()=>{
 const history=['Est? dispon?vel sim! O Samsung Galaxy S23 est? por R$ 1.800,00.'];
 const result=renderNaturalBuyerReply('availability',product,{previousReplies:history});
 assert.notEqual(result,history[0]);
 assert.ok(result.includes('R$ 1.800,00'));
});
