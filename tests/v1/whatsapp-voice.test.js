import test from 'node:test';
import assert from 'node:assert/strict';
import {WhatsAppChannel} from '../../src/channels/whatsapp.js';
const audio={audioMessage:{seconds:8,fileLength:512,mimetype:'audio/ogg; codecs=opus'}};
test('WhatsApp authorized voice uses only an enabled gateway and bounded media',async()=>{
 let downloads=0,transcriptions=0;
 const fake=Object.create(WhatsAppChannel.prototype);
 fake.speechGateway={enabled:()=>true,transcribe:async args=>{
  transcriptions++;assert.equal(args.mime,'audio/ogg');assert.equal(args.durationSec,8);assert.equal(args.bytes.length,512);return 'Galaxy S23 por 1800';
 }};
 fake.mediaDownloader=async()=>{downloads++;return Buffer.alloc(512,12);};
 const result=await fake._downloadVoice({message:audio});
 assert.equal(result,'Galaxy S23 por 1800');
 assert.equal(downloads,1);assert.equal(transcriptions,1);
 fake.speechGateway.enabled=()=>false;
 assert.equal(await fake._downloadVoice({message:audio}),null);
 assert.equal(downloads,1);
});
test('WhatsApp rejects unsupported MIME/duration/file size before fetching voice',async()=>{
 let downloads=0;
 const fake=Object.create(WhatsAppChannel.prototype);
 fake.speechGateway={enabled:()=>true,transcribe:()=>assert.fail('transcription on invalid audio')};
 fake.mediaDownloader=()=>{downloads++;throw Error('no network');};
 const bad=[
 {seconds:100,fileLength:512,mimetype:'audio/ogg'},
 {seconds:8,fileLength:9*1024*1024,mimetype:'audio/ogg'},
 {seconds:8,fileLength:512,mimetype:'application/pdf'},
 {seconds:null,fileLength:512,mimetype:'audio/ogg'},
 ];
 for(const a of bad)assert.equal(await fake._downloadVoice({message:{audioMessage:a}}),null);
 assert.equal(downloads,0);
});
