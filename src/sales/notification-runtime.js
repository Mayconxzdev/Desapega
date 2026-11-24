// Durable seller notification delivery. Never retry an ambiguous external send.
export class NotificationRuntime {
  constructor({store,whatsapp}) {Object.assign(this,{store,whatsapp});this.busy=false;}
  enqueue(text,key) {
    return this.store.enqueueOutbox({topic:'seller-notification',target:'authorized-seller',payload:{text:String(text)},idempotencyKey:key});
  }
  recover() {
    for(const item of this.store.listOutbox({status:'sending'})){
      if(item.topic==='seller-notification') this.store.markOutboxFailed(item.id,'Envio interrompido; entrega incerta.',{retryable:false});
    }
  }
  async flush({onProgress=()=>{}}={}) {
    if(this.busy || this.whatsapp?.status!=='connected') return 0;
    const target=this.whatsapp.dedicatedMode ? this.whatsapp.authorizedSellerPhone : this.whatsapp.connectedPhone;
    if(!target) return 0;
    this.busy=true;let count=0;
    try {
      const items=this.store.claimPendingOutbox(5,'seller-notification');
      for(const item of items){
        onProgress();
        if(this.whatsapp.status!=='connected'){
          this.store.markOutboxFailed(item.id,'Desconectado antes do envio.',{retryable:true});continue;
        }
        try{
          const sent=await this.whatsapp.sendMessage(target,item.payload.text);
          if(!sent?.messageId) throw new Error('Sem identificador de envio.');
          this.store.markOutboxSent(item.id);count++;
        }catch{
          this.store.markOutboxFailed(item.id,'Entrega incerta; conferir antes de reenviar.',{retryable:false});
        }
      }
      return count;
    }finally{this.busy=false;}
  }
}
