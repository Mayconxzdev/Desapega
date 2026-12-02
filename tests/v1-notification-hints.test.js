import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.js';
import {MobileCompanionGateway} from '../src/channels/mobile-companion.js';
import {EmailIntakeParser} from '../src/channels/email-intake.js';
test('passive notifications trigger scoped verification only and do not trust claimed conversation identity',async()=>{
 const store=new Store(null,{memory:true});let called=0;const hints=[],events=[];
 try{
 const eventHub={ingest:event=>{events.push(event);return {accepted:true,deduplicated:false};}};
 const scheduleInbox=(platform,trigger)=>{hints.push({platform,trigger});return [{id:'scoped-job'}];};
 const mobile=new MobileCompanionGateway({store,eventHub,scheduleInbox,negotiation:{processIncomingBuyerMessage(){called++;}}});
 const result=await mobile.ingestNotification({platform:'olx',title:'PRIVATE-NAME',text:'PRIVATE-CONTENT',notificationId:'notice1',listingId:'forged-listing',conversationExternalId:'forged-buyer',enqueueReply:true});
 assert.equal(result.hintOnly,true);assert.equal(result.negotiationOutcome,null);assert.equal(called,0);assert.equal(result.scheduledSyncJob.id,'scoped-job');
 const email=new EmailIntakeParser({store,eventHub,scheduleInbox});
 const r=email.ingestEmail({from:'notice@facebookmail.com',subject:'Nova mensagem',text:'PRIVATE-CONTENT',messageId:'email1'});
 assert.equal(r.scheduledSyncJob.id,'scoped-job');assert.deepEqual(hints,[{platform:'olx',trigger:'mobile_notification'},{platform:'facebook',trigger:'email_intake'}]);
 assert.equal(JSON.stringify(events).includes('PRIVATE-'),false);
 assert.equal(store.listJobs().length,0);
 }finally{store.close();}
});
