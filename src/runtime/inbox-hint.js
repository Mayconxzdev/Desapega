/** Hints contain no message, buyer identity, URL parameters or commercial data. */
export function inboxHintPlatform(address){
 try{
  const u=new URL(address);
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash)return null;
  if(u.hostname==='chat.olx.com.br'&&u.pathname==='/')return 'olx';
  if(u.hostname==='www.facebook.com'&&/^\/marketplace\/inbox\/?$/.test(u.pathname))return 'facebook';
 }catch{}
 return null;
}
export function parseInboxHint(envelope){
 const p=envelope?.payload;
 if(envelope?.type!=='page_event'||p?.eventType!=='InboxChangedHint'||p.restricted!==false)return null;
 if(Object.keys(p).some(k=>!['eventType','platform','url','restricted','tabId'].includes(k)))return null;
 const platform=inboxHintPlatform(p.url);
 return platform&&platform===p.platform?platform:null;
}
