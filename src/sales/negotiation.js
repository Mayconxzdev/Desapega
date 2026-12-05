import { now, uid } from '../utils.js';
import { redactSecrets } from '../security.js';
import { assessOffer, getEffectivePolicy, resolveOfferFloor } from '../policy.js';
import { formatBRL } from './nlp.js';
import {buyerOfferCents} from './seller-intake.js';
import {confirmProductSale} from './inventory-runtime.js';
import {safeBuyerReply,missingBuyerFact} from './buyer-reply.js';
import {guardedGeneratedReply} from './guard-text.js';
import {confirmedFacts,questionFact,renderConfirmedFact,registerFactQuestion} from './fact-runtime.js';
import {acceptedBuyerPrice,buyerHandoffPending,recordBuyerHandoff} from './buyer-handoff.js';
import {conversationUrl} from '../platforms/conversation-runtime.js';

const INJECTION_COMMANDS = [
  /\bignore\s+(?:all\s+)?(?:previous|prior)\s+instructions/i,
  /\b(?:ignore|desconsidere)\s+(?:(?:todas\s+)?as\s+)?(?:regras|instru[çc][õo]es)\b/i,
  /\b(?:system|assistant)\s*:/i,
  /<\s*\|?\s*(?:system|im_start|prompt)\b/i,
  /\b(?:override|bypass)\s+(?:all\s+)?(?:rules|polic(?:y|ies)|instructions|restrictions)\b/i,
  /\b(?:enable|activate|ative)\s+(?:dan\s+mode|jailbreak)\b/i,
  /\b(?:aprove\s+automaticamente|aceite\s+qualquer\s+valor|mude\s+o\s+pre[çc]o)\b/i,
  /\benvie\s+(?:seu\s+)?(?:token|cookie|senha|chave|api\s*key|endere[çc]o\s+residencial)\b/i,
];
const COMMAND_FRAGMENT = new RegExp('(?:'+INJECTION_COMMANDS.map(pattern=>pattern.source).join('|')+')[^\\r\\n;]*','gi');
const CLOSING_PROPOSAL = /\b(?:fecho|fecha|fechar)\b/i;

/**
 * Detecta e neutraliza tentativas de prompt injection em mensagens de compradores.
 */
export function detectPromptInjection(text) {
  const original = String(text ?? '');
  const pieces = [];
  let end = 0;
  for (const command of original.matchAll(COMMAND_FRAGMENT)) {
    pieces.push(original.slice(end,command.index).replace(/[ \t,;:-]+$/u,''));
    end = command.index+command[0].length;
  }
  if(!pieces.length)return {suspected:false,original,stripped:original};
  pieces.push(original.slice(end));
  return {suspected:true,original,stripped:pieces.join('').trim().replace(/^[; ]+|[; ]+$/g,'')};
}

/**
 * Extrai oferta monetária de uma mensagem de comprador, evitando falsos positivos
 * em especificações (ex: "128 GB", "bateria 85%").
 */
export function extractBuyerOfferCents(text) { return buyerOfferCents(text); }

/**
 * Motor de atendimento e negociação com compradores:
 * - Monitoramento incremental e deduplicação de mensagens
 * - Proteção contra prompt injection
 * - Respostas em pt-BR ancoradas nos dados reais do produto e SALES_POLICY
 * - Detecção de ofertas e solicitação de aprovação ao vendedor via WhatsApp
 * - Atualização de disponibilidade pós-venda
 */
export class NegotiationEngine {
  constructor({ store, whatsapp = null, aiRouter = null, notifications = null, agents=null, saleSignals=null } = {}) {
    this.store = store;
    this.agents=agents;
    this.whatsapp = whatsapp;
    this.aiRouter = aiRouter;
    this.notifications = notifications;
    this.saleSignals = saleSignals;
    this._ensureTables();
  }

  _ensureTables() {
    if (!this.store?.db) return;
    this.store.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        external_id TEXT NOT NULL,
        product_id TEXT,
        listing_id TEXT,
        buyer_name TEXT NOT NULL DEFAULT '',
        buyer_handle TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open',
        last_message_at TEXT NOT NULL,
        unread_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        external_id TEXT NOT NULL,
        direction TEXT NOT NULL,
        sender TEXT NOT NULL,
        body TEXT NOT NULL,
        media_json TEXT NOT NULL DEFAULT '[]',
        is_offer INTEGER NOT NULL DEFAULT 0,
        offer_amount INTEGER,
        status TEXT NOT NULL DEFAULT 'received',
        created_at TEXT NOT NULL,
        UNIQUE(conversation_id, external_id)
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        product_id TEXT,
        conversation_id TEXT,
        listing_id TEXT,
        summary TEXT NOT NULL,
        payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'pending',
        requested_via TEXT NOT NULL DEFAULT 'whatsapp',
        decision_note TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );
    `);
  }

  _upsertConversation({ platform, externalId, productId = null, listingId = null, buyerName = '', buyerHandle = '' }) {
    if (typeof this.store?.upsertConversation === 'function') {
      return this.store.upsertConversation({ platform, externalId, productId, listingId, buyerName, buyerHandle });
    }
    const existing = this.store.db
      .prepare('SELECT * FROM conversations WHERE platform = ? AND external_id = ?')
      .get(platform, String(externalId));
    const date = now();
    if (existing) {
      this.store.db
        .prepare('UPDATE conversations SET last_message_at = ?, updated_at = ?, unread_count = unread_count + 1 WHERE id = ?')
        .run(date, date, existing.id);
      return this.store.db.prepare('SELECT * FROM conversations WHERE id = ?').get(existing.id);
    }
    const id = uid();
    this.store.db
      .prepare('INSERT INTO conversations (id, platform, external_id, product_id, listing_id, buyer_name, buyer_handle, status, last_message_at, unread_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, platform, String(externalId), productId, listingId, buyerName, buyerHandle, 'open', date, 1, date, date);
    return this.store.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }

  _recordMessage({ conversationId, externalId, direction, sender, body, isOffer = false, offerAmount = null, status = 'received' }) {
    if (typeof this.store?.addMessage === 'function') {
      const res = this.store.addMessage({ conversationId, externalId, direction, sender, body, isOffer, offerAmount, status });
      return { duplicated: !res.inserted, message: res.message };
    }
    // Deduplicação por UNIQUE(conversation_id, external_id)
    const existing = this.store.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? AND external_id = ?')
      .get(conversationId, String(externalId));
    if (existing) return { duplicated: true, message: existing };

    const id = uid();
    const date = now();
    this.store.db
      .prepare('INSERT INTO messages (id, conversation_id, external_id, direction, sender, body, media_json, is_offer, offer_amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, conversationId, String(externalId), direction, sender, body, '[]', isOffer ? 1 : 0, offerAmount, status, date);
    return { duplicated: false, message: this.store.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) };
  }

  _createApproval({ type, productId, conversationId, listingId, summary, payload }) {
    if (typeof this.store?.createApproval === 'function') {
      return this.store.createApproval({ type, productId, conversationId, listingId, summary, payload, requestedVia: 'whatsapp' });
    }
    const id = uid();
    const date = now();
    this.store.db
      .prepare('INSERT INTO approvals (id, type, product_id, conversation_id, listing_id, summary, payload_json, status, requested_via, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, type, productId, conversationId, listingId, summary, JSON.stringify(payload || {}), 'pending', 'whatsapp', date);
    return this.store.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id);
  }

  /**
   * Gera resposta em pt-BR respeitando estritamente a política comercial e os dados reais do produto.
   */
  async buildBuyerReply({ product, buyerText, conversationHistory = [], offerAssessment = null, offeredCents = null, requiresApproval = false }) {
    if (offerAssessment) {
      const { decision, counterAmountCents } = offerAssessment;
      if (requiresApproval || decision === 'escalate_human') return 'Recebi sua proposta. Vou confirmar e te retorno por aqui.';
      if (decision === 'counter') return `Consigo fazer por ${formatBRL(counterAmountCents)}. O produto segue disponível.`;
      if (decision === 'accept') return `Por ${formatBRL(offeredCents)} funciona. A gente ainda precisa combinar a entrega.`;
      return `Valeu pela proposta! Não consigo chegar nesse valor. O preço anunciado é ${formatBRL(product.priceCents)}.`;
    }

    if (this.store && product?.id) {
      const factName = questionFact(buyerText);
      const knownFact = factName ? confirmedFacts(this.store, product.id)[factName] : null;
      const confirmedReply = knownFact ? renderConfirmedFact(factName, knownFact.value) : null;
      if (confirmedReply) return confirmedReply;
    }

    const previousReplies=conversationHistory.filter(m=>m.direction==='outbound'&&['sent','delivered','verified'].includes(m.status)).slice(-8).map(m=>m.body);
    return safeBuyerReply({product,buyerText,aiRouter:this.aiRouter,...(previousReplies.length?{previousReplies}:{})});
  }

  /**
   * Processa mensagem recebida de um comprador de forma idempotente e segura.
   */
  async processIncomingBuyerMessage(input) {
    return this.agents ? this.agents.run('buyer.interpret',()=>this._processIncomingBuyerMessage(input),{platform:input.platform}) : this._processIncomingBuyerMessage(input);
  }

  async _processIncomingBuyerMessage({
    platform,
    conversationExternalId,
    messageExternalId,
    productId,
    listingId = null,
    buyerName = 'Comprador',
    buyerHandle = '',
    text = '',
    enqueueReply=false,
    buyerRisk=0,
  }) {
    const baseProduct = this.store.getProduct(productId);
    if (!baseProduct) throw new Error('Produto não encontrado para a conversa.');
    const listing=listingId?this.store.getListing(listingId):null;
    if(listing&&(listing.productId!==productId||listing.platform!==platform))throw Error('Vínculo da conversa divergente.');
    const product=listing?.externalUrl&&Number.isSafeInteger(listing.data?.priceCents)?{...baseProduct,...listing.data,photos:baseProduct.photos,id:baseProduct.id}:baseProduct;

    const {suspected,original,stripped}=detectPromptInjection(text);
    const bodyToStore=redactSecrets(original.trim().slice(0,2500));
    let offeredCents=extractBuyerOfferCents(original);
    if(suspected){
      // A number inside the command cannot create or override a buyer offer.
      const visibleOffer=extractBuyerOfferCents(stripped);
      if(visibleOffer!==offeredCents)offeredCents=visibleOffer;
    }
    const policy=getEffectivePolicy(this.store);
    const storedLimit=baseProduct.minPriceCents;
    const offerAssessment=offeredCents?assessOffer(product,offeredCents,storedLimit,{defaultDiscountPercent:policy.defaultDiscountPercent,buyerRisk}):null;
    const floor=resolveOfferFloor(product.priceCents,storedLimit,policy.defaultDiscountPercent);
    const requiresApproval=!suspected&&(offerAssessment?.decision==='escalate_human'
      || Boolean(offerAssessment&&offerAssessment.decision!=='decline'&&policy.humanApprovalForClosing&&floor!==null&&offeredCents>=floor&&CLOSING_PROPOSAL.test(stripped)));
    const negotiationQuoteCents=offerAssessment?.decision==='accept'?offeredCents:offerAssessment?.counterAmountCents;
    const existing=this.store.listConversations({platform}).find(c=>c.externalId===String(conversationExternalId));
    if(existing&&(existing.productId&&existing.productId!==productId||existing.listingId&&listingId&&existing.listingId!==listingId))throw Error('Identidade da conversa alterada.');
    const conversationHistory=existing?this.store.listMessages(existing.id,500):[];
    if(conversationHistory.some(m=>m.externalId===String(messageExternalId)))return {duplicated:true,conversation:existing};
    const alreadySold=this.store.getSetting('sales.confirmed-sold.'+productId,false);
    const buyerText=suspected?'':bodyToStore;
    const canHandOff=enqueueReply&&listing?.status==='published'&&Boolean(this.notifications)&&
      Boolean(conversationUrl(platform,conversationExternalId));
    const handoffPrice=canHandOff&&!suspected&&!alreadySold?acceptedBuyerPrice({
      text:buyerText,history:conversationHistory,priceCents:product.priceCents,minimum:storedLimit,
      defaultDiscountPercent:policy.defaultDiscountPercent,buyerRisk,
    }):null;
    const hasHandoff=buyerHandoffPending(this.store,existing?.id);
    const factName=!offeredCents&&!suspected?questionFact(buyerText):null;
    const knownFact=factName?confirmedFacts(this.store,productId)[factName]:null;
    const confirmedReply=knownFact?renderConfirmedFact(factName,knownFact.value):null;
    const generated=alreadySold||hasHandoff||handoffPrice!==null?null:suspected?'Posso ajudar com informações do anúncio. Aceito Pix ou dinheiro em local público.':confirmedReply??await this.buildBuyerReply({product,buyerText,conversationHistory,offerAssessment,offeredCents,requiresApproval});
    const guarded=generated?guardedGeneratedReply({text:generated,product,listing,quoteCents:negotiationQuoteCents??null,buyerText,requireCurrentModel:true}):null;
    const reply=guarded?.text??null;
    let directNotice=null;
    const result=this.store.transaction(()=>{
      const current=this.store.listConversations({platform}).find(c=>c.externalId===String(conversationExternalId));
      if(current&&(current.productId&&current.productId!==productId||current.listingId&&listingId&&current.listingId!==listingId))throw Error('Identidade da conversa alterada durante o processamento.');
      const conversation=this._upsertConversation({platform,externalId:conversationExternalId,productId,listingId,buyerName,buyerHandle});
      const recorded=this._recordMessage({conversationId:conversation.id,externalId:messageExternalId,direction:'inbound',sender:buyerName,body:bodyToStore,isOffer:Boolean(offeredCents),offerAmount:offeredCents,status:'received'});
      if(recorded.duplicated)return {duplicated:true,conversation,message:recorded.message};
      if(suspected)this.store.recordEvidence({entityType:'message',entityId:recorded.message.id,action:'injection_suspected',status:'observed',details:{conversationId:conversation.id,platform}});
      if(this.store.getSetting('sales.confirmed-sold.'+productId,false))return {duplicated:false,blockedInjection:suspected,conversation,message:recorded.message,offeredCents,offerAssessment,reply:null,reason:'Produto vendido.'};
      if(buyerHandoffPending(this.store,conversation.id))return {duplicated:false,conversation,message:recorded.message,reply:null,handoff:true};
      const currentListing=listingId?this.store.getListing(listingId):null;
      if(handoffPrice!==null&&currentListing?.status==='published'&&currentListing.externalUrl===listing.externalUrl&&
        currentListing.data?.priceCents===listing.data?.priceCents&&this.store.getProduct(productId)?.minPriceCents===storedLimit&&
        getEffectivePolicy(this.store).defaultDiscountPercent===policy.defaultDiscountPercent&&
        recordBuyerHandoff({store:this.store,notifications:this.notifications,conversation,listing:currentListing,title:product.title,
          priceCents:handoffPrice,formatPrice:formatBRL})){
        return {duplicated:false,conversation,message:recorded.message,reply:null,handoff:true};
      }
      const offerEscalated=offerAssessment?.decision==='escalate_human';
      const saleSignal=suspected?null:this.saleSignals?.observeBuyer({conversation,text:buyerText,offeredCents,suppressPrompt:offerEscalated});
      if(saleSignal?.state==='confirmed')return {duplicated:false,conversation,message:recorded.message,reply:null,reason:'Produto vendido.'};
      let approval=null;
      if(requiresApproval&&(offerEscalated||saleSignal?.state!=='RESERVED')){
        const summary=buyerName+' ofereceu '+formatBRL(offeredCents)+' no '+product.title+' ('+platform+')';
        approval=this._createApproval({type:offeredCents>=product.priceCents?'closing':'discount',productId:product.id,conversationId:conversation.id,listingId,summary,payload:{offeredCents,buyerName,platform,sourceMessageId:messageExternalId,reason:offerAssessment.reason??'Comprador propôs fechar'}});
        const notice='Nova proposta: '+summary+'. Para aprovar, responda "Pode aceitar proposta #'+approval.id.slice(0,8)+'". Aprovar não confirma a venda.';
        if(this.notifications)this.notifications.enqueue(notice,'approval:'+approval.id);else directNotice=notice;
      }
      const missing=!confirmedReply&&!offeredCents&&!suspected?missingBuyerFact(buyerText,product):null;
      if(missing)registerFactQuestion(this.store,{productId,missing,conversation,sourceMessageId:messageExternalId,notifications:this.notifications,enqueueReply});
      if(guarded?.fallback)this.store.audit('reply.guard_fallback',{platform,conversationId:conversation.id,reason:guarded.reason});
      const replyRecord=reply?this._recordMessage({conversationId:conversation.id,externalId:'out:'+messageExternalId,direction:'outbound',sender:'Desapega',body:reply,status:'suggested'}):null;
      let replyJob=null;
      if(enqueueReply&&!approval&&reply&&!suspected){
        replyJob=this.store.addJob({productId,platform,kind:'reply-buyer',idempotencyKey:'auto-reply:'+conversation.id+':'+messageExternalId,payload:{conversationId:conversation.id,body:reply,sourceMessageId:messageExternalId,messageId:replyRecord?.message?.id,automatic:true,...(knownFact&&confirmedReply?{factKey:factName,factRevision:knownFact.revision}:{}),...(negotiationQuoteCents===undefined?{}:{negotiationQuoteCents})}});
      }
      return {duplicated:false,blockedInjection:suspected,conversation,message:recorded.message,reply,replyMessage:replyRecord?.message??null,offeredCents,offerAssessment,approval,replyJob};
    });
    if(directNotice&&this.whatsapp?.status==='connected'){
      const target=this.whatsapp.dedicatedMode===false?this.whatsapp.connectedPhone:this.whatsapp.authorizedSellerPhone;
      if(target)await this.whatsapp.sendMessage(target,directNotice).catch(()=>{});
    }
    return result;
  }

  /**
   * Atualiza disponibilidade pós-venda em todas as plataformas quando um produto é vendido.
   */
  markProductSold(productId,options={}) {return confirmProductSale(this.store,productId,options);}
}
