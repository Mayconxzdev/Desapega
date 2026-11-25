import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readSellerInbox,sendVerifiedReply,inspectVerifiedReply} from '../src/platforms/conversation-runtime.js';
test('OLX e Facebook: inbox e resposta com ID, vínculo, ledger e eco em navegador real (rotas locais interceptadas)',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try {
 for(const [platform,inbox,thread,listing] of [
 ['facebook','https://www.facebook.com/marketplace/inbox','https://www.facebook.com/marketplace/t/thread123','https://www.facebook.com/marketplace/item/123456789'],
 ['olx','https://chat.olx.com.br/','https://chat.olx.com.br/conversations/thread123','https://www.olx.com.br/d/celular-123456789']]){
  const page=await browser.newPage();
  let ledger=0,wrong=0;
  await page.route('**/*',route=>{
   const url=route.request().url();
   const body=url===inbox?'<a href="'+thread+'">Conversa</a>':url===thread?'<a href="'+listing+'">Anuncio</a><div id="msgs"><div data-message-id="msg0001" data-sender="buyer">Disponível?</div></div><textarea placeholder="Mensagem" onkeydown="if(event.key===\'Enter\'){event.preventDefault();const el=document.createElement(\'div\');el.setAttribute(\'data-message-id\',\'msg0002\');el.setAttribute(\'data-sender\',\'seller\');el.textContent=this.value;document.querySelector(\'#msgs\').append(el);this.value=\'\';}"></textarea>':null;
   return body===null?route.abort():route.fulfill({contentType:'text/html; charset=utf-8',body});
  });
  await page.goto(inbox);
  const read=await readSellerInbox({page,platform,listings:[{id:'local1',productId:'p1',status:'published',platform,externalUrl:listing}]});
  assert.equal(read.verified,true);assert.equal(read.threads[0].messageExternalId,'msg0001');
  const rejected=await sendVerifiedReply({page,platform,threadId:thread,listingUrl:listing,sourceMessageId:'wrong123',text:'Sim.',beforeCommit:()=>wrong++});
  assert.equal(rejected.status,'assisted_required');assert.equal(wrong,0);
  const sent=await sendVerifiedReply({page,platform,threadId:thread,listingUrl:listing,sourceMessageId:'msg0001',text:'Sim.',beforeCommit:()=>ledger++});
  assert.equal(sent.status,'sent');assert.equal(sent.messageExternalId,'msg0002');assert.equal(ledger,1);
  // Preserve the DOM on the next navigation so the read-only verifier sees the existing effect.
  const after=await page.content();
  await page.unroute('**/*');
  await page.route('**/*',r=>r.request().url()===thread?r.fulfill({contentType:'text/html; charset=utf-8',body:after}):r.abort());
  assert.equal((await inspectVerifiedReply({page,platform,threadId:thread,listingUrl:listing,sourceMessageId:'msg0001',text:'Sim.'})).verified,true);
  assert.equal((await inspectVerifiedReply({page,platform,threadId:thread,listingUrl:listing,sourceMessageId:'msg0001',text:'Diferente'})).verified,false);
  await page.close();
 }
 } finally{await browser.close();}
});

test('verified acknowledgement allows a single fact follow-up, not a changed thread or composer',async()=>{
 const browser=await chromium.launch({headless:true,chromiumSandbox:true,...(process.env.DESAPEGA_CHROMIUM_PATH?{executablePath:process.env.DESAPEGA_CHROMIUM_PATH}:{})});
 try{
 for(const [platform,thread,listing] of [['facebook','https://www.facebook.com/marketplace/t/thread123','https://www.facebook.com/marketplace/item/123456789'],['olx','https://chat.olx.com.br/conversations/thread123','https://www.olx.com.br/d/celular-123456789']]){
  const page=await browser.newPage();let body='<a href="'+listing+'">Anúncio</a><div id="msgs"><div data-message-id="msg0001" data-sender="buyer">Tem nota fiscal?</div><div data-message-id="msg0002" data-sender="seller">Vou confirmar.</div></div><textarea placeholder="Mensagem" onkeydown="if(event.key===\'Enter\'){event.preventDefault();const el=document.createElement(\'div\');el.setAttribute(\'data-message-id\',\'msg0003\');el.setAttribute(\'data-sender\',\'seller\');el.textContent=this.value;document.querySelector(\'#msgs\').append(el);this.value=\'\';}"></textarea>';
  await page.route('**/*',r=>r.request().url()===thread?r.fulfill({contentType:'text/html; charset=utf-8',body}):r.abort());
  const opts={page,platform,threadId:thread,listingUrl:listing,sourceMessageId:'msg0001',text:'Sim, tem nota fiscal.',previousReply:{id:'msg0002',text:'Vou confirmar.'}};
  assert.equal((await sendVerifiedReply({...opts,previousReply:{id:'wrong123',text:'Vou confirmar.'},beforeCommit:()=>assert.fail('wrong prior')})).verified,false);
  const changed=await sendVerifiedReply({...opts,beforeCommit:()=>page.locator('textarea').fill('Texto alterado')});
  assert.equal(changed.verified,false);assert.equal(await page.locator('[data-message-id="msg0003"]').count(),0);
  const stale=await sendVerifiedReply({...opts,beforeCommit:()=>page.evaluate(()=>{const e=document.createElement('div');e.setAttribute('data-message-id','msg0099');e.setAttribute('data-sender','buyer');e.innerText='Desisti.';document.querySelector('#msgs').append(e);})});
  assert.equal(stale.verified,false);assert.equal(await page.locator('[data-message-id="msg0003"]').count(),0);
  const sent=await sendVerifiedReply({...opts,beforeCommit:()=>{}});
  assert.equal(sent.status,'sent');assert.equal(sent.messageExternalId,'msg0003');
  body=await page.content();
  assert.equal((await inspectVerifiedReply(opts)).messageExternalId,'msg0003');
  assert.equal((await inspectVerifiedReply({...opts,previousReply:{id:'wrong123',text:'Vou confirmar.'}})).verified,false);
  assert.equal((await sendVerifiedReply({...opts,beforeCommit:()=>assert.fail('duplicate')})).verified,false);
  await page.close();
 }
 }finally{await browser.close();}
});
