import { detectSecurityChallenge } from '../automation/router.js';
import { validatePublishInputs } from '../browser/publish-procedure.js';
import { isAllowedUrl } from './registry.js';

const CATEGORY_CANDIDATES = [
  'Celulares e telefones',
  'Celulares',
  'Telefones celulares',
  'Eletrônicos e informática',
  'Eletrônicos',
  'Mobile phones',
  'Cell phones',
];

function normalizeDash(s = '') {
  return String(s || '')
    .toLowerCase()
    .replace(/[—–-]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapConditionCandidates(rawCondition = '') {
  const s = String(rawCondition || '').toLowerCase();
  if (/\b(?:novo|lacrado)\b/.test(s)) {
    return ['Novo', 'New'];
  }
  if (/\b(?:[oó]timo|impec[aá]vel|seminovo|bem conservad[oa]|excelente)\b/.test(s)) {
    return [
      'Usado — estado de novo',
      'Usado – Em estado de novo',
      'Usado - estado de novo',
      'Usado — em boas condições',
      'Usado – Em boas condições',
      'Used - Like New',
      'Used - Good',
    ];
  }
  if (/\b(?:marcas|trincad|avaria|razo[aá]vel)\b/.test(s)) {
    return [
      'Usado — em boas condições',
      'Usado — em condições razoáveis',
      'Usado – Em condições razoáveis',
      'Used - Fair',
    ];
  }
  return [
    'Usado — estado de novo',
    'Usado — em boas condições',
    'Usado – Em estado de novo',
    'Usado – Em boas condições',
  ];
}

async function selectReactComboboxOption(page, labelName, candidates = [], { timeoutMs = 4000 } = {}) {
  let trigger = page.locator(`label[role="combobox"]:has-text("${labelName}")`).first();
  if ((await trigger.count().catch(() => 0)) === 0) {
    trigger = page.getByRole('combobox', { name: labelName, exact: false }).first();
  }
  if ((await trigger.count().catch(() => 0)) === 0) {
    return { selected: null, reason: `combobox_not_found:${labelName}` };
  }

  await trigger.scrollIntoViewIfNeeded().catch(() => {});
  await trigger.click({ timeout: 5000 });
  await page.waitForTimeout(350);

  // Tenta correspondência exata ou por prefixo/substring em options/menuitems/spans visíveis dentro de listbox/menu/dialog
  const optionLocator = page.locator(
    '[role="listbox"] [role="option"], [role="menu"] [role="menuitem"], [role="dialog"] [role="button"], [role="option"], [role="menuitem"], [role="menuitemradio"]',
  );
  await optionLocator.first().waitFor({ state: 'visible', timeout: timeoutMs }).catch(() => {});

  const texts = await optionLocator.evaluateAll((els) =>
    els
      .map((el, idx) => {
        const r = el.getBoundingClientRect();
        return {
          idx,
          visible: r.width > 0 && r.height > 0,
          text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim(),
        };
      })
      .filter((item) => item.visible && item.text),
  );

  let chosen = null;
  for (const cand of candidates) {
    const lower = normalizeDash(cand);
    chosen =
      texts.find((t) => normalizeDash(t.text) === lower) ||
      texts.find((t) => normalizeDash(t.text).includes(lower));
    if (chosen) break;
  }

  // Fallback para spans clicáveis dentro de dropdowns portalizados do React
  if (!chosen) {
    const clickedSpan = await page.evaluate((candList) => {
      const lowered = candList.map((c) => c.toLowerCase());
      const containers = [...document.querySelectorAll('[role="listbox"], [role="menu"], [role="dialog"]')];
      for (const root of containers) {
        const items = [...root.querySelectorAll('[role="option"], [role="menuitem"], [role="button"], span, div')];
        for (const cand of lowered) {
          const match = items.find((el) => {
            const r = el.getBoundingClientRect();
            if (r.width <= 0 || r.height <= 0) return false;
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
            return txt === cand;
          });
          if (match) {
            match.click();
            return (match.innerText || '').trim();
          }
        }
      }
      return null;
    }, candidates);

    if (clickedSpan) {
      await page.waitForTimeout(250);
      return { selected: clickedSpan };
    }
    return { selected: null, reason: `option_not_found:${labelName}`, availableSample: texts.slice(0, 12).map((t) => t.text) };
  }

  await optionLocator.nth(chosen.idx).click({ timeout: 5000 });
  await page.waitForTimeout(250);
  return { selected: chosen.text };
}

async function fillLabeledTextControl(page, labelText, value, { multiline = false } = {}) {
  const candidates = [
    page.getByLabel(labelText, { exact: true }),
    page.locator(`label:has-text("${labelText}") ${multiline ? 'textarea' : 'input'}`),
    page.locator(`${multiline ? 'textarea' : 'input'}[aria-label="${labelText}"]`),
  ];

  for (const loc of candidates) {
    const count = await loc.count().catch(() => 0);
    if (count < 1) continue;
    const target = loc.first();
    if (!(await target.isVisible().catch(() => false))) continue;
    await target.scrollIntoViewIfNeeded().catch(() => {});
    await target.click({ timeout: 5000 });
    await target.fill(String(value), { timeout: 5000 });
    const actual = await target.inputValue().catch(() => '');
    if (actual === String(value) || actual.replace(/\D/g, '') === String(value).replace(/\D/g, '')) {
      return { ok: true, actual };
    }
  }
  return { ok: false, reason: `field_not_filled:${labelText}` };
}

/**
 * Fluxo calibrado no DOM real PT-BR do Facebook Marketplace (`/marketplace/create/item`).
 * Respeita desafios de segurança, mantém o switch "Turbinar" desligado e só aciona
 * "Publicar" quando `authorizedPublish === true`, `dryRun !== true` e após `beforeCommit()`.
 */
export async function runFacebookMarketplacePublishFlow(
  page,
  {
    params = {},
    authorizedPublish = false,
    beforeCommit = null,
    uploadsDir = null,
    dryRun = false,
  } = {},
) {
  if (!page || !isAllowedUrl('facebook', page.url())) {
    return { status: 'assisted_required', reason: 'Página fora do domínio permitido do Facebook.' };
  }

  const challenge0 = await detectSecurityChallenge(page);
  if (challenge0.detected) {
    return { status: 'assisted_required', blocked: true, reason: challenge0.reason };
  }

  if (!validatePublishInputs(params, uploadsDir)) {
    return { status: 'assisted_required', reason: 'Dados ou fotos inválidas para publicação.' };
  }

  // Aguarda hidratação inicial da SPA do Marketplace
  await page.locator('input[type="text"], label[role="combobox"], div[role="button"][aria-label="Voltar"], div[role="button"][aria-label="Postar"]').first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});

  // Se o perfil retomou um rascunho direto na etapa 2 (?step=audience), volta para a etapa 1 para validar e preencher todos os campos
  if (/step=audience/i.test(page.url()) || (await page.locator('input[type="file"][accept*="image"]').count().catch(() => 0)) === 0) {
    const backBtn = page.locator('div[role="button"][aria-label="Voltar"], button:has-text("Voltar")').first();
    if ((await backBtn.count().catch(() => 0)) > 0 && (await backBtn.isVisible().catch(() => false))) {
      await backBtn.click({ timeout: 5000 }).catch(() => {});
      await page.locator('input[type="file"][accept*="image"]').first().waitFor({ state: 'attached', timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(600);
    }
  }

  // 1. Upload de fotos (seleciona exclusivamente o input de imagens, ignorando o input de vídeo)
  const imageInput = page.locator('input[type="file"][accept*="image"]').first();
  if ((await imageInput.count().catch(() => 0)) !== 1) {
    return { status: 'assisted_required', reason: 'Campo de upload de imagens do Facebook não localizado.' };
  }
  await imageInput.setInputFiles(params.photos, { timeout: 12_000 });
  await page.waitForTimeout(800);

  // 2. Título e Preço
  const titleRes = await fillLabeledTextControl(page, 'Título', params.title);
  if (!titleRes.ok) {
    return { status: 'assisted_required', reason: `Falha ao preencher Título no Facebook (${titleRes.reason}).` };
  }
  const priceNumber = String(Math.round(Number(params.price)));
  const priceRes = await fillLabeledTextControl(page, 'Preço', priceNumber);
  if (!priceRes.ok) {
    return { status: 'assisted_required', reason: `Falha ao preencher Preço no Facebook (${priceRes.reason}).` };
  }

  // 3. Categoria (combobox React)
  const categoryList = params.category ? [String(params.category), ...CATEGORY_CANDIDATES] : CATEGORY_CANDIDATES;
  const catRes = await selectReactComboboxOption(page, 'Categoria', categoryList);
  if (!catRes.selected) {
    return {
      status: 'assisted_required',
      reason: `Categoria do Facebook não selecionada (${catRes.reason}).`,
      diagnosis: { category: catRes },
    };
  }

  // 4. Condição (combobox React obrigatório)
  const condRes = await selectReactComboboxOption(page, 'Condição', mapConditionCandidates(params.condition));
  if (!condRes.selected) {
    return {
      status: 'assisted_required',
      reason: `Condição do Facebook não selecionada (${condRes.reason}).`,
      diagnosis: { category: catRes.selected, condition: condRes },
    };
  }

  // 5. Descrição (expande "Mais detalhes" se necessário)
  let descRes = await fillLabeledTextControl(page, 'Descrição', params.description, { multiline: true });
  if (!descRes.ok) {
    const moreDetailsBtn = page.locator('div[role="button"]:has-text("Mais detalhes"), button:has-text("Mais detalhes")').first();
    if ((await moreDetailsBtn.count().catch(() => 0)) > 0) {
      await moreDetailsBtn.click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(500);
      descRes = await fillLabeledTextControl(page, 'Descrição', params.description, { multiline: true });
    }
  }
  if (!descRes.ok) {
    return {
      status: 'assisted_required',
      reason: `Falha ao preencher Descrição no Facebook (${descRes.reason}).`,
      diagnosis: { category: catRes.selected, condition: condRes.selected, description: descRes },
    };
  }

  // 6. Garantia de segurança comercial: switch "Turbinar" nunca pode ficar ativo
  const boostSwitch = page.locator('input[role="switch"][aria-label*="Turbinar"]').first();
  if ((await boostSwitch.count().catch(() => 0)) > 0) {
    const checked = await boostSwitch.isChecked().catch(() => false);
    if (checked) {
      await boostSwitch.click({ timeout: 3000 }).catch(() => {});
      if (await boostSwitch.isChecked().catch(() => false)) {
        return { status: 'assisted_required', reason: 'Switch de impulsionamento pago permaneceu ativo; publicação abortada.' };
      }
    }
  }

  // 7. Etapa 1 -> Etapa 2 ("Avançar") ou "Publicar"/"Postar" direto caso formulário já exiba o botão final
  const publishBtnSelector = 'div[role="button"][aria-label="Publicar"], div[role="button"][aria-label="Postar"], button:has-text("Publicar"), button:has-text("Postar")';
  let publishBtn = page.locator(publishBtnSelector).first();
  if ((await publishBtn.count().catch(() => 0)) === 0 || !(await publishBtn.isVisible().catch(() => false))) {
    const nextBtn = page.locator('div[role="button"][aria-label="Avançar"], button:has-text("Avançar")').first();
    if ((await nextBtn.count().catch(() => 0)) === 0 || !(await nextBtn.isVisible().catch(() => false))) {
      return {
        status: 'assisted_required',
        reason: 'Botão Avançar/Publicar do Facebook não localizado após preenchimento.',
      };
    }
    const disabled = await nextBtn.getAttribute('aria-disabled').catch(() => null);
    if (disabled === 'true') {
      return {
        status: 'assisted_required',
        reason: 'Botão Avançar permaneceu desabilitado no Facebook; verifique campos obrigatórios da etapa 1.',
        diagnosis: { category: catRes.selected, condition: condRes.selected, title: titleRes.actual, price: priceRes.actual },
      };
    }
    await nextBtn.click({ timeout: 5000 });
    await page.waitForTimeout(1200);
  }

  const challenge1 = await detectSecurityChallenge(page);
  if (challenge1.detected) {
    return { status: 'assisted_required', blocked: true, reason: challenge1.reason };
  }

  publishBtn = page.locator(publishBtnSelector).first();
  await publishBtn.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const step2PublishVisible = await publishBtn.isVisible().catch(() => false);

  if (dryRun) {
    return {
      status: step2PublishVisible ? 'dry_run_ready' : 'dry_run_incomplete',
      step2PublishVisible,
      url: page.url(),
      selected: {
        category: catRes.selected,
        condition: condRes.selected,
        title: titleRes.actual,
        price: priceRes.actual,
        descriptionLength: descRes.actual?.length ?? 0,
      },
    };
  }

  if (!step2PublishVisible) {
    return {
      status: 'assisted_required',
      reason: 'Botão Publicar não ficou visível na etapa 2 do Facebook Marketplace.',
    };
  }

  const pubDisabled = await publishBtn.getAttribute('aria-disabled').catch(() => null);
  if (pubDisabled === 'true') {
    return {
      status: 'assisted_required',
      reason: 'Botão Publicar na etapa 2 do Facebook está desabilitado.',
    };
  }

  if (!authorizedPublish || typeof beforeCommit !== 'function') {
    return {
      status: 'assisted_required',
      reason: 'Publicação no Facebook exige autorização e beforeCommit explícitos.',
    };
  }

  await beforeCommit();
  await publishBtn.click({ timeout: 10_000 });

  // Aguarda transição de saída de /marketplace/create/item ou aparição de confirmação
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    if (!/\/marketplace\/create\/item/i.test(page.url())) break;
    await page.waitForTimeout(400);
  }

  return {
    status: 'replayed',
    procedureSource: 'facebook-marketplace-spa-v1',
    selected: {
      category: catRes.selected,
      condition: condRes.selected,
    },
    postClickUrl: page.url(),
  };
}
