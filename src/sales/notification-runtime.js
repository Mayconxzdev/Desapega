// Durable seller delivery. Choose one authorized channel and never retry an uncertain send.
export class NotificationRuntime {
 constructor({store,whatsapp,telegram=null}){Object.assign(this,{store,whatsapp,telegram});this.busy=false;}
 _routes(){
  const wa=this.whatsapp,tg=this.telegram,ts=tg?.getStatus?.();
  const waTarget=wa?.dedicatedMode===false?wa?.connectedPhone:wa?.authorizedSellerPhone;
  const telegramTarget=ts?.allowedChatIds?.length===1?ts.allowedChatIds[0]:null;
  return {whatsapp:waTarget?{channel:'whatsapp',recipient:String(waTarget),ready:wa.status==='connected'}:null,telegram:telegramTarget?{channel:'telegram',recipient:String(telegramTarget),ready:ts.enabled&&ts.running}:null};
 }
 _choose(){
  const routes=this._routes(),preferred=this.store.getSetting?.('sales.primary-channel','auto')||'auto';
  if(preferred==='whatsapp'||preferred==='telegram')return routes[preferred];
  return routes.whatsapp?.ready?routes.whatsapp:routes.telegram?.ready?routes.telegram:routes.whatsapp||routes.telegram;
 }
 enqueue(text,key,route=null){
  const selected=route||this._choose();
  return this.store.enqueueOutbox({topic:'seller-notification',target:'authorized-seller',payload:{text:String(text).slice(0,3500),route:selected?{channel:selected.channel,recipient:String(selected.recipient)}:null},idempotencyKey:key});
 }
 recover(){
  for(const item of this.store.listOutbox({status:'sending'}))if(item.topic==='seller-notification')this.store.markOutboxFailed(item.id,'Envio interrompido; entrega incerta.',{retryable:false});
 }
 _resolve(route){
  if(!route)return this._choose();
  const current=this._routes()[route.channel];
  if(route.channel==='telegram'){
   const status=this.telegram?.getStatus?.();
   if(!status?.allowedChatIds?.includes(String(route.recipient)))return null;
   return {channel:'telegram',recipient:String(route.recipient),ready:status.enabled&&status.running};
  }
  if(route.channel==='whatsapp'&&current&&String(current.recipient)===String(route.recipient))return current;
  return null;
 }
 async flush({onProgress=()=>{}}={}){
  if(this.busy||!Object.values(this._routes()).some(r=>r?.ready)&&!this.telegram?.getStatus?.().running)return 0;
  this.busy=true;let count=0;
  try{
   const items=this.store.claimPendingOutbox(20,'seller-notification');
   for(const item of items){
    onProgress();
    const approvalId=item.idempotencyKey?.startsWith('approval:')?item.idempotencyKey.slice('approval:'.length):null;
    if(approvalId&&this.store.getApproval(approvalId)?.status!=='pending'){
     this.store.cancelOutbox(item.id,'Proposta resolvida antes da entrega.',{claimed:true});
     continue;
    }
    const saleId=item.idempotencyKey?.startsWith('sale-signal:')?item.idempotencyKey.slice('sale-signal:'.length):null;
    const sale=saleId?this.store.db.prepare('SELECT product_id,state FROM sale_signal WHERE id=?').get(saleId):null;
    if(saleId&&(sale?.state!=='RESERVED'||this.store.getSetting('sales.confirmed-sold.'+sale.product_id,false))){
     this.store.cancelOutbox(item.id,'Verificação de venda encerrada.',{claimed:true});
     continue;
    }
    const route=this._resolve(item.payload.route);
    if(!route?.ready){this.store.markOutboxFailed(item.id,route?'Canal autorizado temporariamente desconectado.':'Destinatário original não disponível; aguardando revisão.',{retryable:!item.payload.route||Boolean(route)});continue;}
    try{
     const sent=route.channel==='telegram'?await this.telegram.sendMessage(route.recipient,item.payload.text):await this.whatsapp.sendMessage(route.recipient,item.payload.text);
     if(!(route.channel==='telegram'?Number.isSafeInteger(sent?.message_id):Boolean(sent?.messageId)))throw Error('Sem confirmação de envio.');
     this.store.markOutboxSent(item.id);count++;
    }catch{this.store.markOutboxFailed(item.id,'Entrega incerta; conferir antes de reenviar.',{retryable:false});}
   }
   return count;
  }finally{this.busy=false;}
 }
}
