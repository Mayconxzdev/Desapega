import {browserSessionDigest,loadMarketplacePermissionRecords,resolveMarketplacePermission} from './marketplace-permission-records.js';

const MANUAL_OR_LOCAL_OPERATIONS=new Set(['createLocalDraft','openForManualDemonstration','connectAccount','checkSession']);
const BROWSER_AUTOMATION_OPERATIONS=new Set(['inspectCurrentPage','prepareForm','uploadPhotos','publish','listListings','readInbox','sendMessage','editListing','updateAvailability','verifyOperation']);

function blockedReason(platform,operation){
 if(platform==='olx'&&['prepareForm','uploadPhotos','publish'].includes(operation))return 'Publicação OLX requer autorização aplicável à operação e conta. A API oficial exige plano elegível, OAuth e imagens em URLs aceitas.';
 if(platform==='olx'&&['readInbox','sendMessage'].includes(operation))return 'Chat automático OLX requer autorização aplicável. A API oficial usa scope chat e webhook público.';
 if(platform==='facebook')return 'Não há autorização de automação configurada para esta operação e sessão do Marketplace.';
 return 'Operação automatizada de marketplace sem autorização aplicável à conta e escopo.';
}
// Login, jobs and local homologation flags do not grant external permission.
export function marketplaceAutomationPolicy(platform,operation){
 if(platform==='lab')return {allowed:true,reason:null,mode:'lab'};
 if(!['olx','facebook'].includes(platform))return {allowed:false,reason:'Plataforma sem política de automação configurada.',mode:'blocked'};
 if(MANUAL_OR_LOCAL_OPERATIONS.has(operation))return {allowed:true,reason:null,mode:'manual-or-local'};
 return {allowed:false,reason:blockedReason(platform,operation),reasonCode:'platform_authorization_required',mode:'blocked'};
}
// Trusted startup configuration only. This validates a permission record's
// scope and binds it to the captured session; it is not platform attestation.
// No permission record can override a platform's authentication/security challenge.
export function createMarketplaceAutomationPolicy({config={},store=null,clock=Date.now}={}){
 return (platform,operation)=>{
  const fallback=marketplaceAutomationPolicy(platform,operation);
  if(fallback.allowed||!BROWSER_AUTOMATION_OPERATIONS.has(operation)||!config.marketplaceAuthorizationFile||!store)return fallback;
  try{
   const account=store.getAccount(platform);
   const sessionDigest=browserSessionDigest(config.dataDir,platform);
   const grants=loadMarketplacePermissionRecords(config.marketplaceAuthorizationFile);
   if(resolveMarketplacePermission({grants,platform,operation,account,sessionDigest,now:clock()}))return {allowed:true,reason:null,mode:'scoped-browser-permission'};
  }catch{}
  return fallback;
 };
}
