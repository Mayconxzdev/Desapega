import fs from 'node:fs';
import path from 'node:path';
import { isAllowedUrl } from '../platforms/registry.js';

const DEFAULT_MIN_SCORE = 0.52;
const DEFAULT_MIN_MARGIN = 0.10;
const ALLOWED_KINDS = new Set(['fill', 'select', 'upload']);

const DENYLIST_REGEX =
  /\b(?:turbinar|impulsionar|plano\s+pago|pagar|cart[aã]o|pix|senha|password|login|entrar|excluir|deletar|apagar|publicar(?:\s+agora)?|postar|finalizar(?:\s+an[uú]ncio)?)\b/i;

const INPUT_SYNONYMS = Object.freeze({
  title: ['Título', 'Título do anúncio', 'Nome do produto', 'Title'],
  price: ['Preço', 'Valor', 'Price'],
  description: ['Descrição', 'Detalhes', 'Description'],
  condition: ['Condição', 'Estado', 'Condition'],
  location: ['Localização', 'Cidade', 'Bairro', 'CEP', 'Location'],
  photos: ['Fotos', 'Imagens', 'Photos'],
});

const FIELD_WEIGHTS = Object.freeze([
  ['ariaLabel', 1.0],
  ['labelText', 1.0],
  ['placeholder', 0.96],
  ['name', 0.92],
  ['text', 0.88],
  ['nearbyText', 0.84],
]);

export function hasBlockedTerm(value) {
  return DENYLIST_REGEX.test(String(value || ''));
}

function normalizeStr(txt) {
  return String(txt || '').toLowerCase().trim();
}

function foldAccents(txt) {
  return normalizeStr(txt).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function tokenize(txt) {
  const matches = foldAccents(txt).match(/[a-z0-9]{2,}/g);
  return new Set(matches || []);
}

function sequenceRatio(a, b) {
  const s1 = a.slice(0, 80);
  const s2 = b.slice(0, 80);
  const n = s1.length;
  const m = s2.length;
  if (!n || !m) return 0;
  let prev = new Uint16Array(m + 1);
  let curr = new Uint16Array(m + 1);
  for (let i = 1; i <= n; i += 1) {
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= m; j += 1) {
      curr[j] = c1 === s2.charCodeAt(j - 1) ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
    curr.fill(0);
  }
  return (2 * prev[m]) / (n + m);
}

export function textSimilarity(a, b) {
  const sa = foldAccents(a);
  const sb = foldAccents(b);
  if (!sa || !sb) return 0;
  if (sa === sb) return 1.0;
  if (sa.includes(sb) || sb.includes(sa)) return 0.85;
  const ta = tokenize(sa);
  const tb = tokenize(sb);
  let jaccard = 0;
  if (ta.size && tb.size) {
    let intersection = 0;
    for (const t of ta) {
      if (tb.has(t)) intersection += 1;
    }
    const union = ta.size + tb.size - intersection;
    jaccard = intersection / Math.max(1, union);
  }
  const seq = sequenceRatio(sa, sb);
  return Math.max(jaccard, seq * 0.9);
}

export function scoreCandidate(cand, signature, targetLabels = [], { roles = [], tags = [] } = {}) {
  if (!cand || typeof cand !== 'object') return -1;
  const labels = targetLabels.map((l) => String(l || '').trim()).filter(Boolean);
  if (!labels.length) return -1;

  const joined = [
    cand.ariaLabel,
    cand.placeholder,
    cand.labelText,
    cand.text,
    cand.nearbyText,
    cand.name,
    cand.id,
  ]
    .filter(Boolean)
    .join(' ');

  if (hasBlockedTerm(joined)) return -1;

  let bestLabelSim = 0;
  for (const target of labels) {
    for (const [field, weight] of FIELD_WEIGHTS) {
      const val = cand[field];
      if (!val) continue;
      const sim = textSimilarity(target, val) * weight;
      if (sim > bestLabelSim) bestLabelSim = sim;
    }
  }

  let score = bestLabelSim * 0.72;
  const roleC = normalizeStr(cand.role);
  const tagC = normalizeStr(cand.tag);

  if (roles.length && roles.some((r) => normalizeStr(r) === roleC)) {
    score += 0.14;
  }
  if (tags.length && tags.some((t) => normalizeStr(t) === tagC)) {
    score += 0.12;
  }

  if (signature && typeof signature === 'object') {
    if (signature.name && signature.name === cand.name) score += 0.18;
    if (signature.tag && signature.tag === tagC) score += 0.06;
    const oldText = [signature.ariaLabel, signature.placeholder, signature.labelText, signature.nearbyText]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (oldText && joined.trim()) {
      score += textSimilarity(oldText, joined) * 0.12;
    }
  }

  return Math.min(1.0, score);
}

function signatureFilePath(dataDir) {
  return path.join(dataDir, 'dom-signatures.json');
}

export function loadDomSignatures(dataDir) {
  if (!dataDir) return {};
  const file = signatureFilePath(dataDir);
  if (!fs.existsSync(file)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDomSignature(dataDir, key, cand) {
  if (!dataDir || !key || !cand || typeof cand !== 'object') return false;
  const file = signatureFilePath(dataDir);
  const current = loadDomSignatures(dataDir);
  current[String(key)] = {
    tag: String(cand.tag || ''),
    role: String(cand.role || ''),
    type: String(cand.type || ''),
    name: String(cand.name || ''),
    placeholder: String(cand.placeholder || ''),
    ariaLabel: String(cand.ariaLabel || ''),
    labelText: String(cand.labelText || ''),
    nearbyText: String(cand.nearbyText || ''),
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tmp, JSON.stringify(current, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    return false;
  }
}

function scanVisibleFormElements(kind) {
  const selector =
    kind === 'upload'
      ? 'input[type="file"]'
      : kind === 'select'
        ? 'select, [role="combobox"]'
        : 'input, textarea, [role="textbox"], [contenteditable="true"]';

  const nodes = [...document.querySelectorAll(selector)];
  const vis = [];
  const tagCount = {};

  for (const el of nodes) {
    const tag = (el.tagName || 'div').toLowerCase();
    const myTagIdx = tagCount[tag] || 0;
    tagCount[tag] = myTagIdx + 1;

    const type = (el.getAttribute('type') || '').toLowerCase();
    if (el.disabled || el.readOnly || el.closest('[hidden],[aria-hidden="true"]')) continue;
    if (kind !== 'upload' && /password|hidden|email|tel|file|submit|button|checkbox|radio/i.test(type)) continue;
    if (kind === 'upload' && (tag !== 'input' || type !== 'file')) continue;

    if (kind !== 'upload') {
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
      if (!rect || rect.width < 4 || rect.height < 4) continue;
      const style = window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden')) continue;
    }

    const id = el.id || '';
    const name = el.getAttribute('name') || '';
    const dataTestId = el.getAttribute('data-testid') || '';
    const role = (el.getAttribute('role') || '').toLowerCase();

    let labelText = '';
    if (id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lbl) labelText = (lbl.innerText || lbl.textContent || '').trim();
    }
    if (!labelText && el.closest) {
      const parentLbl = el.closest('label');
      if (parentLbl) labelText = (parentLbl.innerText || parentLbl.textContent || '').trim();
    }

    const prev = el.previousElementSibling ? (el.previousElementSibling.innerText || '').trim() : '';
    const parentTxt = el.parentElement ? (el.parentElement.innerText || '').slice(0, 120).trim() : '';
    const nearby = (labelText || prev || parentTxt).trim();

    vis.push({
      idx: vis.length,
      tagIdx: myTagIdx,
      tag,
      id,
      dataTestId,
      role,
      type,
      name,
      placeholder: el.getAttribute('placeholder') || '',
      ariaLabel: el.getAttribute('aria-label') || '',
      labelText: labelText.slice(0, 140),
      text: (el.innerText || el.value || '').trim().slice(0, 140),
      nearbyText: nearby.slice(0, 140),
    });
    if (vis.length >= 160) break;
  }

  return vis;
}

function buildCssCandidates(cand) {
  const selectors = [];
  if (cand.id) {
    const simpleId = /^[A-Za-z_][A-Za-z0-9_-]*$/.test(cand.id);
    selectors.push(simpleId ? `#${cand.id}` : `[id=${JSON.stringify(cand.id)}]`);
  }
  if (cand.dataTestId) {
    selectors.push(`[data-testid=${JSON.stringify(cand.dataTestId)}]`);
  }
  if (cand.name && cand.tag) {
    selectors.push(`${cand.tag}[name=${JSON.stringify(cand.name)}]`);
  }
  if (cand.ariaLabel && cand.tag) {
    selectors.push(`${cand.tag}[aria-label=${JSON.stringify(cand.ariaLabel)}]`);
  }
  if (cand.placeholder && cand.tag) {
    selectors.push(`${cand.tag}[placeholder=${JSON.stringify(cand.placeholder)}]`);
  }
  return selectors;
}

function deriveTargetLabels(step) {
  const sel = step?.selector ?? {};
  const raw = [
    sel.label,
    sel.ariaLabel,
    sel.placeholder,
    sel.name,
    ...(INPUT_SYNONYMS[step?.input] || []),
  ];
  const unique = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed.length < 2 || trimmed.length > 120) continue;
    if (hasBlockedTerm(trimmed)) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(trimmed);
    }
  }
  return unique;
}

function expectedTagsAndRoles(kind) {
  if (kind === 'select') return { roles: ['combobox'], tags: ['select'] };
  if (kind === 'upload') return { roles: [], tags: ['input'] };
  return { roles: ['textbox'], tags: ['input', 'textarea'] };
}

/**
 * Localiza elemento de formulário de forma determinística por similaridade estrutural
 * de assinatura DOM, bloqueando ações críticas, termos sensíveis e correspondências ambíguas.
 */
export async function locateWithAdaptiveSignature(
  page,
  step,
  { platform = 'unknown', dataDir = null, minScore = DEFAULT_MIN_SCORE, minMargin = DEFAULT_MIN_MARGIN, signal = null } = {}
) {
  if (signal?.aborted) return null;
  if (!page || typeof page.evaluate !== 'function' || typeof page.locator !== 'function') return null;
  if (!step || step.critical === true || !ALLOWED_KINDS.has(step.kind)) return null;

  const currentUrl = typeof page.url === 'function' ? page.url() : '';
  if (!isAllowedUrl(platform, currentUrl)) return null;

  const targetLabels = deriveTargetLabels(step);
  if (!targetLabels.length) return null;

  let candidates;
  try {
    candidates = await page.evaluate(scanVisibleFormElements, step.kind);
  } catch {
    return null;
  }
  if (signal?.aborted || !Array.isArray(candidates) || !candidates.length) return null;

  const sigKey = `${platform}:${step.operation || 'default'}:${step.input || step.selector?.label || step.selector?.name || step.selector?.css || step.kind}`;
  const signatures = loadDomSignatures(dataDir);
  const signature = signatures[sigKey] || null;
  const { roles, tags } = expectedTagsAndRoles(step.kind);

  const scored = [];
  for (const cand of candidates) {
    const score = scoreCandidate(cand, signature, targetLabels, { roles, tags });
    if (score >= 0) scored.push({ score, cand });
  }
  if (!scored.length) return null;

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best.score < minScore) return null;

  const secondScore = scored.length >= 2 ? scored[1].score : 0;
  if (scored.length >= 2 && best.score - secondScore < minMargin) {
    return null;
  }

  for (const css of buildCssCandidates(best.cand)) {
    if (signal?.aborted) return null;
    try {
      const locator = page.locator(css);
      if ((await locator.count()) !== 1) continue;
      if (step.kind !== 'upload' && typeof locator.isVisible === 'function') {
        const visible = await locator.isVisible().catch(() => false);
        if (!visible) continue;
      }
      saveDomSignature(dataDir, sigKey, best.cand);
      return {
        locator,
        descriptor: { css },
        source: 'adaptive_dom_signature',
        confidence: Number(best.score.toFixed(4)),
      };
    } catch {
      continue;
    }
  }

  return null;
}
