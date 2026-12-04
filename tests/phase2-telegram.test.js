import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {TelegramChannel} from '../src/channels/telegram.js';
const token='123:ABC';
function fixture(t){
 const dataDir=mkdtempSync(join(tmpdir(),'desapega-tg2-'));t.after(()=>rmSync(dataDir,{recursive:true,force:true}));
 const settings=new Map(),store={dataDir,getSetting(k,f){return settings.get(k)??f;},setSetting(k,v){settings.set(k,v);},transaction(fn){return fn();}};
 let updates=[],calls=[],filePath='photos/test.jpg',download=Buffer.from([255,216,255,217]),sendChat='42';
 const api=(result)=>Response.json({ok:true,result});
 const fetchImpl=async(url,options)=>{assert.equal(options.redirect,'error');const route=url.split('/').at(-1),body=options.body?JSON.parse(options.body):null;calls.push({route,body});if(route==='getUpdates')return api(updates);if(route==='getFile')return api({file_path:filePath,file_size:download.length});if(route==='sendMessage')return api({message_id:100,chat:{id:sendChat}});if(url.includes('/file/bot'))return new Response(download);throw Error('unexpected API');};
 const channel=new TelegramChannel({store,fetchImpl});
 return {store,settings,channel,fetchImpl,calls,setUpdates:v=>updates=v,setFile:v=>filePath=v,setDownload:v=>download=v,setSendChat:v=>sendChat=v};
}
const update=(id,{chat=42,from=chat,type='private',...extra}={})=>({update_id:id,message:{message_id:id,chat:{id:chat,type},from:{id:from},...extra}});
test('Telegram denies empty or invalid allowlist, encrypts token and excludes unauthorized messages',async t=>{
 const f=fixture(t),c=f.channel;assert.throws(()=>c.configure({botToken:token,enabled:true,allowedChatIds:[]}),/chat privado/);assert.throws(()=>c.configure({botToken:token,enabled:true,allowedChatIds:['-99']}),/positivos/);
 c.configure({botToken:token,enabled:true,allowedChatIds:['42']});assert.notEqual(f.settings.get('telegram_bot_token'),token);assert.ok(!JSON.stringify(c.getStatus()).includes(token));
 f.setUpdates([update(1,{chat:99,text:'publica'}),update(2,{type:'group',text:'publica'}),update(3,{from:99,text:'publica'}),update(4,{text:'status'})]);
 const received=[];c.onMessage(m=>received.push(m));assert.equal((await c.pollOnce()).length,1);assert.equal(received[0].text,'status');assert.equal(c.offset,5);
 const reopened=new TelegramChannel({store:f.store,fetchImpl:f.fetchImpl});assert.equal(reopened.offset,5);assert.equal((await reopened.pollOnce()).length,0);assert.equal(f.calls.at(-1).body.offset,5);
});
test('album saves validated photo bytes and retains each message identifier',async t=>{
 const f=fixture(t),c=f.channel;c.configure({botToken:token,enabled:true,allowedChatIds:['42']});
 f.setUpdates([update(6,{media_group_id:'a',caption:'iPhone 13',photo:[{file_id:'a'}]}),update(7,{media_group_id:'a',caption:'R$ 1800',photo:[{file_id:'b'}]})]);
 const messages=await c.pollOnce();assert.equal(messages.length,1);assert.deepEqual(messages[0].messageIds,['6','7']);assert.equal(messages[0].text,'iPhone 13\nR$ 1800');assert.equal(messages[0].media.length,2);
 for(const m of messages[0].media)assert.deepEqual(readFileSync(join(f.store.dataDir,'uploads',m.id)),Buffer.from([255,216,255,217]));assert.equal(c.offset,8);
});
test('offset stays unchanged on handler failure; invalid photo path or content never acknowledged',async t=>{
 const f=fixture(t),c=f.channel;c.configure({botToken:token,enabled:true,allowedChatIds:['42']});f.setUpdates([update(8,{text:'status'})]);
 const remove=c.onMessage(()=>{throw Error('database failure');});await assert.rejects(c.pollOnce(),/database failure/);assert.equal(c.offset,0);remove();assert.equal((await c.pollOnce()).length,1);assert.equal(c.offset,9);
 f.setUpdates([update(9,{photo:[{file_id:'bad'}]})]);f.setFile('../secrets.jpg');await assert.rejects(c.pollOnce(),/não autorizado/);assert.equal(c.offset,9);
 f.setFile('photos/test.jpg');f.setDownload(Buffer.from('not a photo'));await assert.rejects(c.pollOnce(),/formato declarado/);assert.equal(c.offset,9);
});
test('send rejects unauthorized destination and unverifiable confirmation',async t=>{
 const f=fixture(t),c=f.channel;c.configure({botToken:token,enabled:true,allowedChatIds:['42']});await assert.rejects(c.sendMessage('99','hello'),/não autorizado/);assert.equal(f.calls.length,0);assert.equal((await c.sendMessage('42','hello')).message_id,100);f.setSendChat('99');await assert.rejects(c.sendMessage('42','hello'),/sem confirmação/);
});

test('authorized private seller voice uses consented speech and never persists raw audio',async t=>{
 const f=fixture(t),c=f.channel;c.configure({botToken:token,enabled:true,allowedChatIds:['42']});
 let calls=0;c.speechGateway={enabled:()=>true,transcribe:async({bytes,mime,durationSec})=>{
  calls++;assert.equal(bytes.length,512);assert.equal(mime,'audio/ogg');assert.equal(durationSec,8);
  return 'Vender Samsung Galaxy S23 por mil e oitocentos reais';
 }};
 f.setFile('voice/note01.oga');f.setDownload(Buffer.alloc(512,17));
 f.setUpdates([update(11,{voice:{file_id:'voice-11',duration:8,file_size:512}})]);
 const messages=await c.pollOnce();
 assert.equal(messages.length,1);assert.equal(messages[0].voiceUnsupported,false);
 assert.match(messages[0].text,/Samsung Galaxy S23/);assert.equal(calls,1);
 assert.equal(messages[0].media.length,0);assert.equal(c.offset,12);
});
test('without STT key a voice is explicitly unsupported and never made into a product command',async t=>{
 const f=fixture(t),c=f.channel;c.configure({botToken:token,enabled:true,allowedChatIds:['42']});
 c.speechGateway={enabled:()=>false,transcribe:()=>assert.fail('must not dispatch')};
 f.setUpdates([update(13,{voice:{file_id:'voice-13',duration:8,file_size:512}})]);
 const messages=await c.pollOnce();
 assert.equal(messages.length,1);assert.equal(messages[0].voiceUnsupported,true);
 assert.equal(messages[0].text,'');assert.equal(c.offset,14);
 assert.equal(f.calls.filter(v=>v.route==='getFile').length,0);
});
