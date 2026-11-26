// Persistent, typed seller clarifications, independent of transport.
import { SharedOperationalMemory } from '../automation/operational-memory.js';

const factKey = (id) => 'sales.facts.' + id;
const waitingKey = (id) => 'sales.facts.waiting.' + id;
export const commercialFactKey = (productId, key) => `product:${productId}:fact:${key}`;

const labels = {
  invoice: 'nota fiscal',
  charger: 'carregador',
  warranty: 'garantia',
  battery: 'saúde da bateria',
  storage: 'armazenamento',
  condition: 'estado de conservação',
};

const normalize = (s) => String(s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

const FORBIDDEN_COMMERCIAL_FIELDS = /(?:minpricecents|min_price|minprice|buyername|buyerhandle|cpf|telefone|phone|email|endereco|endere[çc]o)/i;
const PII_TEXT_PATTERNS = [
  /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/,
  /\b(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}-?\d{4}\b/,
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /(?:rua|avenida|av\.|travessa)\s+[^,]{3,40},\s*\d+/i,
  /(?:minpricecents|min_price|limite\s+privado|pre[çc]o\s+m[ií]nimo)/i,
];

function assertCleanCommercialRecord(record) {
  for (const k of Object.keys(record || {})) {
    if (FORBIDDEN_COMMERCIAL_FIELDS.test(k)) {
      throw Object.assign(new Error(`Campo proibido na memória comercial: ${k}`), {
        code: 'COMMERCIAL_PRIVACY_VIOLATION',
      });
    }
  }
  const serialized = JSON.stringify(record ?? {});
  for (const rx of PII_TEXT_PATTERNS) {
    if (rx.test(serialized)) {
      throw Object.assign(new Error('Memória comercial bloqueou dado pessoal ou limite privado.'), {
        code: 'COMMERCIAL_PRIVACY_VIOLATION',
      });
    }
  }
}

export function getCommercialFacts(store, productId) {
  if (!store || !productId || typeof store.getSetting !== 'function') return {};
  try {
    const memory = new SharedOperationalMemory({ store });
    const entries = memory.list('commercial', { productId: String(productId) });
    const out = {};
    for (const entry of entries) {
      if (!entry || entry.productId !== String(productId)) continue;
      const factName = entry.data?.factKey;
      const value = entry.data?.value;
      if (!factName || !entry.key?.startsWith(`product:${productId}:fact:`)) continue;
      if (!renderConfirmedFact(factName, value)) continue;
      const revision = Number.isInteger(entry.data?.revision) ? entry.data.revision : entry.revision || 1;
      if (!out[factName] || revision >= out[factName].revision) {
        out[factName] = { value, revision };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function recordCommercialFact(
  store,
  { productId, key, value, revision = 1, rendered = null, sourcePlatforms = [] } = {},
) {
  if (!store || !productId) throw new Error('productId obrigatório para memória comercial.');
  const safeRendered = rendered || renderConfirmedFact(key, value);
  if (!safeRendered) throw new Error(`Fato comercial inválido: ${key}`);

  const cleanPlatforms = Array.isArray(sourcePlatforms)
    ? [...new Set(sourcePlatforms.filter((p) => ['olx', 'facebook', 'lab'].includes(p)))]
    : [];

  const payload = {
    productId: String(productId),
    factKey: String(key),
    value,
    revision: Number.isInteger(revision) && revision >= 1 ? revision : 1,
    rendered: safeRendered,
    sourcePlatforms: cleanPlatforms,
    confirmedAt: new Date().toISOString(),
  };
  assertCleanCommercialRecord(payload);

  const memory = new SharedOperationalMemory({ store });
  const entry = memory.put('commercial', commercialFactKey(productId, key), payload, {
    productId: String(productId),
    platform: cleanPlatforms[0] || null,
    tags: ['confirmed-fact', String(key)],
  });

  let domainEvent = null;
  if (typeof store.emitDomainEvent === 'function') {
    domainEvent = store.emitDomainEvent({
      type: 'FactConfirmed',
      resourceId: String(productId),
      resourceVersion: payload.revision,
      payload,
    });
  }
  return { entry, domainEvent };
}

export function confirmedFacts(store, id) {
  const local = (typeof store?.getSetting === 'function' ? store.getSetting(factKey(id), {}) : {}) || {};
  const commercial = getCommercialFacts(store, id);
  const merged = { ...local };
  for (const [key, item] of Object.entries(commercial)) {
    if (!merged[key] || (item?.revision || 0) >= (merged[key]?.revision || 0)) {
      merged[key] = item;
    }
  }
  return merged;
}

export function renderConfirmedFact(key, value) {
  if (['invoice', 'charger', 'warranty'].includes(key) && typeof value === 'boolean') {
    return (value ? 'Sim, ' : 'Não, ') + (value ? 'acompanha ' : 'não acompanha ') + labels[key] + '.';
  }
  if (key === 'battery' && Number.isInteger(value) && value >= 0 && value <= 100) {
    return 'A saúde da bateria é ' + value + '%.';
  }
  if (key === 'storage' && typeof value === 'string' && /^\d{1,4} (GB|TB)$/.test(value)) {
    return 'O armazenamento é de ' + value + '.';
  }
  if (
    key === 'condition' &&
    ['bem conservado', 'usado', 'seminovo', 'novo', 'lacrado', 'com marcas de uso', 'tela trincada'].includes(value)
  ) {
    return 'O aparelho está ' + value + '.';
  }
  return null;
}

export function questionFact(text) {
  const s = normalize(text);
  if (/nota fiscal|\bnf\b/.test(s)) return 'invoice';
  if (/carregador/.test(s)) return 'charger';
  if (/garantia/.test(s)) return 'warranty';
  if (/bateria/.test(s)) return 'battery';
  if (/armazenamento|memoria|quantos gb/.test(s)) return 'storage';
  if (/estado|conserva/.test(s)) return 'condition';
  return null;
}

export function registerFactQuestion(store, { productId, missing, conversation, sourceMessageId, notifications, enqueueReply }) {
  const all = store.getSetting(waitingKey(productId), {}) || {};
  const waiting = all[missing.key] || [];
  if (!waiting.some((x) => x.conversationId === conversation.id && x.sourceMessageId === sourceMessageId)) {
    all[missing.key] = [...waiting, { conversationId: conversation.id, sourceMessageId, enqueueReply: enqueueReply === true }].slice(-100);
    store.setSetting(waitingKey(productId), all);
  }
  const ref = '#' + productId.slice(0, 8);
  const examples = {
    invoice: ['tem nota fiscal', 'não tem nota fiscal'],
    charger: ['tem carregador', 'não tem carregador'],
    warranty: ['tem garantia', 'não tem garantia'],
    battery: ['bateria 87%'],
    storage: ['armazenamento 128 GB'],
    condition: ['estado: bem conservado'],
  };
  const hints = (examples[missing.key] || []).map((x) => '"' + x + ' ' + ref + '"').join(' ou ');
  if (notifications && hints) {
    notifications.enqueue(
      'Preciso confirmar ' + missing.label + ' do produto ' + ref + '. Responda, por exemplo, ' + hints + ', com a informação real.',
      'missing-fact:' + productId + ':' + missing.key,
    );
  }
}

export function parseFactAnswer(text) {
  const s = normalize(text);
  if (/[?]/.test(s)) return null;
  const ref = s.match(/#([a-f0-9-]{8,36})$/)?.[1] || null;
  const correction = /^corrigindo\s*:\s*/.test(s);
  const clean = s.replace(/^corrigindo\s*:\s*/, '').replace(/\s*#[a-f0-9-]{8,36}$/, '').replace(/[.!]$/, '').trim();
  let m = clean.match(/^(nao\s+)?(?:tem|acompanha|possui)\s+(nota fiscal|nf|carregador|garantia)$/);
  if (m) return { key: questionFact(m[2]), value: !m[1], ref, correction };
  m = clean.match(/^bateria\s*(?:de|em|:)?\s*(\d{1,3})\s*%$/);
  if (m && Number(m[1]) <= 100) return { key: 'battery', value: Number(m[1]), ref, correction };
  m = clean.match(/^(?:armazenamento|memoria)\s*(?:de|:)?\s*(\d{1,4})\s*(gb|tb)$/);
  if (m && Number(m[1]) > 0) return { key: 'storage', value: m[1] + ' ' + m[2].toUpperCase(), ref, correction };
  m = clean.match(/^(?:estado\s*:\s*)?(bem conservado|usado|seminovo|novo|lacrado|com marcas de uso|tela trincada)$/);
  return m ? { key: 'condition', value: m[1], ref, correction } : null;
}

export function previousFactReply(store, job) {
  const p = job.payload || {};
  if (!p.factKey || !p.priorReplyJobId) return null;
  const old = store.getJobByIdempotencyKey('auto-reply:' + p.conversationId + ':' + p.sourceMessageId);
  if (
    !old ||
    old.id !== p.priorReplyJobId ||
    old.status !== 'completed' ||
    old.kind !== 'reply-buyer' ||
    old.productId !== job.productId ||
    old.platform !== job.platform ||
    old.payload?.conversationId !== p.conversationId ||
    old.payload?.sourceMessageId !== p.sourceMessageId ||
    old.payload?.factKey ||
    typeof old.payload?.body !== 'string' ||
    !old.payload.body ||
    old.payload.body.length > 750
  ) {
    return null;
  }
  const ids = new Set(
    store
      .listEvidence({ entityType: 'job', entityId: old.id, limit: 100 })
      .filter(
        (e) =>
          ((e.action === 'reply-buyer' && e.status === 'completed') ||
            (e.action === 'reconciled' && e.status === 'verified')) &&
          e.details?.verified === true &&
          e.details?.platform === old.platform &&
          e.details?.attempt === old.attempts &&
          /^[a-zA-Z0-9_.:@/-]{4,160}$/.test(e.details?.messageExternalId || '') &&
          e.details.messageExternalId !== p.sourceMessageId,
      )
      .map((e) => e.details.messageExternalId),
  );
  return ids.size === 1 ? { id: [...ids][0], text: old.payload.body } : null;
}

export function resolveFactAnswer(store, answer) {
  if (!answer || !renderConfirmedFact(answer.key, answer.value)) return null;
  const clarification = { ok: false, action: 'clarification_needed', reply: 'Identifique o aparelho pelo código # da pergunta.' };
  if (answer.correction && !answer.ref) return clarification;
  return store.transaction(() => {
    const products = store
      .listProducts()
      .filter(
        (p) =>
          !store.getSetting('sales.confirmed-sold.' + p.id, false) &&
          (!answer.ref || p.id.startsWith(answer.ref)) &&
          ((store.getSetting(waitingKey(p.id), {})?.[answer.key] || []).length ||
            (answer.correction && confirmedFacts(store, p.id)[answer.key])),
      );
    if (products.length !== 1) return products.length || answer.correction ? clarification : null;
    const p = products[0];
    const waiting = store.getSetting(waitingKey(p.id), {});
    const facts = confirmedFacts(store, p.id);
    const body = renderConfirmedFact(answer.key, answer.value);
    const revision = (facts[answer.key]?.revision || 0) + 1;
    facts[answer.key] = { value: answer.value, revision };
    store.setSetting(factKey(p.id), facts);

    const waitingPlatforms = (waiting[answer.key] || [])
      .map((w) => store.getConversation?.(w.conversationId)?.platform)
      .filter(Boolean);
    const jobs = [];
    const seen = new Set();
    const items = [...(waiting[answer.key] || [])];
    const uncertain = new Set();
    const cancel = (job) => {
      store.setJobStatus(job.id, 'cancelled', 'Informação confirmada ou substituída pelo vendedor.');
      if (job.payload?.messageId) store.setMessageDelivery(job.payload.messageId, 'cancelled');
    };
    const jobPlatforms = [];
    // Replace only unsent old facts; do not resend anything that may already have left.
    for (const job of store.listJobs({ kind: 'reply-buyer' })) {
      if (job.productId !== p.id || job.payload?.factKey !== answer.key) continue;
      if (job.platform) jobPlatforms.push(job.platform);
      if (job.status === 'queued') {
        cancel(job);
        items.push({
          conversationId: job.payload.conversationId,
          sourceMessageId: job.payload.sourceMessageId,
          enqueueReply: job.payload.automatic === true,
        });
      }
      if (['running', 'awaiting_verification'].includes(job.status)) uncertain.add(job.payload.conversationId);
    }

    recordCommercialFact(store, {
      productId: p.id,
      key: answer.key,
      value: answer.value,
      revision,
      rendered: body,
      sourcePlatforms: [...waitingPlatforms, ...jobPlatforms],
    });

    for (const item of items.reverse()) {
      const conv = store.getConversation(item.conversationId);
      if (!conv || conv.productId !== p.id) continue;
      const old = store.getJobByIdempotencyKey('auto-reply:' + conv.id + ':' + item.sourceMessageId);
      if (old?.status === 'queued') cancel(old);
      if (['running', 'awaiting_verification'].includes(old?.status)) uncertain.add(conv.id);
      const priorReplyJobId = old?.status === 'completed' ? old.id : null;
      if (
        priorReplyJobId &&
        !previousFactReply(store, {
          productId: p.id,
          platform: conv.platform,
          payload: {
            factKey: answer.key,
            priorReplyJobId,
            conversationId: conv.id,
            sourceMessageId: item.sourceMessageId,
          },
        })
      ) {
        uncertain.add(conv.id);
      }
      if (!item.enqueueReply || seen.has(conv.id) || uncertain.has(conv.id) || !factQuestionCurrent(store, conv, item.sourceMessageId, answer.key)) {
        continue;
      }
      seen.add(conv.id);
      const key = 'fact-reply:' + p.id + ':' + answer.key + ':' + revision + ':' + conv.id;
      const added = store.addMessage({
        conversationId: conv.id,
        externalId: key,
        direction: 'outbound',
        sender: 'Desapega',
        body,
        status: 'queued',
      });
      jobs.push(
        store.addJob({
          productId: p.id,
          platform: conv.platform,
          kind: 'reply-buyer',
          idempotencyKey: key,
          payload: {
            conversationId: conv.id,
            sourceMessageId: item.sourceMessageId,
            messageId: added.message.id,
            body,
            automatic: true,
            factKey: answer.key,
            factRevision: revision,
            ...(priorReplyJobId ? { priorReplyJobId } : {}),
          },
        }),
      );
    }
    delete waiting[answer.key];
    store.setSetting(waitingKey(p.id), waiting);
    const notice = store.getOutboxByIdempotencyKey('missing-fact:' + p.id + ':' + answer.key);
    if (notice?.status === 'pending') store.cancelOutbox(notice.id, 'Informação confirmada.');
    store.audit('sales.fact.confirmed', {
      productId: p.id,
      key: answer.key,
      revision,
      queued: jobs.length,
      uncertain: uncertain.size,
    });
    return {
      ok: true,
      action: 'fact_confirmed',
      jobs,
      reply:
        'Informação registrada. ' +
        jobs.length +
        ' resposta(s) enfileirada(s) para os interessados.' +
        (uncertain.size ? ' Há envios anteriores ainda em verificação; não serão repetidos.' : ''),
    };
  });
}

function factQuestionCurrent(store, conv, source, key) {
  const latest = store.listMessages(conv.id, 500).filter((m) => m.direction === 'inbound').at(-1);
  return Boolean(latest && latest.externalId === source && questionFact(latest.body) === key);
}

export function factReplyCurrent(store, job) {
  const key = job.payload?.factKey;
  if (!key) return true;
  const current = confirmedFacts(store, job.productId)[key];
  const conv = store.getConversation(job.payload.conversationId);
  return Boolean(
    current &&
      conv &&
      conv.productId === job.productId &&
      conv.platform === job.platform &&
      !store.getSetting('sales.confirmed-sold.' + job.productId, false) &&
      current.revision === job.payload.factRevision &&
      renderConfirmedFact(key, current.value) === job.payload.body &&
      factQuestionCurrent(store, conv, job.payload.sourceMessageId, key) &&
      (!job.payload.priorReplyJobId || previousFactReply(store, job)),
  );
}
