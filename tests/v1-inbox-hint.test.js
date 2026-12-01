import test from 'node:test';
import assert from 'node:assert/strict';
import {inboxHintPlatform,parseInboxHint} from '../src/runtime/inbox-hint.js';
const event=(url,platform='olx',extra={})=>({type:'page_event',payload:{eventType:'InboxChangedHint',platform,url,restricted:false,...extra}});
test('accepts only exact platform inbox origin and route',()=>{
 assert.equal(parseInboxHint(event('https://chat.olx.com.br/')),'olx');
 assert.equal(parseInboxHint(event('https://www.facebook.com/marketplace/inbox','facebook')),'facebook');
 for(const u of ['https://chat.olx.com.br.evil.test/','http://chat.olx.com.br/','https://chat.olx.com.br/?id=123','https://www.olx.com.br/anunciar','https://www.facebook.com/messages','https://chat.olx.com.br:1234/'])assert.equal(inboxHintPlatform(u),null);
});
test('rejects buyer data, platform mismatch, restriction, or untrusted event type',()=>{
 assert.equal(parseInboxHint(event('https://chat.olx.com.br/','facebook')),null);
 assert.equal(parseInboxHint(event('https://chat.olx.com.br/','olx',{text:'Buyer message'})),null);
 assert.equal(parseInboxHint(event('https://chat.olx.com.br/','olx',{restricted:true})),null);
 assert.equal(parseInboxHint({...event('https://chat.olx.com.br/'),type:'command_result'}),null);
});
