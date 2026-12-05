// Readiness is derived from runtime state, not from advancing the setup wizard.
export const commercialOperations=Object.freeze(['prepareForm','uploadPhotos','publish','listListings','readInbox','sendMessage','editListing','updateAvailability','verifyOperation']);
export function setupReadiness({store,config,provisioner,whatsapp,telegram,operationAuthorizationPolicy,aiStatus}){
 const local=provisioner.getStatus();
 const homologations=store.getSetting('homologation.platforms',{})||{};
 const platforms={};
 for(const id of ['olx','facebook']){
  const account=store.getAccount(id);
  const connected=account?.status==='connected';
  const operations={};
  for(const operation of commercialOperations){
   const allowed=operationAuthorizationPolicy(id,operation)?.allowed===true;
   const homologated=Array.isArray(homologations[id]?.homologatedOperations)&&homologations[id].homologatedOperations.includes(operation);
   operations[operation]={ready:connected&&config.livePublishingEnabled===true&&allowed&&homologated,authorized:allowed,homologated};
  }
  const pending=Object.entries(operations).filter(([,v])=>!v.ready).map(([key])=>key);
  platforms[id]={connected,ready:pending.length===0,pending,operations,reason:!connected?'login_required':!config.livePublishingEnabled?'live_disabled':pending.some(op=>!operations[op].authorized)?'authorization_required':pending.length?'homologation_required':null};
 }
 const wa=whatsapp.getStatus(),tg=telegram.getStatus();
 const whatsappConnected=wa?.connected===true||wa?.status==='connected';
 const telegramConnected=tg?.enabled===true&&tg?.running===true&&Array.isArray(tg.allowedChatIds)&&tg.allowedChatIds.length>0;
 const localReady=local.overallState==='pronto'&&Object.values(local.components).every(c=>c.state==='pronto'&&c.integrityOk===true);
 const rulesConfirmed=[true,'true'].includes(store.getSetting('setup_rules_confirmed'));
 const channelsReady=whatsappConnected||telegramConnected;
 const commercialReady=localReady&&channelsReady&&rulesConfirmed&&Object.values(platforms).every(p=>p.ready);
 return {localReady,local,platforms,channels:{whatsapp:whatsappConnected,telegram:telegramConnected,ready:channelsReady},rulesConfirmed,ai:{provider:aiStatus?.commercialGateway?.provider??'deterministic',degradation:aiStatus?.commercialGateway?.degradation??'L3'},commercialReady,mode:commercialReady?'commercial_ready':localReady?'local_ready':'preparation_required'};
}
