// All seller channels and the desktop UI share the same atomic approval path.
const offerTypes=new Set(['closing','discount']);
export function decideOffer(store,id,{status,note=null,channel='ui'}={}){
 if(!['approved','rejected','expired'].includes(status))throw Error('Decisão inválida.');
 return store.transaction(()=>{
  const approval=store.getApproval(id);
  if(!approval)throw Error('Proposta não encontrada.');
  if(approval.status===status)return {approval,queuedJobs:[],duplicate:true};
  if(approval.status!=='pending')throw Error('Proposta já decidida.');
  const notice=store.getOutboxByIdempotencyKey?.('approval:'+id);
  if(notice?.status==='sending')return {approval,queuedJobs:[],blocked:true,reason:'seller_notification_in_progress'};
  if(!offerTypes.has(approval.type)||status==='expired')return {approval:store.resolveApproval(id,{status,decisionNote:note}),queuedJobs:[]};
  const productId=approval.productId??approval.product_id,conversationId=approval.conversationId??approval.conversation_id;
  const payload=approval.payload??JSON.parse(approval.payload_json||'{}');
  if(productId&&store.getSetting('sales.confirmed-sold.'+productId,false))throw Error('Venda já confirmada.');
  const conv=conversationId?store.getConversation(conversationId):null;
  const platform=conv?.platform??payload.platform;
  if(conversationId&&(!conv||conv.productId!==productId||payload.platform&&payload.platform!==conv.platform))throw Error('Vínculo da proposta divergente.');
  const source=payload.sourceMessageId;
  if(conv&&source){
   const latest=store.listMessages(conversationId,500).filter(m=>m.direction==='inbound').at(-1);
   if(!latest||latest.externalId!==source)throw Error('Há mensagem mais recente; confira a proposta antes de decidir.');
  }
  const resolved=store.resolveApproval(id,{status,decisionNote:note});
  const queuedJobs=[];
  if(conv&&platform){
   const body=status==='approved'?'Proposta aceita! Podemos combinar a entrega em local público com pagamento via Pix ou dinheiro.':'Obrigado pela proposta, mas não consigo aceitar esse valor no momento.';
   const added=store.addMessage?.({conversationId,externalId:'approval:'+id,direction:'outbound',sender:'Vendedor',body,status:'queued'});
   queuedJobs.push(store.addJob({productId,platform,kind:'reply-buyer',idempotencyKey:'approval-reply:'+id,payload:{conversationId,body,approvalId:id,sourceMessageId:source,messageId:added?.message?.id??null}}));
  }
  store.audit('sales.approval.decided',{approvalId:id,channel,status,queuedJobs:queuedJobs.length});
  return {approval:resolved,queuedJobs};
 });
}
export function matchOffer(approvals,{amountCents=null,reference=null,products=[],query='',explicitModel=null}={}){
 let pending=approvals.filter(a=>a.status==='pending'&&offerTypes.has(a.type));
 if(reference){pending=pending.filter(a=>a.id.toLowerCase().startsWith(reference.toLowerCase()));}
 if(amountCents!==null)pending=pending.filter(a=>(a.payload??JSON.parse(a.payload_json||'{}')).offeredCents===amountCents);
 const normalized=String(query).normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
 const norm=v=>String(v||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
 const named=products.filter(p=>{const model=norm(p.model||p.title);return model.length>=5&&(explicitModel?model===norm(explicitModel):normalized.includes(model));});
 if(explicitModel&&!named.length)return null;
 if(named.length)pending=pending.filter(a=>named.some(p=>p.id===(a.productId??a.product_id)));
 return pending.length===1?pending[0]:null;
}
