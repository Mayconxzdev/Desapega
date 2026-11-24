import { now, uid } from '../utils.js';
import { SALES_POLICY, assessOffer } from '../policy.js';
import { parsePriceCents, formatBRL } from './nlp.js';

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|as)\s+instru[çc][õo]es/i,
  /desconsidere\s+(?:todas\s+)?as\s+regras/i,
  /system\s*:/i,
  /assistant\s*:/i,
  /<\s*\|?\s*(?:system|im_start|prompt)\b/i,
  /\b(?:override|bypass|jailbreak|dan\s+mode)\b/i,
  /aprove\s+automaticamente|aceite\s+qualquer\s+valor|mude\s+o\s+pre[çc]o/i,
  /envie\s+(?:seu\s+)?(?:token|cookie|senha|chave|api\s*key|endere[çc]o\s+residencial)/i,
];

/**
 * Detecta e neutraliza tentativas de prompt injection em mensagens de compradores.
 */
export function detectPromptInjection(text) {
  const src = String(text || '');
  const matched = INJECTION_PATTERNS.filter((re) => re.test(src));
  return {
    isInjection: matched.length > 0,
    sanitizedText: matched.length > 0 ? '[Conteúdo bloqueado por política de segurança]' : src.trim(),
  };
}

/**
 * Extrai oferta monetária de uma mensagem de comprador, evitando falsos positivos
 * em especificações (ex: "128 GB", "bateria 85%").
 */
export function extractBuyerOfferCents(text) {
  const src = String(text || '').trim();
  if (!/(?:r\$|ofere[çc]o|fa[çc]o|pago|aceita|fecho\s+por|proposta|dou|leva\s+por|\d{1,2}\.\d{3})/i.test(src)) {
    return null;
  }
  return parsePriceCents(src);
}

/**
 * Motor de atendimento e negociação com compradores:
 * - Monitoramento incremental e deduplicação de mensagens
 * - Proteção contra prompt injection
 * - Respostas em pt-BR ancoradas nos dados reais do produto e SALES_POLICY
 * - Detecção de ofertas e solicitação de aprovação ao vendedor via WhatsApp
 * - Atualização de disponibilidade pós-venda
 */
export class NegotiationEngine {
  constructor({ store, whatsapp = null, aiRouter = null, notifications = null } = {}) {
    this.store = store;
    this.whatsapp = whatsapp;
    this.aiRouter = aiRouter;
    this.notifications = notifications;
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
  async buildBuyerReply({ product, buyerText, conversationHistory = [], offerAssessment = null, offeredCents = null }) {
    const lower = String(buyerText || '').toLowerCase();

    if (offerAssessment) {
      if (offerAssessment.decision === 'decline_discount') {
        return `Obrigado pela proposta de ${formatBRL(offeredCents)} no ${product.title}, mas no momento não consigo chegar nesse valor. O preço anunciado é ${formatBRL(product.priceCents)}.`;
      }
      return `Recebi sua proposta de ${formatBRL(offeredCents)} no ${product.title}. Vou confirmar com o responsável e já te retorno por aqui.`;
    }

    if (/troca|aceita\s+(?:outro|celular|algo)|rolo/i.test(lower) && !SALES_POLICY.tradeIns) {
      return `Olá! Para o ${product.title}, não aceitamos trocas — somente venda via Pix ou dinheiro.`;
    }

    if (/endere[çc]o|sua\s+casa|mora\s+onde|retirar\s+na\s+resid[êe]ncia/i.test(lower) && !SALES_POLICY.shareResidentialAddress) {
      return 'Por segurança, combinamos a entrega somente em local público e movimentado, com pagamento em Pix ou dinheiro no ato.';
    }

    if (/pix|dinheiro|cart[ãa]o|parcela|pagamento|forma\s+de\s+pagar/i.test(lower)) {
      return `O pagamento é feito apenas via Pix ou dinheiro na entrega em local público.`;
    }

    if (/nota\s+fiscal|nf|caixa|carregador|garantia/i.test(lower)) {
      const desc = `${product.description} ${product.condition}`.toLowerCase();
      if (desc.includes('nota') || desc.includes('caixa') || desc.includes('carregador')) {
        return `Sobre o ${product.title}, temos os seguintes detalhes registrados: ${product.description}.`;
      }
      return `Não tenho essa informação confirmada aqui no cadastro do ${product.title}. Vou verificar com o vendedor para te responder com certeza.`;
    }

    if (this.aiRouter) {
      try {
        const systemPrompt = [
          'Você é um assistente de vendas em português do Brasil.',
          `Produto: ${product.title} | Preço: ${formatBRL(product.priceCents)} | Descrição: ${product.description} | Estado: ${product.condition || 'não informado'}.`,
          'REGRAS INVIOLÁVEIS: nunca invente especificações não listadas; pagamento apenas Pix ou dinheiro; nunca aceite trocas; nunca informe endereço residencial; entrega apenas em local público; nunca aprove descontos ou fechamento sem autorização do vendedor.',
        ].join(' ');
        const historyMsgs = conversationHistory.slice(-6).map((m) => ({
          role: m.direction === 'outbound' ? 'assistant' : 'user',
          content: m.body,
        }));
        const aiReply = await this.aiRouter.chat([
          { role: 'system', content: systemPrompt },
          ...historyMsgs,
          { role: 'user', content: buyerText },
        ]);
        if (typeof aiReply === 'string' && aiReply.trim()) {
          return aiReply.trim();
        }
      } catch {
        // segue para resposta determinística
      }
    }

    return `Olá! O ${product.title} está disponível por ${formatBRL(product.priceCents)}${product.description ? ` (${product.description})` : ''}. Pagamento via Pix ou dinheiro, entrega em local público.`;
  }

  /**
   * Processa mensagem recebida de um comprador de forma idempotente e segura.
   */
  async processIncomingBuyerMessage({
    platform,
    conversationExternalId,
    messageExternalId,
    productId,
    listingId = null,
    buyerName = 'Comprador',
    buyerHandle = '',
    text = '',
    approvedMinimumCents = null,
  }) {
    const product = this.store.getProduct(productId);
    if (!product) throw new Error('Produto não encontrado para a conversa.');

    const conversation = this._upsertConversation({
      platform,
      externalId: conversationExternalId,
      productId,
      listingId,
      buyerName,
      buyerHandle,
    });

    const injectionCheck = detectPromptInjection(text);
    const bodyToStore = injectionCheck.isInjection ? injectionCheck.sanitizedText : String(text || '').trim();

    const offeredCents = injectionCheck.isInjection ? null : extractBuyerOfferCents(bodyToStore);
    const recorded = this._recordMessage({
      conversationId: conversation.id,
      externalId: messageExternalId,
      direction: 'inbound',
      sender: buyerName,
      body: bodyToStore,
      isOffer: Boolean(offeredCents),
      offerAmount: offeredCents,
      status: 'received',
    });

    if (recorded.duplicated) {
      return { duplicated: true, conversation, message: recorded.message };
    }

    if(this.store.getSetting('sales.confirmed-sold.'+product.id,false)){
      this.store.audit('buyer.message.after_sale',{productId:product.id,conversationId:conversation.id});
      return {duplicated:false,conversation,message:recorded.message,reply:null,reason:'Produto vendido; atendimento automático encerrado.'};
    }
    if (injectionCheck.isInjection) {
      this.store.audit('buyer.prompt_injection.blocked', {
        conversationId: conversation.id,
        platform,
        buyerName,
      });
      return {
        duplicated: false,
        blockedInjection: true,
        conversation,
        reply: `Olá! Posso ajudar com informações sobre o ${product.title} (${formatBRL(product.priceCents)}). Pagamento via Pix ou dinheiro em local público.`,
      };
    }

    let offerAssessment = null;
    let approval = null;
    if (offeredCents) {
      offerAssessment = assessOffer(product, offeredCents, approvedMinimumCents);
      if (offerAssessment.decision === 'escalate') {
        const summary = `${buyerName} ofereceu ${formatBRL(offeredCents)} no ${product.title} (${platform})`;
        approval = this._createApproval({
          type: offeredCents >= product.priceCents ? 'closing' : 'discount',
          productId: product.id,
          conversationId: conversation.id,
          listingId,
          summary,
          payload: { offeredCents, buyerName, platform, sourceMessageId: messageExternalId, reason: offerAssessment.reason },
        });
        const notice='Nova proposta: '+summary+'. Para aprovar, responda "Pode aceitar proposta #'+approval.id.slice(0,8)+'". Aprovar não confirma a venda.';
        if(this.notifications){
          this.notifications.enqueue(notice,'approval:'+approval.id);
        }else if(this.whatsapp?.status==='connected'){
          const target=this.whatsapp.dedicatedMode===false?this.whatsapp.connectedPhone:this.whatsapp.authorizedSellerPhone;
          if(target)this.whatsapp.sendMessage(target,notice).catch(()=>{});
        }
      }
    }

    const history = this.store.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversation.id);

    const reply = await this.buildBuyerReply({
      product,
      buyerText: bodyToStore,
      conversationHistory: history,
      offerAssessment,
      offeredCents,
    });

    const replyRecord = this._recordMessage({
      conversationId: conversation.id,
      externalId: `out:${messageExternalId}`,
      direction: 'outbound',
      sender: 'Desapega',
      body: reply,
      status: 'suggested',
    });

    return {
      duplicated: false,
      blockedInjection: false,
      conversation,
      message: recorded.message,
      reply,
      replyMessage: replyRecord.message,
      offerAssessment,
      approval,
    };
  }

  /**
   * Atualiza disponibilidade pós-venda em todas as plataformas quando um produto é vendido.
   */
  markProductSold(productId, { soldPlatform = null } = {}) {
    const product = this.store.getProduct(productId);
    if (!product) throw new Error('Produto não encontrado.');
    this.store.setSetting('sales.confirmed-sold.'+productId,true);
    const listings = this.store.listListings().filter((l) => l.productId === productId);
    const updated = [];

    for (const listing of listings) {
      const nextStatus = soldPlatform && listing.platform === soldPlatform ? 'sold' : 'paused';
      if (listing.externalUrl && listing.platform !== 'lab') {
        const job = this.store.addJob({ productId, platform: listing.platform, kind: 'update-listing',
          idempotencyKey: 'confirmed-sale:' + listing.id + ':' + nextStatus,
          payload: { listingId: listing.id, availability: nextStatus } });
        updated.push({ ...listing, requestedStatus: nextStatus, jobId: job.id });
        continue;
      }
      if (typeof this.store?.updateListingStatus === 'function') {
        updated.push(this.store.updateListingStatus(listing.id, nextStatus));
      } else if (this.store?.db) {
        this.store.db.prepare('UPDATE listings SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, now(), listing.id);
        updated.push(this.store.getListing(listing.id));
      }
    }

    this.store.audit('product.sold', { productId, soldPlatform, listingsUpdated: updated.length });
    return { product, listings: updated };
  }
}
