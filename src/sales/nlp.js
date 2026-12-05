import { now } from '../utils.js';
import {createHash} from 'node:crypto';
import {decideOffer,matchOffer} from './approval-runtime.js';
import {withSellerReceipt,readIntake,writeIntake,clearIntake,mergeIntake,sellerPrice,sellerDecisionAmount,splitPrivateLimit} from './seller-intake.js';
import {confirmProductSale,requestAvailability,availabilityIntent,setPublicationHold,isPublicationHeld} from './inventory-runtime.js';
import {requestProductPrice} from './edit-requests.js';
import {parseFactAnswer,resolveFactAnswer} from './fact-runtime.js';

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
  const src = splitPrivateLimit(text).publicText.trim();
  const fields = {
    title: '',
    brand: '',
    model: '',
    storage: '',
    batteryHealth: '',
    priceCents: parsePriceCents(src),
    condition: '',
    category: '',
    descriptionParts: [],
  };

  const categories=[...new Set([...src.matchAll(/(?:^|[,;\n.]\s*)categoria\s*:\s*([\p{L}\p{M}][\p{L}\p{M} /&-]{0,119})(?=$|[,;\n.!])/giu)].map(m=>m[1].trim()))];
  if(categories.length===1)fields.category=categories[0];
  const storageMatch = src.match(/\b(\d{2,4}\s*(?:GB|TB))\b/i);
  if (storageMatch) {
    fields.storage = storageMatch[1].replace(/\s+/g, ' ').toUpperCase();
  }

  const batteryMatch = src.match(/bateria\s*(?:em|de|:)?\s*(\d{2,3}\s*%)/i);
  if (batteryMatch) {
    fields.batteryHealth = batteryMatch[1].replace(/\s+/g, '');
  }

  const conditionMatch = src.match(/\b(novo|lacrado|seminovo|usado|impec[áa]vel|com marcas de uso|tela trincada|bem conservad[oa]|ótimo estado|bom estado)\b/i);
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
  if (!fields.model) {
    const shortGalaxyS = src.match(/\bs\s?(\d{2})(?:(\+)|\s+(ultra|plus|fe|5g))?(?=$|[\s,;.!?])/i);
    if (shortGalaxyS) {
      const [, generation, plus, variant] = shortGalaxyS;
      fields.model = `Galaxy S${generation}${plus || (variant ? ` ${variant}` : '')}`;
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
  if (/^(?:muda|mudar|altera|alterar|troca|trocar|atualiza|atualizar)\s+(?:o\s+)?pre[çc]o\b/i.test(lower)&&!/\?/.test(lower))return {intent:'edit_price'};
  if (/^(?:vendi|já vendi|confirma(?:r)?\s+(?:a\s+)?venda\s+d[oa])\b/i.test(lower)&&!/\?/.test(lower))return {intent:'confirm_sale'};
  if (/^(pausa|pausar)\b.*an[úu]ncio|pausa\s+tudo|pausar\s+vendas/i.test(lower)) {
    return { intent: 'pause_listings' };
  }
  if (/^(retoma|retomar|reativa|reativar)\b.*an[úu]ncio/i.test(lower)) {
    return { intent: 'resume_listings' };
  }
  if (/^(?:fala\s+que\s+fa[çc]o|diz\s+que\s+fa[çc]o|contraproposta\s+de)\s+(?:R\$\s*)?[\d.,]+(?:\s+(?:na|no)\s+proposta\s+#[a-f0-9-]{8,36})?[.!]?$/i.test(src))return {intent:'counter_offer',counterCents:sellerPrice(src.replace(/^(?:fala\s+que\s+fa[çc]o|diz\s+que\s+fa[çc]o|contraproposta\s+de)\s+/i,'por '))};
  if (/^(?:rejeita|rejeitado|recusa|recusar|n[ãa]o\s+(?:aceit[ao]r?|aprova|fecha)|pode\s+recusar)\b/i.test(lower)) {
    return { intent: 'reject_offer', ...sellerDecisionAmount(src) };
  }
  if (/^(?:aprova|aprovado|pode\s+fechar|fecha\s+esse|pode\s+aceitar|aceito|aceitar|aceita)\b/i.test(lower) && !/\b(?:n[ãa]o|talvez|ser[áa]|se|acho)\b|\?/.test(lower)) {
    return { intent: 'accept_offer', ...sellerDecisionAmount(src) };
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
  if(hasMedia && !/\?|\b(?:talvez|quanto vale|quanto custa|será que|não quero vender)\b/i.test(src) && sellerPrice(src)!==null) {
    const f=extractProductFields(src);
    if(f.brand && f.model) return {intent:'publish_product'};
  }
  return { intent: 'unknown' };
}

/**
 * Processador de linguagem natural e mídia para comandos do vendedor via WhatsApp/Telegram.
 */
export class SalesNlpProcessor {
  constructor({ store, aiRouter = null, worker = null, notifications=null, agents=null, saleSignals=null, ownListings=null, photoTtlMs = 10 * 60_000 } = {}) {
    this.saleSignals=saleSignals;
    this.ownListings=ownListings;
    this.store = store;
    this.agents=agents;
    this.aiRouter = aiRouter;
    this.worker = worker;
    this.notifications=notifications;
    this.photoTtlMs = photoTtlMs;
    this.pendingPhotos = new Map(); // senderKey -> [{ id, url, addedAt }]
  }

  _photoKey(senderKey) {
    return 'sales.pending_photos.'+createHash('sha256').update(String(senderKey)).digest('hex');
  }
  _readPhotos(senderKey) {
    const persisted=this.store?.getSetting?.(this._photoKey(senderKey),[]) || [];
    const cached=this.pendingPhotos.get(senderKey);
    return (this.store?.getSetting?(Array.isArray(persisted)?persisted:[]):cached||[]).filter(p=>p.addedAt>=Date.now()-this.photoTtlMs);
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
  async handleSellerMessage(input={}) {
    return this.agents ? this.agents.run('seller.command',()=>this._handleSellerReceipt(input)) : this._handleSellerReceipt(input);
  }

  _handleSellerReceipt(input={}) {
    const sender=input.senderKey??'seller';
    const ids=Array.isArray(input.messageIds)&&input.messageIds.length?input.messageIds:input.messageId?[String(input.messageId)]:[];
    return withSellerReceipt(this.store,sender,ids,()=>{
      const result=this._handleSellerMessage(input);
      if(result.reply&&this.notifications&&input.replyTarget&&ids.length){
        const key='seller-reply:'+createHash('sha256').update(JSON.stringify([sender,ids])).digest('hex');
        this.notifications.enqueue(result.reply,key,input.replyTarget);result.replyQueued=true;
      }
      return result;
    });
  }

  _handleSellerMessage({ senderKey = 'seller', text = '', media = [], isFromMe = false, replyTarget=null } = {}) {
    let cleanText = String(text ?? '').trim();
    const saleMessage=cleanText.replace(/^desapega[\s,:;-]+/i,'');
    const connectionProbe=cleanText!==saleMessage&&/^testar\s+conex[ãa]o[.!]?$/i.test(saleMessage);
    const saleAnswer=!media.length&&(!isFromMe||saleMessage!==cleanText||/\s#[0-9a-f]{8,36}[.!]?$/i.test(saleMessage))?this.saleSignals?.answer(saleMessage):null;
    if(saleAnswer)return saleAnswer;
    if(!media.length){
      const manualLink=this.ownListings?.answer(cleanText,{replyTarget});
      if(manualLink)return manualLink;
    }
    if(!media.length){const answer=parseFactAnswer(cleanText.replace(/^desapega[\s,:;-]+/i,''));if(answer){const resolved=resolveFactAnswer(this.store,answer);if(resolved)return resolved;}}
    const pending=readIntake(this.store,senderKey,this.photoTtlMs);
    const buffered=this._readPhotos(senderKey);
    const hasPhotos=media.length>0||buffered.length>0||Boolean(pending?.photos?.length);
    const incomingFields=extractProductFields(cleanText);
    const followup=Boolean(pending&&(!cleanText||incomingFields.model||sellerPrice(cleanText,{allowBare:true})!==null));

    if (isFromMe) {
      const hasPrefix = /^desapega[\s,:;-]+/i.test(cleanText);
      if (hasPrefix) {
        cleanText = cleanText.replace(/^desapega[\s,:;-]+/i, '').trim();
      } else {
        const intentProbe = detectSellerIntent(cleanText,{hasMedia:hasPhotos});
        const hasExplicitMediaCommand = (hasPhotos&&intentProbe.intent==='publish_product')||followup;
        const isMediaOnly = !cleanText && media.length > 0;
        const contextualOffer=['accept_offer','reject_offer','counter_offer'].includes(intentProbe.intent)&&this._listApprovals('pending').some(a=>['closing','discount'].includes(a.type))&&(/^(?:aceita|aceito|recusa)[.!]?$/i.test(cleanText)||intentProbe.intent==='counter_offer'||/\bproposta\s+#/i.test(cleanText));
        if (!hasExplicitMediaCommand && !isMediaOnly&&!contextualOffer) {
          return {
            ok: true,
            action: 'ignored_personal_note',
            reply: null,
          };
        }
      }
    }

    if (connectionProbe && !media.length) {
      return { ok: true, action: 'seller_connection_confirmed', reply: 'Recebi sua mensagem! Este canal está pronto. Para vender, envie as fotos e escreva o modelo, o estado e o preço do celular.' };
    }

    if(/^(?:cancela|cancelar|descarta|descartar)\s+(?:o\s+)?(?:rascunho|cadastro|envio)\b/i.test(cleanText)){
      clearIntake(this.store,senderKey);this._consumePhotos(senderKey);return {ok:true,action:'draft_cancelled',reply:'Rascunho de cadastro descartado. Nenhum anúncio foi alterado.'};
    }
    // Se chegou só foto sem texto, armazena para o próximo comando.
    if (!pending && !cleanText && media.length > 0) {
      this._rememberPhotos(senderKey, media);
      const count = this._readPhotos(senderKey).length;
      return {
        ok: true,
        action: 'photos_buffered',
        reply: `${count} foto(s) recebida(s). Envie os dados do aparelho (ex.: "Publica esse iPhone 13 de 128 GB, bateria 85%, R$ 1.900").`,
      };
    }

    const detected=detectSellerIntent(cleanText,{hasMedia:hasPhotos});
    const intent=followup&&(detected.intent==='unknown'||detected.intent==='empty')?'publish_product':detected.intent;
    const amountCents=detected.amountCents;

    if (intent === 'publish_product') {
      const fields=extractProductFields(cleanText);
      if(!fields.title){
        const title=splitPrivateLimit(cleanText).publicText.match(/^(?:publica|anuncia|cadastra|vende)\s+(?:esse\s+|essa\s+)?(.{5,90}?)\s+(?:por\s+|R\$)/i)?.[1]?.trim();
        if(title)fields.title=title;
      }
      const draft=mergeIntake(pending,{text:cleanText,fields,photos:[...buffered,...media].map(m=>m.url).filter(Boolean),allowBare:Boolean(pending)});
      if(draft.invalidLimit)return {ok:false,action:'clarification_needed',reply:'Informe um único limite mínimo válido, menor ou igual ao preço anunciado. Nenhum anúncio foi criado.'};
      if(draft.conflict)return {ok:false,action:'clarification_needed',reply:'Já tenho um aparelho diferente neste rascunho. Envie os dados do mesmo aparelho ou diga "Cancela o rascunho" antes de iniciar outro.'};
      const data=draft.fields,missing=[];
      if(!data.title||data.title.length<5)missing.push('modelo/título do aparelho');
      if(!data.priceCents)missing.push('preço (ex.: R$ 1.900)');
      if(!draft.photos.length)missing.push('fotos');
      if(missing.length){
        writeIntake(this.store,senderKey,draft);
        return {ok:false,action:'clarification_needed',missing,reply:'Para completar o anúncio, envie '+missing.join(' e ')+'.'+(draft.photos.length?' '+draft.photos.length+' foto(s) guardada(s).':'')};
      }
      const product=this.store.addProduct({title:data.title,description:draft.descriptions.join('\n')||data.title,price:data.priceCents/100,photos:draft.photos,condition:data.condition||'',category:data.category,brand:data.brand,model:data.model,storage:data.storage,batteryHealth:data.batteryHealth,minPrice:data.minPriceCents?data.minPriceCents/100:undefined,location:''});
      const jobs=['olx','facebook'].map(platform=>this.store.addPrepareJob(product.id,platform,{publishRequested:true}));
      clearIntake(this.store,senderKey);this._consumePhotos(senderKey);
      this.store.audit('nlp.product.queued',{productId:product.id,jobs:jobs.map(j=>j.id),photoCount:draft.photos.length});
      return {ok:true,action:'product_queued',product,jobs,reply:'Produto cadastrado: '+product.title+' por '+formatBRL(product.priceCents)+' ('+draft.photos.length+' foto(s)). Pedido recebido para OLX e Facebook Marketplace. Ainda não publicado.'};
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
      const lines = relevant.map((a) => `- #${a.id.slice(0,8)} ${a.summary || 'Proposta pendente'}`);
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
      const lines = pending.slice(0, 5).map((p, idx) => `${idx + 1}. #${p.id.slice(0,8)} ${p.summary || 'Proposta pendente'}`);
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
        const sold = this.store.getSetting('sales.confirmed-sold.'+p.id,false)||prodListings.some((l) => l.status === 'sold');
        const paused = prodListings.length > 0 && prodListings.every((l) => l.status === 'paused');
        const statusLabel = sold ? 'Vendido' : paused ? 'Pausado' : prodListings.length ? `Ativo/Rascunho (${prodListings.map((l) => `${l.platform}:${l.status}`).join(', ')})` : 'Cadastrado (sem anúncio ainda)';
        return `#${p.id.slice(0,8)} ${p.title} (${formatBRL(p.priceCents)}): ${statusLabel}`;
      });
      return {
        ok: true,
        action: 'status_checked',
        products: matches,
        reply: lines.join('\n'),
      };
    }

    if(intent==='edit_price'){
      const products=this.store.listProducts().filter(p=>!this.store.getSetting('sales.confirmed-sold.'+p.id,false));
      const ref=cleanText.match(/#([a-f0-9-]{8,36})\b/i)?.[1];const model=extractProductFields(cleanText).model;
      const candidates=products.filter(p=>ref?p.id.startsWith(ref):model?String(p.model||p.title).toLowerCase().includes(model.toLowerCase()):false);
      const amount=sellerPrice(cleanText.replace(/\bpara\s+(?=(?:R\$\s*)?\d)/i,'por '));
      if(candidates.length!==1||!amount)return {ok:false,action:'clarification_needed',reply:'Informe um aparelho único e o novo preço, por exemplo: Muda o preço do iPhone 13 para R$ 1.800.'};
      const outcome=requestProductPrice(this.store,candidates[0].id,amount);
      const pending=outcome.changes.filter(c=>c.job).length;
      return {ok:true,action:'price_change_requested',...outcome,reply:'Novo preço solicitado: '+formatBRL(amount)+'. '+pending+' alteração(ões) externa(s) aguardando confirmação. O preço publicado só muda após verificação.'};
    }
    if(intent==='confirm_sale'){
      const products=this.store.listProducts().filter(p=>!this.store.getSetting('sales.confirmed-sold.'+p.id,false));
      const reference=cleanText.match(/#([a-f0-9-]{8,36})\b/i)?.[1];
      const model=extractProductFields(cleanText).model;
      const matches=products.filter(p=>reference?p.id.startsWith(reference):model?String(p.model||p.title).toLowerCase().includes(model.toLowerCase()):false);
      if(matches.length!==1)return {ok:false,action:'clarification_needed',reply:'Informe qual aparelho foi vendido pelo modelo ou pelo código # do produto. Nenhuma venda foi confirmada.'};
      const platform=/\bna\s+olx\b/i.test(cleanText)?'olx':/\bno\s+(?:facebook|marketplace)\b/i.test(cleanText)?'facebook':null;
      const result=confirmProductSale(this.store,matches[0].id,{soldPlatform:platform});
      if(result?.blocked){const reply=result.reason==='seller_notification_in_progress'?'Uma notificação de proposta está sendo enviada. Aguarde a confirmação e repita a confirmação da venda.':'Há uma resposta a comprador em execução ou sem confirmação de entrega. Vou aguardar a reconciliação antes de confirmar a venda.';return {ok:false,action:'sale_confirmation_blocked',reason:result.reason,reply};}
      const pending=result.listings.filter(l=>l.jobId).length;
      return {ok:true,action:'sale_confirmed',...result,reply:'Venda confirmada de '+result.product.title+'. Atendimento automático encerrado. '+pending+' alteração(ões) externa(s) solicitada(s); aguardando confirmação das plataformas.'};
    }

    if(intent==='pause_listings'||intent==='resume_listings'){
      const availability=intent==='pause_listings'?'paused':'active';
      const listings=this.store.listListings().filter(l=>l.status!=='sold'&&!this.store.getSetting('sales.confirmed-sold.'+l.productId,false));
      const model=extractProductFields(cleanText).model;
      const target=model?this.store.listProducts().filter(p=>!this.store.getSetting('sales.confirmed-sold.'+p.id,false)&&String(p.model||p.title).toLowerCase()===model.toLowerCase()):[];
      if(model&&target.length!==1)return {ok:false,action:'clarification_needed',reply:'Informe um aparelho único para pausar ou retomar.'};
      setPublicationHold(this.store,availability==='paused',model?target[0].id:null);
      const selected=(model?listings.filter(l=>l.productId===target[0].id):listings).filter(l=>availability!=='active'||!isPublicationHeld(this.store,l.productId));
      const eligible=selected.filter(l=>{const desired=availabilityIntent(this.store,l.id)?.availability;return availability==='paused'?l.status!=='paused'||desired==='active':l.status==='paused'||desired==='paused';});
      const changes=eligible.map(l=>requestAvailability(this.store,l.id,availability));
      const external=changes.filter(l=>l.jobId).length;
      const pausedCount=changes.length-external;
      // Listing controls do not override the independent emergency worker pause.
      return {ok:true,action:availability==='paused'?'listings_paused':'listings_resumed',pausedCount,changes,reply:pausedCount+' alteração(ões) local(is), '+external+' solicitação(ões) externa(s). O estado externo só muda após confirmação.'};
    }

    if (intent === 'accept_offer' || intent === 'reject_offer'||intent==='counter_offer') {
      if(sellerDecisionAmount(cleanText).amountAmbiguous)return {ok:false,action:'clarification_needed',reply:'Informe uma única proposta ou valor exato.'};
      const pending = this._listApprovals('pending');
      if (pending.length === 0) {
        return { ok: false, action: 'no_pending_approval', reply: 'Não há nenhuma proposta pendente para responder no momento.' };
      }
      const reference=cleanText.match(/\bproposta\s+#([a-f0-9-]{8,36})\b/i)?.[1]??null;
      const target=matchOffer(pending,{amountCents:intent==='counter_offer'?null:amountCents??null,reference,products:this.store.listProducts(),query:cleanText,explicitModel:extractProductFields(cleanText).model||null});
      if(!target)return {ok:false,action:'clarification_needed',reply:'Não identifiquei uma proposta única. Consulte as propostas e use "Pode aceitar proposta #código" ou informe o valor exato.'};
      const decision=intent==='accept_offer'?'approved':'rejected';
      const counterCents=intent==='counter_offer'?detected.counterCents:null;
      if(intent==='counter_offer'&&!counterCents)return {ok:false,action:'clarification_needed',reply:'Informe o valor da contraproposta.'};
      let resolved,queuedJobs;
      try{
        const outcome=decideOffer(this.store,target.id,{status:decision,note:cleanText,channel:senderKey.startsWith('tg:')?'telegram':'whatsapp',counterCents});
        if(outcome?.blocked)return {ok:false,action:'offer_decision_blocked',reason:outcome.reason,reply:'A notificação desta proposta está sendo enviada. Aguarde a confirmação e repita sua decisão.'};
        ({approval:resolved,queuedJobs}=outcome);
      }catch(err){return {ok:false,action:'clarification_needed',reply:err.message};}
      return {
        ok: true,
        action: intent==='counter_offer'?'offer_countered':`offer_${decision}`,
        approval: resolved,
        queuedJobs,
        reply: intent==='counter_offer'?'Contraproposta de '+formatBRL(counterCents)+' enfileirada para o comprador. Ainda não enviada.':decision === 'approved'
          ? `Proposta aprovada (${target.summary || target.id}).${queuedJobs.length ? ' Resposta enfileirada para o comprador.' : ''}`
          : `Proposta recusada (${target.summary || target.id}).`,
      };
    }

    return {
      ok: false,
      action: 'unknown_command',
      reply: 'Não entendi o comando. Você pode dizer: "Publica esse iPhone 13 128 GB, R$ 1.900", "Já vendeu o iPhone?", "Tem alguma proposta boa?", "Pode aceitar proposta #código", "Muda o preço do iPhone 13 para R$ 1.800", "Vendi o iPhone 13 na OLX" ou "Pausa os anúncios."',
    };
  }
}
