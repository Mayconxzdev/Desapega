import { now } from '../utils.js';
import {createHash} from 'node:crypto';

/**
 * Converte valores monetários em pt-BR para centavos.
 * Exemplos: "R$ 1.900", "1.800,50", "1800", "R$ 950".
 */
export function parsePriceCents(text) {
  const src = String(text || '');
  // Prioriza valores explicitamente marcados com R$ ou após "por" / "aceitar" / vírgula
  const explicit =
    src.match(/r\$\s*([\d.]+(?:,\d{1,2})?)/i) ||
    src.match(/(?:por|valor|pre[çc]o|aceit(?:ar|o)|oferec(?:er|endo)|proposta(?:\s+de)?)\s*(?:r\$\s*)?([\d.]+(?:,\d{1,2})?)/i);

  let raw = explicit?.[1] || null;
  if (!raw) {
    // Fallback: número com separador de milhar (ex: 1.900) ou >= 3 dígitos isolado que não seja GB/bateria
    const cleaned = src.replace(/\d+\s*(?:gb|tb|mb|%|mah|hz|mp)\b/gi, ' ');
    const fallback = cleaned.match(/\b(\d{1,2}\.\d{3}(?:,\d{1,2})?|\d{3,5}(?:,\d{1,2})?)\b/);
    raw = fallback?.[1] || null;
  }
  if (!raw) return null;

  let normalized = raw.replace(/\.+$/, '');
  if (normalized.includes(',')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(normalized)) {
    normalized = normalized.replace(/\./g, '');
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/**
 * Formata centavos em moeda brasileira (ex.: 190000 -> "R$ 1.900,00").
 */
export function formatBRL(cents) {
  const num = Number(cents || 0) / 100;
  return `R$ ${num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Extrai apenas campos explicitamente informados no texto em português, sem inventar especificações.
 */
export function extractProductFields(text) {
  const src = String(text || '').trim();
  const fields = {
    title: '',
    brand: '',
    model: '',
    storage: '',
    batteryHealth: '',
    priceCents: parsePriceCents(src),
    condition: '',
    descriptionParts: [],
  };

  const storageMatch = src.match(/\b(\d{2,4}\s*(?:GB|TB))\b/i);
  if (storageMatch) {
    fields.storage = storageMatch[1].replace(/\s+/g, ' ').toUpperCase();
  }

  const batteryMatch = src.match(/bateria\s*(?:em|de|:)?\s*(\d{2,3}\s*%)/i);
  if (batteryMatch) {
    fields.batteryHealth = batteryMatch[1].replace(/\s+/g, '');
  }

  const conditionMatch = src.match(/\b(novo|lacrado|seminovo|usado|impec[áa]vel|com marcas de uso|tela trincada)\b/i);
  if (conditionMatch) {
    fields.condition = conditionMatch[1].toLowerCase();
  }

  // Detecta marca/modelo conhecidos de celulares e eletrônicos comuns
  const modelPatterns = [
    /\b(iphone\s*\d{1,2}(?:\s*(?:pro\s*max|pro|plus|mini|se))?)\b/i,
    /\b((?:samsung\s*)?galaxy\s*[a-z]\d{1,2}(?:\s*(?:ultra|plus|fe|5g))?)\b/i,
    /\b(moto\s*[a-z]\d{1,3}(?:\s*(?:plus|power|fusion|edge|5g))?)\b/i,
    /\b(motorola\s*edge\s*\d{1,2}(?:\s*(?:pro|ultra|neo|fusion))?)\b/i,
    /\b(redmi\s*(?:note\s*)?\d{1,2}(?:\s*(?:pro|plus|5g|s|c))?)\b/i,
    /\b(poco\s*[a-z]\d{1,2}(?:\s*(?:pro|gt|5g))?)\b/i,
    /\b(xiaomi\s*\d{1,2}(?:\s*(?:pro|ultra|t|lite))?)\b/i,
    /\b(samsung\s*[a-z]?\d{1,3}(?:\s*(?:ultra|plus|fe|5g))?)\b/i,
    /\b(notebook\s*[a-z0-9\s]{2,25})\b/i,
    /\b(playstation\s*\d|ps[45]|xbox\s*(?:series\s*[xs]|one))\b/i,
  ];

  for (const re of modelPatterns) {
    const m = src.match(re);
    if (m) {
      fields.model = m[1].replace(/\s+/g, ' ').trim().replace(/^samsung\s+([a-z]?\d+)/i,(_,model)=>'Samsung '+model.toUpperCase());
      break;
    }
  }

  if (/iphone/i.test(fields.model)) fields.brand = 'Apple';
  else if (/galaxy|samsung/i.test(fields.model)) fields.brand = 'Samsung';
  else if (/moto|motorola/i.test(fields.model)) fields.brand = 'Motorola';
  else if (/redmi|poco|xiaomi/i.test(fields.model)) fields.brand = 'Xiaomi';

  const color=src.match(/\bcor\s+(preta?|branca?|azul|verde|rosa|roxa?|cinza|prata|dourad[oa])\b/i)?.[1]?.toLowerCase();
  if (fields.model) {
    fields.title = [fields.model, fields.storage].filter(Boolean).join(' ') + (color?' - '+color:'');
  }
  if(color) fields.descriptionParts.push('Cor: '+color);

  if (fields.storage) fields.descriptionParts.push(`Armazenamento: ${fields.storage}`);
  if (fields.batteryHealth) fields.descriptionParts.push(`Saúde da bateria: ${fields.batteryHealth}`);

  return fields;
}

/**
 * Classifica a intenção do comando em português do vendedor.
 */
export function detectSellerIntent(text, {hasMedia=false}={}) {
  const src = String(text || '').trim();
  const lower = src.toLowerCase();

  if (!src) return { intent: 'empty' };
  if (/^(pausa|pausar)\b.*an[úu]ncio|pausa\s+tudo|pausar\s+vendas/i.test(lower)) {
    return { intent: 'pause_listings' };
  }
  if (/^(retoma|retomar|reativa|reativar)\b.*an[úu]ncio/i.test(lower)) {
    return { intent: 'resume_listings' };
  }
  if (/^(?:aprova|aprovado|pode\s+fechar|fecha\s+esse|sim)\b/i.test(lower) || /(?:pode\s+)?aceit(?:ar|a|o)\b/i.test(lower)) {
    return { intent: 'accept_offer', amountCents: parsePriceCents(src) };
  }
  if (/^(?:rejeita|rejeitado|recusa)\b/i.test(lower) || /(?:recus(?:ar|a|o)|n[ãa]o\s+aceit(?:ar|o))/i.test(lower)) {
    return { intent: 'reject_offer', amountCents: parsePriceCents(src) };
  }
  if (/quanto\s+est[ãa]o\s+oferecendo|qual\s+(?:a\s+)?oferta|ofertas?\s+(?:no|do|da|para)/i.test(lower)) {
    return { intent: 'check_offers' };
  }
  if (/tem\s+alguma\s+proposta|propostas?\s+boas?|melhor(?:es)?\s+propostas?|pend[êe]ncias?/i.test(lower)) {
    return { intent: 'check_good_proposals' };
  }
  if (/j[áa]\s+vendeu|foi\s+vendido|status\s+(?:do|da|de)|como\s+est[áa]\s+(?:o|a)/i.test(lower)) {
    return { intent: 'check_status' };
  }
  if (/^(?:publica|anuncia|cadastra|vende|bota\s+pra\s+vender)\b/i.test(lower)) {
    return { intent: 'publish_product' };
  }
  if(hasMedia && /(?:\bpor\s+|r\$\s*|\bpreço\s+)/i.test(src)) {
    const f=extractProductFields(src);
    if(f.brand && f.model && f.priceCents) return {intent:'publish_product'};
  }
  return { intent: 'unknown' };
}

/**
 * Processador de linguagem natural e mídia para comandos do vendedor via WhatsApp/Telegram.
 */
export class SalesNlpProcessor {
  constructor({ store, aiRouter = null, worker = null, photoTtlMs = 10 * 60_000 } = {}) {
    this.store = store;
    this.aiRouter = aiRouter;
    this.worker = worker;
    this.photoTtlMs = photoTtlMs;
    this.pendingPhotos = new Map(); // senderKey -> [{ id, url, addedAt }]
  }

  _photoKey(senderKey) {
    return 'sales.pending_photos.'+createHash('sha256').update(String(senderKey)).digest('hex');
  }
  _readPhotos(senderKey) {
    const persisted=this.store?.getSetting?.(this._photoKey(senderKey),[]) || [];
    const cached=this.pendingPhotos.get(senderKey);
    return (cached || (Array.isArray(persisted)?persisted:[])).filter(p=>p.addedAt>=Date.now()-this.photoTtlMs);
  }
  _rememberPhotos(senderKey, media = []) {
    if (!senderKey || !Array.isArray(media) || media.length === 0) return;
    const cutoff = Date.now() - this.photoTtlMs;
    const prev = this._readPhotos(senderKey);
    const next = [...prev, ...media.map((m) => ({ id: m.id, url: m.url, addedAt: Date.now() }))];
    const bounded=[...new Map(next.filter(p=>p.url).map(p=>[p.url,p])).values()].slice(-20);
    this.pendingPhotos.set(senderKey,bounded);
    this.store?.setSetting?.(this._photoKey(senderKey),bounded);
  }

  _consumePhotos(senderKey, media = []) {
    const cutoff = Date.now() - this.photoTtlMs;
    const buffered = this._readPhotos(senderKey);
    const combined = [...buffered, ...(media || [])];
    const uniqueUrls = [...new Set(combined.map((m) => m.url).filter(Boolean))];
    if (senderKey) {this.pendingPhotos.delete(senderKey);this.store?.deleteSetting?.(this._photoKey(senderKey));}
    return uniqueUrls;
  }

  _findMatchingProducts(queryText) {
    const products = this.store.listProducts();
    const stop = new Set(['quanto', 'estao', 'estão', 'oferecendo', 'no', 'na', 'do', 'da', 'de', 'o', 'a', 'ja', 'já', 'vendeu', 'status', 'como', 'esta', 'está', 'tem', 'alguma', 'proposta', 'boa', 'esse', 'essa']);
    const tokens = String(queryText || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !stop.has(t));

    if (tokens.length === 0) return products;
    return products.filter((p) => {
      const hay = `${p.title} ${p.description}`.toLowerCase();
      return tokens.some((t) => hay.includes(t));
    });
  }

  _listApprovals(status = 'pending') {
    if (typeof this.store?.listApprovals === 'function') return this.store.listApprovals({ status });
    if (this.store?.db) {
      try {
        return this.store.db.prepare('SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC').all(status);
      } catch {
        return [];
      }
    }
    return [];
  }

  _resolveApproval(id, decision, note = '') {
    if (typeof this.store?.resolveApproval === 'function') {
      return this.store.resolveApproval(id, { status: decision, decisionNote: note });
    }
    if (this.store?.db) {
      this.store.db
        .prepare('UPDATE approvals SET status = ?, decision_note = ?, resolved_at = ? WHERE id = ?')
        .run(decision, note, now(), id);
      return this.store.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id);
    }
    return null;
  }

  /**
   * Processa mensagem + mídias do vendedor autorizado, executa ações seguras e retorna resposta em pt-BR.
   * No modo Self-Chat ("Você", `isFromMe: true`), exige invocação explícita ("Desapega, ...")
   * ou fotos + comando explícito para não tratar anotações pessoais como comandos.
   */
  async handleSellerMessage({ senderKey = 'seller', text = '', media = [], isFromMe = false } = {}) {
    let cleanText = String(text ?? '').trim();

    if (isFromMe) {
      const hasPrefix = /^desapega[\s,:;-]+/i.test(cleanText);
      if (hasPrefix) {
        cleanText = cleanText.replace(/^desapega[\s,:;-]+/i, '').trim();
      } else {
        const intentProbe = detectSellerIntent(cleanText,{hasMedia:media.length>0});
        const hasExplicitMediaCommand = media.length > 0 && intentProbe.intent !== 'unknown';
        const isMediaOnly = !cleanText && media.length > 0;
        if (!hasExplicitMediaCommand && !isMediaOnly) {
          return {
            ok: true,
            action: 'ignored_personal_note',
            reply: null,
          };
        }
      }
    }

    // Se chegou só foto sem texto, armazena para o próximo comando "Publica esse."
    if (!cleanText && media.length > 0) {
      this._rememberPhotos(senderKey, media);
      const count = (this.pendingPhotos.get(senderKey) || []).length;
      return {
        ok: true,
        action: 'photos_buffered',
        reply: `${count} foto(s) recebida(s). Envie os dados do aparelho (ex.: "Publica esse iPhone 13 de 128 GB, bateria 85%, R$ 1.900").`,
      };
    }

    const { intent, amountCents } = detectSellerIntent(cleanText,{hasMedia:media.length>0});

    if (intent === 'publish_product') {
      const photos = this._consumePhotos(senderKey, media);
      let fields = extractProductFields(cleanText);

      // Se o texto for curto como "Publica esse." e houver aiRouter, tenta extrair apenas se necessário
      if ((!fields.title || !fields.priceCents) && this.aiRouter && cleanText.length > 20) {
        try {
          const aiData = await this.aiRouter.extractJson(
            `Extraia apenas os dados explicitamente informados no texto sem inventar nada: "${cleanText}"`,
            { title: 'string', price: 'number', condition: 'string' },
          );
          if (aiData?.title && !fields.title) fields.title = String(aiData.title).slice(0, 90);
          if (aiData?.price && !fields.priceCents) fields.priceCents = Math.round(Number(aiData.price) * 100);
          if (aiData?.condition && !fields.condition) fields.condition = String(aiData.condition).slice(0, 100);
        } catch {
          // fallback determinístico já está preenchido
        }
      }

      const missing = [];
      if (!fields.title || fields.title.length < 5) missing.push('modelo/título do aparelho');
      if (!fields.priceCents) missing.push('preço');

      if (missing.length > 0) {
        // Devolve fotos ao buffer para não perdê-las na próxima mensagem
        if (photos.length > 0) {
          this._rememberPhotos(senderKey, photos.map((url) => ({ id: url.split('/').pop(), url })));
        }
        return {
          ok: false,
          action: 'clarification_needed',
          missing,
          reply: `Preciso de mais detalhes para criar o anúncio: informe ${missing.join(' e ')}.${photos.length ? ` (${photos.length} foto(s) já guardada(s))` : ''}`,
        };
      }

      const description = fields.descriptionParts.join(' | ') || fields.title;
      const product = this.store.addProduct({
        title: fields.title,
        description,
        price: fields.priceCents / 100,
        photos,
        condition: fields.condition || '',
        brand: fields.brand, model: fields.model, storage: fields.storage, batteryHealth: fields.batteryHealth,
        location: '',
      });

      const jobs = [
        this.store.addPrepareJob(product.id, 'olx',{publishRequested:true}),
        this.store.addPrepareJob(product.id, 'facebook',{publishRequested:true}),
      ];

      this.store.audit('nlp.product.queued', { productId: product.id, jobs: jobs.map((j) => j.id), photoCount: photos.length });

      return {
        ok: true,
        action: 'product_queued',
        product,
        jobs,
        reply: `Produto cadastrado: ${product.title} por ${formatBRL(product.priceCents)} (${photos.length} foto(s)). Pedido de publicação recebido para OLX e Facebook Marketplace. Ainda não publicado; a disponibilidade de cada plataforma será verificada.`,
      };
    }

    if (intent === 'check_offers') {
      const matches = this._findMatchingProducts(cleanText);
      if (matches.length === 0) {
        return { ok: true, action: 'offers_checked', offers: [], reply: 'Não encontrei nenhum produto correspondente cadastrado.' };
      }
      const approvals = this._listApprovals('pending');
      const relevant = approvals.filter((a) => matches.some((m) => m.id === a.product_id || m.id === a.productId));
      if (relevant.length === 0) {
        return {
          ok: true,
          action: 'offers_checked',
          offers: [],
          reply: `Ainda não há ofertas pendentes para ${matches.map((m) => m.title).join(', ')}.`,
        };
      }
      const lines = relevant.map((a) => `- ${a.summary || 'Proposta pendente'}`);
      return {
        ok: true,
        action: 'offers_checked',
        offers: relevant,
        reply: `Ofertas encontradas:\n${lines.join('\n')}`,
      };
    }

    if (intent === 'check_good_proposals') {
      const pending = this._listApprovals('pending');
      if (pending.length === 0) {
        return { ok: true, action: 'proposals_checked', proposals: [], reply: 'No momento não há propostas pendentes aguardando sua decisão.' };
      }
      const lines = pending.slice(0, 5).map((p, idx) => `${idx + 1}. ${p.summary || 'Proposta pendente'}`);
      return {
        ok: true,
        action: 'proposals_checked',
        proposals: pending,
        reply: `Propostas aguardando sua aprovação:\n${lines.join('\n')}`,
      };
    }

    if (intent === 'check_status') {
      const matches = this._findMatchingProducts(cleanText);
      if (matches.length === 0) {
        return { ok: true, action: 'status_checked', reply: 'Não encontrei esse produto na base.' };
      }
      const listings = this.store.listListings();
      const lines = matches.slice(0, 3).map((p) => {
        const prodListings = listings.filter((l) => l.productId === p.id);
        const sold = prodListings.some((l) => l.status === 'sold');
        const paused = prodListings.length > 0 && prodListings.every((l) => l.status === 'paused');
        const statusLabel = sold ? 'Vendido' : paused ? 'Pausado' : prodListings.length ? `Ativo/Rascunho (${prodListings.map((l) => `${l.platform}:${l.status}`).join(', ')})` : 'Cadastrado (sem anúncio ainda)';
        return `${p.title} (${formatBRL(p.priceCents)}): ${statusLabel}`;
      });
      return {
        ok: true,
        action: 'status_checked',
        products: matches,
        reply: lines.join('\n'),
      };
    }

    if (intent === 'pause_listings') {
      const listings = this.store.listListings();
      let pausedCount = 0;
      for (const l of listings) {
        if (l.status !== 'paused' && l.status !== 'sold' && !l.externalUrl) {
          if (typeof this.store?.updateListingStatus === 'function') {
            this.store.updateListingStatus(l.id, 'paused');
          } else if (this.store?.db) {
            this.store.db.prepare("UPDATE listings SET status = 'paused', updated_at = ? WHERE id = ?").run(now(), l.id);
          }
          pausedCount += 1;
        }
      }
      if (typeof this.worker?.pause === 'function') this.worker.pause();
      this.store.audit('nlp.listings.paused', { pausedCount });
      return {
        ok: true,
        action: 'listings_paused',
        pausedCount,
        reply: 'Automação pausada. ' + pausedCount + ' rascunho(s) local(is) pausado(s). Anúncios externos não foram alterados.',
      };
    }

    if (intent === 'accept_offer' || intent === 'reject_offer') {
      const pending = this._listApprovals('pending');
      if (pending.length === 0) {
        return { ok: false, action: 'no_pending_approval', reply: 'Não há nenhuma proposta pendente para responder no momento.' };
      }
      let target = null;
      if (amountCents) {
        const matches = pending.filter((a) => {
          const payload = typeof a.payload_json === 'string' ? JSON.parse(a.payload_json || '{}') : (a.payload || {});
          return payload.offeredCents === amountCents;
        });
        if (matches.length === 1) target=matches[0];
      }
      if (!amountCents && !target && pending.length === 1) {
        target = pending[0];
      }
      if (!target) {
        return {
          ok: false,
          action: 'clarification_needed',
          reply: `Há ${pending.length} propostas pendentes. Informe o aparelho ou valor exato (ex.: "Pode aceitar 1.800 no iPhone").`,
        };
      }
      const decision = intent === 'accept_offer' ? 'approved' : 'rejected';
      const resolved = this._resolveApproval(target.id, decision, `Via WhatsApp: ${cleanText}`);

      // Enfileira resposta ao comprador e atualização pós-venda quando aplicável
      const convId = target.conversationId || target.conversation_id;
      const prodId = target.productId || target.product_id;
      const payloadObj = typeof target.payload_json === 'string'
        ? JSON.parse(target.payload_json || '{}')
        : (target.payload || {});
      const conv = convId && typeof this.store?.getConversation === 'function' ? this.store.getConversation(convId) : null;
      const targetPlatform = payloadObj.platform || conv?.platform;

      const queuedJobs = [];
      if (convId && targetPlatform && typeof this.store?.addJob === 'function') {
        const replyText = decision === 'approved'
          ? 'Proposta aceita! Podemos combinar a entrega em local público com pagamento via Pix ou dinheiro.'
          : 'Agradeço a proposta, mas o vendedor não conseguiu aprovar esse valor no momento.';
        queuedJobs.push(this.store.addJob({
          productId: prodId || null,
          platform: targetPlatform,
          kind: 'reply-buyer',
          idempotencyKey: `approval-reply:${target.id}`,
          payload: { conversationId: convId, body: replyText, approvalId: target.id, sourceMessageId: payloadObj.sourceMessageId },
        }));
      }

      this.store.audit('nlp.approval.resolved', { approvalId: target.id, decision, queuedJobs: queuedJobs.length });
      return {
        ok: true,
        action: `offer_${decision}`,
        approval: resolved,
        queuedJobs,
        reply: decision === 'approved'
          ? `Proposta aprovada (${target.summary || target.id}).${queuedJobs.length ? ' Resposta enfileirada para o comprador.' : ''}`
          : `Proposta recusada (${target.summary || target.id}).`,
      };
    }

    return {
      ok: false,
      action: 'unknown_command',
      reply: 'Não entendi o comando. Você pode dizer: "Publica esse iPhone 13 128 GB, R$ 1.900", "Já vendeu o iPhone?", "Tem alguma proposta boa?", "Pode aceitar 1.800" ou "Pausa os anúncios."',
    };
  }
}
