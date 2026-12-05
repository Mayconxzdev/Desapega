import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../../src/store.js';
import {SalesNlpProcessor} from '../../src/sales/nlp.js';

test('confirmação de vínculo de anúncios próprios chega ao runtime pelo chat autenticado', async t => {
  const store=new Store(null,{memory:true});
  t.after(()=>store.close());
  const received=[];
  const ownListings={answer:(text,{replyTarget})=>{
    received.push({text,replyTarget});
    if(!/^desapega[, :]\s*vincular\s+#[a-f0-9]{12}$/i.test(text))return null;
    return {ok:true,action:'manual_link_confirmed',reply:'Vínculo confirmado.'};
  }};
  const nlp=new SalesNlpProcessor({store,ownListings});
  const replyTarget={channel:'whatsapp',recipient:'5511999999999'};
  const input={senderKey:'wa:owner',isFromMe:true,replyTarget,
    messageId:'seller-msg-1',text:'Desapega, vincular #abcdef123456',media:[]};
  const first=await nlp.handleSellerMessage(input);
  assert.equal(first.action,'manual_link_confirmed');
  assert.equal(first.reply,'Vínculo confirmado.');
  assert.deepEqual(received[0],{text:input.text,replyTarget});
  const duplicate=await nlp.handleSellerMessage(input);
  assert.equal(duplicate.action,'duplicate_command');
  assert.equal(received.length,1);
  const personal=await nlp.handleSellerMessage({senderKey:'wa:owner',isFromMe:true,
    text:'Anotações da semana',media:[]});
  assert.equal(personal.action,'ignored_personal_note');
});
