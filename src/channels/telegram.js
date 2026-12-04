import {now} from '../utils.js';
import {encryptSecret,decryptSecret} from '../security.js';
import {uploadImage} from '../uploads.js';
import {createHash} from 'node:crypto';

const positiveId=value=>/^[1-9]\d{0,19}$/.test(String(value??''));
const tokenPattern=/^\d{1,20}:[A-Za-z0-9_-]{3,100}$/;
const MAX_IMAGE=5*1024*1024;
const tokenScope=token=>createHash('sha256').update(token).digest('hex');
export class TelegramChannel {
 constructor({store=null,security=null,dataDir=store?.dataDir,fetchImpl=globalThis.fetch,pollTimeoutSec=25,speechGateway=null}={}){
  Object.assign(this,{store,security,dataDir,speechGateway,fetch:fetchImpl,pollTimeoutSec:Math.min(25,Math.max(0,pollTimeoutSec)),enabled:false,botToken:'',allowedChatIds:[],running:false,offset:0,botUsername:null,lastError:null,lastPollAt:null,abortController:null,handlers:new Set(),generation:0,polling:false});
  this._loadConfig();
 }
 _getSetting(key,fallback=null){return this.store?.getSetting?.(key,fallback)??fallback;}
 _setSetting(key,val){return this.store?.setSetting?.(key,val);}
 _encrypt(value){return (this.security?.encrypt??encryptSecret)(value,{dataDir:this.dataDir});}
 _decrypt(value){return (this.security?.decrypt??decryptSecret)(value,{dataDir:this.dataDir});}
 _offsetKey(){return 'telegram_offset.'+tokenScope(this.botToken);}
 _loadConfig(){
  try{
   const token=this._getSetting('telegram_bot_token','');
   this.botToken=token?this._decrypt(token):'';
   const chats=this._getSetting('telegram_allowed_chats',[]);
   const ids=Array.isArray(chats)?chats:JSON.parse(chats||'[]');
   this.allowedChatIds=Array.isArray(ids)?[...new Set(ids.map(String).filter(positiveId))]:[];
   const enabled=this._getSetting('telegram_enabled',false);
   this.enabled=(enabled===true||enabled==='true')&&tokenPattern.test(this.botToken)&&this.allowedChatIds.length>0;
   this.offset=Number(this._getSetting(this._offsetKey(),0))||0;
  }catch{this.enabled=false;this.botToken='';this.allowedChatIds=[];this.lastError='Configuração Telegram inválida ou não descriptografável.';}
 }
 onMessage(handler){this.handlers.add(handler);return ()=>this.handlers.delete(handler);}
 getStatus(){return {enabled:this.enabled,configured:Boolean(this.botToken),running:this.running,botUsername:this.botUsername,allowedChatIds:[...this.allowedChatIds],lastPollAt:this.lastPollAt,lastError:this.lastError};}
 configure({botToken,allowedChatIds,enabled}={}){
  const token=typeof botToken==='string'?botToken.trim():this.botToken;
  if(token&&!tokenPattern.test(token))throw Error('Token Telegram inválido.');
  if(allowedChatIds!==undefined&&(!Array.isArray(allowedChatIds)||allowedChatIds.length>10||allowedChatIds.some(id=>!positiveId(id))))throw Error('Informe IDs positivos de chats privados autorizados.');
  const chats=allowedChatIds===undefined?this.allowedChatIds:[...new Set(allowedChatIds.map(String))];
  const active=(enabled??Boolean(token))===true&&Boolean(token)&&chats.length>0;
  if(enabled===true&&!active)throw Error('Configure o token e pelo menos um chat privado autorizado.');
  const encrypted=token?this._encrypt(token):'';
  const persist=()=>{this._setSetting('telegram_bot_token',encrypted);this._setSetting('telegram_allowed_chats',chats);this._setSetting('telegram_enabled',active);};
  if(this.store?.transaction)this.store.transaction(persist);else persist();
  this.stop();this.botToken=token;this.allowedChatIds=chats;this.enabled=active;this.offset=Number(this._getSetting(this._offsetKey(),0))||0;this.lastError=null;
  return this.getStatus();
 }
 async _callApi(method,payload=null,signal=undefined){
  if(!tokenPattern.test(this.botToken))throw Error('Token do Telegram não configurado.');
  const timeout=AbortSignal.timeout(method==='getUpdates'?(this.pollTimeoutSec+15)*1000:15000);
  const res=await this.fetch('https://api.telegram.org/bot'+this.botToken+'/'+method,{method:payload?'POST':'GET',headers:payload?{'content-type':'application/json'}:undefined,body:payload?JSON.stringify(payload):undefined,redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const data=await res.json();
  if(!res.ok||!data?.ok)throw Error('Telegram API: '+method+' falhou (HTTP '+res.status+').');
  return data.result;
 }
 async _photo(photo,signal){
  if(!photo||typeof photo.file_id!=='string'||(photo.file_size??0)>MAX_IMAGE||!this.dataDir)throw Error('Foto inválida ou maior que 5 MB.');
  const info=await this._callApi('getFile',{file_id:photo.file_id},signal);
  if(!info||typeof info.file_path!=='string'||!/^photos\/[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(info.file_path)||(info.file_size??0)>MAX_IMAGE)throw Error('Arquivo Telegram não autorizado.');
  const timeout=AbortSignal.timeout(20000);
  const res=await this.fetch('https://api.telegram.org/file/bot'+this.botToken+'/'+info.file_path,{redirect:'error',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(!res.ok||!res.body||Number(res.headers.get('content-length')||0)>MAX_IMAGE)throw Error('Download de foto falhou.');
  const chunks=[];let size=0;
  for await(const chunk of res.body){size+=chunk.length;if(size>MAX_IMAGE)throw Error('Foto excede 5 MB.');chunks.push(Buffer.from(chunk));}
  const bytes=Buffer.concat(chunks),extension=info.file_path.split('.').pop().toLowerCase();
  return uploadImage(this.dataDir,{mime:extension==='png'?'image/png':extension==='webp'?'image/webp':'image/jpeg',base64:bytes.toString('base64')});
 }
 async _voice(voice,signal){
  if(!voice||!this.speechGateway?.enabled?.()||typeof voice.file_id!=='string'||!Number.isSafeInteger(voice.duration)||voice.duration<1||voice.duration>90||
    voice.file_size>8*1024*1024)return null;
  const info=await this._callApi('getFile',{file_id:voice.file_id},signal);
  if(typeof info?.file_path!=='string'||!/^voice\/[A-Za-z0-9_-]+\.(?:oga|ogg|mp3|m4a)$/i.test(info.file_path)||
     info.file_size>8*1024*1024)return null;
  const response=await this.fetch('https://api.telegram.org/file/bot'+this.botToken+'/'+info.file_path,{
   redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
  if(!response.ok||!response.body||Number(response.headers.get('content-length')||0)>8*1024*1024)return null;
  const chunks=[];let size=0;
  for await(const data of response.body){size+=data.length;if(size>8*1024*1024)throw Error('voice_size_limit');chunks.push(Buffer.from(data));}
  const ext=info.file_path.split('.').at(-1).toLowerCase(),mime=ext==='mp3'?'audio/mpeg':ext==='m4a'?'audio/mp4':'audio/ogg';
  return this.speechGateway.transcribe({bytes:Buffer.concat(chunks),mime,durationSec:voice.duration,signal});
 }
 _authorized(msg){
  const id=String(msg?.chat?.id??'');
  return msg?.chat?.type==='private'&&positiveId(id)&&String(msg.from?.id??'')===id&&msg.from?.is_bot!==true&&this.allowedChatIds.includes(id);
 }
 async pollOnce(){
  if(!this.enabled||!this.botToken||!this.allowedChatIds.length||this.polling)return [];
  this.polling=true;const generation=this.generation,controller=new AbortController();this.abortController=controller;
  const current=()=>generation===this.generation&&this.enabled&&!controller.signal.aborted;
  try{
   const raw=await this._callApi('getUpdates',{offset:this.offset,timeout:this.pollTimeoutSec,allowed_updates:['message']},controller.signal);
   if(!current())return [];
   if(!Array.isArray(raw))throw Error('Resposta Telegram inválida.');
   const updates=raw.filter(u=>Number.isSafeInteger(u.update_id)&&u.update_id>=this.offset).sort((a,b)=>a.update_id-b.update_id);
   const processed=[];
   for(let i=0;i<updates.length;i++){
    const update=updates[i];if(!current())break;
    const msg=update.message,group=msg?.media_group_id,items=[update];
    // Group contiguous photos from the same authorized private album within the returned batch.
    while(group&&this._authorized(msg)&&i+1<updates.length&&updates[i+1].message?.media_group_id===group&&String(updates[i+1].message?.chat?.id)===String(msg.chat.id)&&this._authorized(updates[i+1].message)){items.push(updates[++i]);}
    if(this._authorized(msg)&&Number.isSafeInteger(msg.message_id)){
     const media=[],texts=[],ids=[];let voiceUnsupported=false;
     for(const item of items){
      const m=item.message;if(!Number.isSafeInteger(m.message_id))throw Error('Identificador Telegram inválido.');
      ids.push(String(m.message_id));
      const text=String(m.text??m.caption??'').trim();if(text)texts.push(text);
      const photo=Array.isArray(m.photo)?m.photo.at(-1):null;
      if(photo)media.push(await this._photo(photo,controller.signal));
      if(m.voice){const spoken=await this._voice(m.voice,controller.signal);if(spoken)texts.push(spoken);else voiceUnsupported=true;}
     }
     if(!current())break;
     if(texts.length||media.length||voiceUnsupported){
      const payload={id:ids.join(','),messageIds:ids,chatId:String(msg.chat.id),senderName:[msg.from.first_name,msg.from.last_name].filter(Boolean).join(' '),username:msg.from.username||'',text:texts.join('\n'),media,voiceUnsupported,timestamp:msg.date?new Date(msg.date*1000).toISOString():now()};
      for(const handler of this.handlers)await handler(payload,this);
      processed.push(payload);
     }
    }
    if(!current())break;
    const offset=items.at(-1).update_id+1;this._setSetting(this._offsetKey(),offset);this.offset=offset;
   }
   this.lastPollAt=now();this.lastError=null;return processed;
  }finally{if(this.abortController===controller)this.abortController=null;this.polling=false;}
 }
 async start(){
  if(!this.enabled||!this.botToken||!this.allowedChatIds.length||this.running)return this.getStatus();
  const generation=this.generation;
  try{const me=await this._callApi('getMe');if(generation!==this.generation)return this.getStatus();this.botUsername=me?.username||null;}catch{this.lastError='Não foi possível conectar ao Telegram.';throw Error(this.lastError);}
  this.running=true;void this._loop(generation);return this.getStatus();
 }
 async _loop(generation){
  while(this.running&&this.enabled&&generation===this.generation){
   try{await this.pollOnce();if(this.polling)await new Promise(r=>setTimeout(r,100));}
   catch{if(!this.running||generation!==this.generation)break;this.lastError='Falha de sincronização Telegram; mensagem não confirmada.';await new Promise(r=>setTimeout(r,3000));}
  }
 }
 stop(){this.running=false;this.generation++;this.abortController?.abort();return this.getStatus();}
 async sendMessage(chatId,text){
  if(!this.enabled||!this.botToken)throw Error('Telegram não está habilitado.');
  const target=String(chatId??'');
  if(!this.allowedChatIds.includes(target))throw Error('Destinatário Telegram não autorizado.');
  const body=String(text??'').trim();if(!body||body.length>4096)throw Error('Mensagem Telegram inválida.');
  const sent=await this._callApi('sendMessage',{chat_id:target,text:body});
  if(!Number.isSafeInteger(sent?.message_id)||String(sent?.chat?.id)!==target)throw Error('Envio Telegram sem confirmação.');
  return sent;
 }
}
