import { createHash } from 'node:crypto';
import { safeJsonParse, uid } from '../utils.js';
import { confirmProductSale, reopenProductSale } from './inventory-runtime.js';
import { recordIncident } from '../autonomy/gate.js';
import { buyerOfferCents } from './seller-intake.js';

const weights = Object.freeze({ closing: 35, amountMatches: 20, receipt: 20, pickup: 15, seller: 30, silence: 5 });
const sixHours = 6 * 60 * 60 * 1000;
const maxAge = 2 * 24 * 60 * 60 * 1000;
const closing = /\b(?:fecho|fechado|pode fechar|neg[oó]cio fechado|j[aá] paguei|pix feito)\b/i;
const pickup = /\b(?:retiro|retirar|buscar|retirada|buscar nele)\b.{0,80}\b(?:[0-2]?\d\s*(?:h\b|:[0-5]\d)|\d{1,2}\/\d{1,2})/i;

export function assessSaleSignal(signal, { level = 'A0', highValue = false } = {}) {
  const score = Object.entries(weights).reduce((total, [key, weight]) => total + (signal[key] === true ? weight : 0), 0);
  const paymentConfirmed = signal.settlementVerified === true || signal.seller === true;
  if (score >= 80 && level === 'A4' && paymentConfirmed && (!highValue || signal.receipt === true)) {
    return { score, action: 'confirm' };
  }
  return { score, action: score >= 50 ? 'RESERVED' : 'observing' };
}

const inflate = row => row ? {
  id: row.id, productId: row.product_id, conversationId: row.conversation_id, platform: row.platform,
  facts: safeJsonParse(row.signals_json), amountCents: row.amount_cents, score: row.score,
  state: row.state, lastBuyerAt: row.last_buyer_at, updatedAt: row.updated_at,
} : null;
const open = state => state === 'observing' || state === 'RESERVED';

export class SaleSignalRuntime {
  constructor({ store, notifications = null, level = () => 'A0', clock = Date.now }) {
    Object.assign(this, { store, notifications, level, clock });
  }

  get(id) {
    return inflate(this.store.db.prepare('SELECT * FROM sale_signal WHERE id=?').get(id));
  }

  find(reference) {
    if(typeof reference!=='string'||!/^[a-f0-9-]{8,36}$/i.test(reference))return null;
    const rows=this.store.db.prepare("SELECT * FROM sale_signal WHERE id LIKE ? || '%' LIMIT 2").all(reference.toLowerCase());
    return rows.length===1?inflate(rows[0]):null;
  }

  observeBuyer({ conversation, text, offeredCents, suppressPrompt = false }) {
    const { store } = this;
    if (!conversation?.productId) return null;
    if (conversation.platform!=='lab') {
      const listing=conversation.listingId?store.getListing(conversation.listingId):null;
      if(listing?.status!=='published'||!listing.externalUrl)return null;
    }
    const normalized = String(text).trim();
    const negated = /\b(?:n[aã]o|nunca|se eu|ser[aá] que|talvez|cancel\w*|desist\w*)\b/i.test(normalized);
    const intendsClosing = !negated && closing.test(normalized);
    const scheduledPickup = !negated && pickup.test(normalized);
    const amountCents = offeredCents ?? buyerOfferCents(normalized);
    const lastQuote = store.listJobs({kind:'reply-buyer',platform:conversation.platform,status:'completed'})
      .filter(job=>job.payload?.conversationId===conversation.id)
      .map(job=>{
        const quote=job.payload.negotiationQuoteCents??job.payload.sellerCounterCents;
        if(quote!==undefined)return quote;
        const approval=job.payload.approvalId?store.getApproval(job.payload.approvalId):null;
        return approval?.status==='approved'?approval.payload?.offeredCents:null;
      })
      .find(value=>Number.isSafeInteger(value)&&value>0);
    const amountMatches = Number.isSafeInteger(amountCents) && amountCents === lastQuote;
    return store.transaction(() => {
      const at = this.clock();
      let previous = inflate(store.db.prepare("SELECT * FROM sale_signal WHERE conversation_id=? AND state IN ('observing','RESERVED')").get(conversation.id));
      if (negated && previous && /cancel|desist|n[aã]o (?:vou|quero|fecho|paguei)/i.test(normalized)) {
        this.save(previous, 'dismissed', previous.score);
        this.cancelNotice(previous);
        return this.get(previous.id);
      }
      if (!previous && !intendsClosing && !scheduledPickup && !amountMatches) return null;
      // When the buyer changes the proposed amount, discard evidence tied to the old amount.
      const changedAmount = Number.isSafeInteger(amountCents) && previous?.amountCents != null && previous.amountCents !== amountCents;
      if(previous && (changedAmount || at-previous.lastBuyerAt>maxAge)){
        this.save(previous,'dismissed',previous.score);
        this.cancelNotice(previous);
        previous=null;
      }
      if (!previous && !intendsClosing && !scheduledPickup && !amountMatches) return null;
      const facts = previous?.facts??{};
      const record = {
        id: previous?.id ?? uid(), productId: conversation.productId, conversationId: conversation.id, platform: conversation.platform,
        facts: {...facts, closing:intendsClosing||facts.closing===true, pickup:scheduledPickup||facts.pickup===true,
          amountMatches:amountMatches||(!Number.isSafeInteger(amountCents)&&previous?.amountCents===lastQuote&&facts.amountMatches===true), silence:false},
        amountCents: amountCents ?? previous?.amountCents ?? null, lastBuyerAt: at, updatedAt: at,
      };
      if (!previous) {
        store.db.prepare("INSERT INTO sale_signal(id,product_id,conversation_id,platform,state,last_buyer_at,updated_at) VALUES (?,?,?,?,'observing',?,?)")
          .run(record.id,record.productId,record.conversationId,record.platform,at,at);
      }
      return this.evaluate(record,{suppressPrompt});
    });
  }

  save(record, state, score) {
    this.store.db.prepare('UPDATE sale_signal SET signals_json=?,amount_cents=?,state=?,score=?,last_buyer_at=?,updated_at=? WHERE id=?')
      .run(JSON.stringify(record.facts),record.amountCents,state,score,record.lastBuyerAt,this.clock(),record.id);
  }

  evaluate(record,{suppressPrompt=false}={}) {
    const { store } = this;
    const product = store.getProduct(record.productId);
    if (!product || store.getSetting('sales.confirmed-sold.'+record.productId,false)) return this.get(record.id);
    const threshold = store.getSetting('sales.rules',{})?.highValueThreshold;
    const highValue = (record.amountCents??product.priceCents) > (Number.isSafeInteger(threshold)&&threshold>0?threshold:500000);
    let outcome = assessSaleSignal(record.facts, {level:this.level(),highValue});
    if (outcome.action === 'confirm') {
      if (Number.isSafeInteger(record.amountCents) && record.amountCents >= (product.minPriceCents??1) && !this.noticeSending(record)) {
        const result = confirmProductSale(store,record.productId,{soldPlatform:record.platform,saleSignalId:record.id});
        if (!result.blocked) {
          this.save(record,'confirmed',outcome.score);
          this.cancelNotice(record);
          return this.get(record.id);
        }
      }
      outcome = {...outcome,action:'RESERVED'};
    }
    this.save(record,outcome.action,outcome.score);
    const offerPending=()=>store.listApprovals({status:'pending'}).some(approval=>approval.conversationId===record.conversationId);
    if (outcome.action === 'RESERVED' && this.notifications && !suppressPrompt && !offerPending()) {
      this.notifications.enqueue('Você recebeu o pagamento e entregou '+product.title+'? Responda ✅ #'+record.id.slice(0,8)+' para confirmar ou ❌ #'+record.id.slice(0,8)+' para manter o anúncio ativo.', 'sale-signal:'+record.id);
    }
    return this.get(record.id);
  }

  tick() {
    const now = this.clock();
    const records = this.store.db.prepare(`SELECT * FROM sale_signal
      WHERE state IN ('observing','RESERVED') AND (last_buyer_at<=? OR json_extract(signals_json,'$.seller')=1 OR
        (state='RESERVED' AND NOT EXISTS (SELECT 1 FROM outbox WHERE idempotency_key='sale-signal:' || sale_signal.id)))
      ORDER BY updated_at LIMIT 100`).all(now-sixHours);
    for (const row of records) this.store.transaction(() => {
      const record = this.get(row.id);
      if (!record || !open(record.state)) return;
      if (now-record.lastBuyerAt>maxAge || this.store.getSetting('sales.confirmed-sold.'+record.productId,false)) {
        this.save(record,'dismissed',record.score);
        this.cancelNotice(record);
        return;
      }
      record.facts.silence=now-record.lastBuyerAt>=sixHours;
      this.evaluate(record);
    });
  }

  receiptRequest(id, idempotencyKey) {
    return this.store.getSetting(this.receiptKey(id,idempotencyKey),null);
  }

  receiptKey(id, idempotencyKey) {
    return 'sales.sale-receipt.'+createHash('sha256').update(JSON.stringify([id,idempotencyKey])).digest('hex');
  }

  attachReceipt(id, proof, { idempotencyKey = null } = {}) {
    return this.store.transaction(() => {
      const request=idempotencyKey?this.receiptKey(id,idempotencyKey):null;
      const previous=request?this.store.getSetting(request,null):null;
      if(previous)return previous;
      const record = this.get(id);
      if (!record || !open(record.state) || this.clock()-record.lastBuyerAt>maxAge) throw Error('Sinal de venda indisponível.');
      if (!Number.isSafeInteger(proof?.amountCents)||proof.amountCents<=0||proof.amountCents!==record.amountCents) throw Error('O valor do comprovante não confere com a proposta.');
      record.facts.receipt=true;
      const result=this.evaluate(record);
      if(request)this.store.setSetting(request,{id:result.id,state:result.state,score:result.score});
      return result;
    });
  }

  sellerAttested(id) {
    return this.store.transaction(() => {
      const record=this.get(id);
      if(!record||!open(record.state)||this.clock()-record.lastBuyerAt>maxAge)throw Error('Sinal de venda indisponível.');
      record.facts.seller=true;
      return this.evaluate(record);
    });
  }

  answer(text) {
    const attestation=String(text).trim().match(/^recebi o pagamento e entreguei\s+#([0-9a-f]{8,36})[.!]?$/iu);
    if(attestation){
      const ids=this.store.db.prepare("SELECT id FROM sale_signal WHERE state IN ('observing','RESERVED') AND id LIKE ? || '%' LIMIT 2").all(attestation[1].toLowerCase());
      if(ids.length!==1)return {ok:false,action:'sale_signal_ambiguous',reply:'Confira o código da venda e envie novamente.'};
      const record=this.sellerAttested(ids[0].id);
      return record.state==='confirmed'
        ? {ok:true,action:'sale_confirmed',reply:'Venda confirmada. Solicitei a atualização dos anúncios.'}
        : {ok:true,action:'sale_signal_recorded',reply:'Registrei o recebimento e a entrega.'};
    }
    const decision=String(text).trim().match(/^(✅|❌)(?:\s+#([0-9a-f]{8,36}))?$/iu);
    if (!decision) return null;
    const candidates=this.store.db.prepare(`SELECT s.id FROM sale_signal s
      WHERE s.state='RESERVED' AND s.last_buyer_at>=? AND (? IS NULL OR s.id LIKE ? || '%')
        AND EXISTS (SELECT 1 FROM outbox o WHERE o.idempotency_key='sale-signal:' || s.id
          AND (o.status='sent' OR (? IS NOT NULL AND o.status IN ('pending','sending'))))
      LIMIT 2`)
      .all(this.clock()-maxAge,decision[2]??null,decision[2]?.toLowerCase()??null,decision[2]??null);
    if(candidates.length!==1)return {ok:false,action:'sale_signal_ambiguous',reply:'Use o código da venda na resposta, por exemplo ✅ #a1b2c3d4.'};
    return this.store.transaction(()=>{
      const record=this.get(candidates[0].id);
      if(record.state!=='RESERVED')return {ok:false,action:'sale_signal_closed',reply:'Essa verificação de venda já foi encerrada.'};
      if(this.noticeSending(record))return {ok:false,action:'sale_signal_blocked',reply:'A mensagem sobre a venda ainda está sendo enviada. Tente novamente em instantes.'};
      if(this.store.getSetting('sales.confirmed-sold.'+record.productId,false)){
        this.save(record,'dismissed',record.score);
        this.cancelNotice(record);
        return {ok:false,action:'sale_signal_closed',reply:'A venda deste produto já foi confirmada.'};
      }
      if(decision[1]==='❌'){
        this.save(record,'dismissed',record.score);
        this.cancelNotice(record);
        return {ok:true,action:'sale_signal_dismissed',reply:'Entendido. A disponibilidade dos anúncios continua como estava.'};
      }
      const result=confirmProductSale(this.store,record.productId,{soldPlatform:record.platform,saleSignalId:record.id});
      if(result.blocked)return {ok:false,action:'sale_signal_blocked',reply:'Uma resposta ao comprador ainda precisa ser conferida. Tente confirmar a venda depois.'};
      this.save(record,'confirmed',record.score);
      this.cancelNotice(record);
      return {ok:true,action:'sale_confirmed',reply:'Venda confirmada. Solicitei a atualização dos anúncios.'};
    });
  }

  cancelNotice(record) {
    const notification=this.store.getOutboxByIdempotencyKey('sale-signal:'+record.id);
    if(notification?.status==='pending')this.store.cancelOutbox(notification.id,'Verificação de venda encerrada.');
  }

  noticeSending(record) {
    return this.store.getOutboxByIdempotencyKey('sale-signal:'+record.id)?.status==='sending';
  }

  reopen(id, idempotencyKey, { falseSale = false } = {}) {
    return this.store.transaction(()=>{
      const signal=this.find(id);
      const restoredProduct=!signal&&!this.store.getProduct(id)?this.store.listProducts().find(product=>
        this.store.getSetting('sales.sale-record.'+product.id,null)?.saleSignalId===id):null;
      const result=reopenProductSale(this.store,signal?.productId??restoredProduct?.id??id,{
        idempotencyKey,expectedSignalId:signal?.id??(restoredProduct?id:null)
      });
      if(result.blocked||result.duplicate)return result;
      const confirmed=result.saleSignalId?this.get(result.saleSignalId):null;
      if(confirmed)this.save(confirmed,'reopened',confirmed.score);
      if(falseSale&&result.saleSignalId)recordIncident(this.store,{type:'false_sale',ref:result.saleSignalId,at:this.clock()});
      return result;
    });
  }
}
