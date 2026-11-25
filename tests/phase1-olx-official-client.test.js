import test from 'node:test';
import assert from 'node:assert/strict';
import {OlxOfficialClient,buildOlxCellphoneAd,olxStableAdId,parseOlxBuyerEvent} from '../src/platforms/olx-official-client.js';

const fixture={id:olxStableAdId('product-fixture'),title:'Celular de teste',description:'Fixture local sem anúncio real',priceCents:190000,phone:'21999999999',zipcode:'20000000',brandCode:'2',modelCode:'3',conditionCode:'3',storageCode:'9',imageUrls:['https://example.com/image.jpg']};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status});
test('OLX schema: stable IDs, documented category, required data, privacy and integer price',()=>{
 const ad=buildOlxCellphoneAd(fixture);
 assert.equal(ad.category,3060);assert.equal(ad.price,1900);assert.equal(ad.phone_hidden,true);assert.equal(ad.params.cellphone_storage,'9');assert.equal(ad.operation,'insert');
 assert.equal(olxStableAdId('product-fixture'),fixture.id);assert.notEqual(olxStableAdId('other'),fixture.id);
 assert.throws(()=>buildOlxCellphoneAd({...fixture,priceCents:190099}));
 assert.throws(()=>buildOlxCellphoneAd({...fixture,modelCode:null}));
 assert.throws(()=>buildOlxCellphoneAd({...fixture,imageUrls:['file:///photo.jpg']}));
 assert.throws(()=>buildOlxCellphoneAd({...fixture,imageUrls:['https://example.com/image.jpg','https://example.com/image.jpg']}));
});
test('OLX OAuth generates state, validates callback, consumes once and does not assume granted scopes',async()=>{
 const calls=[];const api=new OlxOfficialClient({fetchImpl:async(url,init)=>{calls.push({url,init});return response({access_token:'fixture-token',token_type:'Bearer'});}});
 const url=new URL(api.beginOAuth({clientId:'fixture-client',redirectUri:'http://127.0.0.1:4177/oauth'}));
 assert.equal(url.hostname,'auth.olx.com.br');assert.equal(url.searchParams.get('scope'),'autoupload chat');
 await assert.rejects(api.exchangeOAuth({code:'fixture-code',state:'0'.repeat(64),clientSecret:'fixture-secret'}));
 assert.equal(calls.length,0);
 const result=await api.exchangeOAuth({code:'fixture-code',state:url.searchParams.get('state'),clientSecret:'fixture-secret'});
 assert.equal(result.grantedScopes,null);assert.equal(result.accessToken,'fixture-token');
 assert.equal(calls[0].url,'https://auth.olx.com.br/oauth/token');
 assert.equal(new URLSearchParams(calls[0].init.body).get('grant_type'),'authorization_code');
 await assert.rejects(api.exchangeOAuth({code:'fixture-code',state:url.searchParams.get('state'),clientSecret:'fixture-secret'}));
});
test('OLX import is pending until independent listing status; no blind retries or token leakage',async()=>{
 const calls=[];const ad=buildOlxCellphoneAd(fixture);
 const replies=[response({statusCode:0,token:'fixture-import'}),response({autoupload_status:'pending',ads:{[ad.id]:{status:'queued'}}}),response({autoupload_status:'done',ads:{[ad.id]:{status:'accepted',operation:'insert',list_id:'123',url:'https://www.olx.com.br/vi/123.htm'}}}),response({id:ad.id,list_id:'123',status:'accepted',url:'https://www.olx.com.br/vi/123.htm'})];
 const api=new OlxOfficialClient({tokenProvider:async()=>({accessToken:'fixture-token',scopes:['autoupload']}),fetchImpl:async(url,init)=>{calls.push({url,init});return replies.shift();}});
 let commit=0;
 const submitted=await api.importAd(ad,{beforeCommit:async()=>commit++});assert.equal(commit,1);assert.equal(submitted.status,'awaiting_verification');
 assert.equal(calls[0].init.method,'PUT');assert.equal(JSON.parse(calls[0].init.body).ad_list[0].phone_hidden,true);
 assert.equal((await api.importStatus(submitted)).verified,false);
 const accepted=await api.importStatus(submitted);assert.equal(accepted.status,'import_accepted');assert.equal(accepted.verified,false);
 const proof=await api.publishedStatus({externalId:accepted.externalId,adId:ad.id});assert.equal(proof.verified,true);
 assert.equal(calls[3].init.headers.Authorization,'Bearer fixture-token');assert.equal(calls[3].init.redirect,'error');
 const denied=new OlxOfficialClient({tokenProvider:async()=>({accessToken:'fixture-token',scopes:['chat']}),fetchImpl:async()=>assert.fail('must not send')});
 await assert.rejects(denied.importAd(ad),{code:'PERMISSION_DENIED'});
 let uncertainCalls=0;const uncertain=new OlxOfficialClient({tokenProvider:async()=>({accessToken:'fixture-token',scopes:['autoupload']}),fetchImpl:async()=>{uncertainCalls++;throw Error('fixture-token');}});
 await assert.rejects(uncertain.importAd(ad),{code:'OUTCOME_UNKNOWN',message:'OLX request did not complete'});assert.equal(uncertainCalls,1);
});
test('OLX chat: official request format, buyer-only event, no extra contact fields',async()=>{
 const calls=[];const api=new OlxOfficialClient({tokenProvider:async()=>({accessToken:'fixture-token',scopes:['chat']}),fetchImpl:async(url,init)=>{calls.push({url,init});return new Response(null,{status:200});}});
 assert.equal((await api.configureChatWebhook('https://example.com/webhook')).configured,true);
 const sent=await api.sendMessage({chatId:'chat-fixture',messageId:'msg-fixture',textMessage:'Disponível sim.'});
 assert.equal(sent.status,'acknowledged');assert.equal(sent.verified,false);
 assert.equal(calls[1].url,'https://apps.olx.com.br/autoservice/v1/chat/send');
 assert.deepEqual(JSON.parse(calls[1].init.body),{chatId:'chat-fixture',messageId:'msg-fixture',textMessage:'Disponível sim.'});
 const event={chatId:'chat-fixture',messageId:'msg-fixture',listId:'123',message:'Disponível?',senderType:'account',origin:'buyer',phone:'fixture-contact'};
 assert.deepEqual(parseOlxBuyerEvent(event),{platform:'olx',conversationExternalId:'chat-fixture',messageExternalId:'msg-fixture',externalListingId:'123',text:'Disponível?'});
 assert.equal(parseOlxBuyerEvent({...event,origin:'seller'}),null);assert.equal(parseOlxBuyerEvent({...event,senderType:'system'}),null);
});
