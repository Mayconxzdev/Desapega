import { verifyReplayTarget, verifyReplayResult, resolveExplicitOptionLabel, applyExplicitSelect } from './target-verifier.js';
import { combineChooserSteps, safeChooserDescriptor, uploadWithChooser } from './upload-executor.js';
import { isAllowedUrl } from '../platforms/registry.js';
import { buildLocatorCandidates, detectSecurityChallenge } from '../automation/router.js';
import {verifyCommitTarget} from './publish-procedure.js';

const PII_PATTERN = /(senha|password|token|c[oó]digo|otp|verification|cpf|rg|cnh|cvv|cart[aã]o)/i;

/**
 * Converte um descritor de demonstração em localizador Playwright único e confiável.
 * @param {import('playwright').Page} page
 * @param {object} step
 */
export async function resolveLocator(page, step) {
  if (step.healedSelector && !step.critical) {
    for (const { locator } of buildLocatorCandidates(page, step.healedSelector)) {
      if ((await locator.count()) === 1) return locator;
    }
  }
  const d = step.selector ?? {};
  for (const { locator } of buildLocatorCandidates(page, d)) {
    if ((await locator.count()) === 1) return locator;
  }
  throw new Error(
    `Elemento não localizado com segurança: ${d.label || d.name || d.testId || d.css || 'desconhecido'}`
  );
}

/**
 * Resolve o valor de entrada de um passo usando `template` (`{{campo}}`) ou `input`.
 * @param {object} step
 * @param {object} params
 */
export function resolveTemplateValue(step, params = {}) {
  if (step.template && typeof step.template === 'string') {
    const exactMatch = step.template.match(/^\{\{(\w+)\}\}$/);
    if (exactMatch) {
      const key = exactMatch[1];
      if (!Object.hasOwn(params, key)) {
        throw new Error(`Mapeamento ausente para ${key}`);
      }
      if (key === 'price') {
        const p = Number(params.price);
        if (!Number.isFinite(p) || p <= 0) throw new Error('Preço inválido');
        return String(p);
      }
      return String(params[key]);
    }
    return step.template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(params, key)) {
        throw new Error(`Mapeamento ausente para ${key}`);
      }
      if (key === 'price') {
        const p = Number(params.price);
        if (!Number.isFinite(p) || p <= 0) throw new Error('Preço inválido');
        return String(p);
      }
      return String(params[key]);
    });
  }

  if (!step.input || !Object.hasOwn(params, step.input)) {
    throw new Error(`Mapeamento ausente para ${step.input || 'campo não identificado'}`);
  }
  if (step.input === 'price') {
    const p = Number(params.price);
    if (!Number.isFinite(p) || p <= 0) throw new Error('Preço inválido');
    return String(p);
  }
  return String(params[step.input]);
}

function selectorFingerprint(sel = {}) {
  return JSON.stringify([sel.testId || '', sel.role || '', sel.name || '', sel.label || '', sel.css || '']);
}

/**
 * Converte passos gravados em IR v2 com templates parametrizados (`{{title}}`, `{{price}}`,
 * `{{description}}`, `{{location}}`, `{{photos}}`), coalescência de eventos repetidos,
 * pré/pós-condições, remoção de coordenadas fixas x/y e proteção contra senha/PII.
 * @param {Array<object>} steps
 */
export function parameterizeSteps(steps = []) {
  if (!Array.isArray(steps)) return [];

  const filtered = steps.filter((step) => {
    if (!step || !['click', 'fill', 'select', 'upload'].includes(step.kind)) return false;
    const d = step.selector ?? {};
    const descText = `${d.label ?? ''} ${d.name ?? ''} ${d.placeholder ?? ''}`;
    if (PII_PATTERN.test(descText)) return false;
    return Boolean(d.css || d.testId || (d.role && d.name) || d.label || d.placeholder);
  });

  // Coalescência de eventos consecutivos `fill` no mesmo campo
  const coalesced = [];
  for (const step of combineChooserSteps(filtered)) {
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      prev.kind === 'fill' &&
      step.kind === 'fill' &&
      selectorFingerprint(prev.selector) === selectorFingerprint(step.selector)
    ) {
      coalesced[coalesced.length - 1] = { ...prev, ...step };
    } else {
      coalesced.push(step);
    }
  }

  return coalesced.map((step) => {
    const cleanSelector = { ...step.selector };
    // Nunca depender apenas de coordenadas fixas x/y
    delete cleanSelector.x;
    delete cleanSelector.y;

    let input = step.input ?? null;
    if (!input && (step.kind === 'fill' || step.kind === 'select' || step.kind === 'upload')) {
      const txt = `${cleanSelector.label ?? ''} ${cleanSelector.name ?? ''} ${cleanSelector.placeholder ?? ''} ${cleanSelector.css ?? ''}`.toLowerCase();
      if (/t[ií]tulo|title|nome do produto|modelo/.test(txt)) input = 'title';
      else if (/pre[cç]o|price|valor/.test(txt)) input = 'price';
      else if (/descri[cç][aã]o|description|detalhes/.test(txt)) input = 'description';
      else if (/localiza[cç][aã]o|bairro|cidade|cep|location/.test(txt)) input = 'location';
      else if (/estado|condi[cç][aã]o|condition/.test(txt)) input = 'condition';
      else if (/foto|imagem|image|arquivo|file|upload/.test(txt) || step.kind === 'upload') input = 'photos';
    }

    const template = step.template ?? (input ? `{{${input}}}` : null);
    return {
      irVersion: 2,
      kind: step.kind,
      selector: cleanSelector,
      semanticLocators: {
        testId: cleanSelector.testId,
        role: cleanSelector.role,
        name: cleanSelector.name,
        label: cleanSelector.label,
        placeholder: cleanSelector.placeholder,
        css: cleanSelector.css,
      },
      ...(step.healedSelector ? { healedSelector: step.healedSelector } : {}),
      ...(safeChooserDescriptor(step.chooserSelector)?{chooserSelector:safeChooserDescriptor(step.chooserSelector)}:{}),
      input,
      template,
      params: input ? { key: input, template } : null,
      preconditions: step.preconditions ?? { requireAllowedDomain: true },
      postconditions: step.postconditions ?? null,
      recovery: {
        strategy: 'deterministic->semantic->visual',
        ...(step.healedSelector ? { healedSelector: step.healedSelector } : {}),
      },
      critical: Boolean(step.critical),
      url: step.url,
      at: step.at,
    };
  });
}

/**
 * Reprodução protegida de passos gravados.
 * Em plataformas reais sem autorização de commit, interrompe antes de ações críticas.
 * Suporta modo `dryRun` para validação sem efeitos colaterais e recuperação seletiva via `engine`.
 */
export async function replaySteps(
  page,
  {
    platform,
    steps,
    params = {},
    dryRun = false,
    engine = null,
    expectedUrl = null,
    onStep = () => {},
    onSkillHealed = null,
    authorizedPublish = false,
    beforeCommit = null,
  }
) {
  if (!Array.isArray(steps) || !steps.length) throw new Error('Procedimento vazio');
  let healedSteps = 0;

  for (let index = 0; index < steps.length; index++) {
    const step = steps[index];
    if (!isAllowedUrl(platform, page.url())) {
      throw new Error('Navegação fora do domínio permitido');
    }
    if (!['click', 'fill', 'select', 'upload'].includes(step.kind)) {
      throw new Error('Ação desconhecida no procedimento');
    }
    if(platform!=='lab' && authorizedPublish && (await detectSecurityChallenge(page)).detected) return {status:'assisted_required',reason:'Verificação de segurança necessária.'};
    if (step.critical && platform !== 'lab' && !dryRun && !authorizedPublish) {
      return {
        status: 'needs_human_approval',
        stoppedAt: index,
        reason: 'Ação sensível na plataforma real',
      };
    }

    if(step.kind==='upload'){
      if(!Array.isArray(params.photos)||!params.photos.length)throw new Error('Fotos não informadas');
      if(platform!=='lab'&&!dryRun&&!authorizedPublish)return {status:'needs_human_approval',stoppedAt:index,reason:'Upload real precisa validação'};
    }
    let locator,resolved;
    const workingStep={...step};
    try {
      if (engine && typeof engine.resolveWithRecovery === 'function') {
        resolved = await engine.resolveWithRecovery(page, workingStep, {
          platform,
          expectedUrl: expectedUrl ?? step.url ?? null,
        });
        locator = resolved.locator;
      } else {
        locator = await resolveLocator(page, workingStep);
      }
    } catch(error) {
      // Only recover a locator failure before any upload attempt; never retry an uncertain upload.
      if(step.kind!=='upload'||!step.chooserSelector||error?.code==='SECURITY_CHALLENGE'||error?.code==='PERMISSION_DENIED')throw error;
      if(!isAllowedUrl(platform,page.url())||(await detectSecurityChallenge(page)).detected)throw error;
      const nativeFallback=typeof engine?.selectNativePhotos==='function'?()=>engine.selectNativePhotos(page,platform,params.photos):null;
      const result=await uploadWithChooser(page,step.chooserSelector,params.photos,{dryRun,nativeFallback});
      onStep({index,kind:'upload',dryRun,executor:result.executor});
      continue;
    }

    // Recheck domain and security after resolution (the page may have changed).
    if(platform!=='lab'){
      if(!isAllowedUrl(platform,page.url())||(await detectSecurityChallenge(page)).detected)return {status:'assisted_required',reason:'Página mudou ou requer verificação de segurança.'};
      if(!await verifyReplayTarget(locator,step))return {status:'assisted_required',reason:'Tipo ou segurança do elemento não confirmado.'};
    }

    if (dryRun) {
      if (step.kind === 'fill' || step.kind === 'select') {
        resolveTemplateValue(step, params);
      }
      if (step.kind === 'upload' && (!Array.isArray(params.photos) || !params.photos.length)) {
        throw new Error('Fotos não informadas');
      }
      onStep({ index, kind: step.kind, dryRun: true });
      continue;
    }

    if (step.kind === 'click') {
      if(platform!=='lab' && authorizedPublish && step.critical){
        if(index!==steps.length-1 || typeof beforeCommit!=='function' || !await verifyCommitTarget(locator)) return {status:'assisted_required',reason:'Botão final não confirmado.'};
        await beforeCommit();
        if(!isAllowedUrl(platform,page.url())||(await detectSecurityChallenge(page)).detected||!await verifyCommitTarget(locator))return {status:'assisted_required',reason:'Destino do commit mudou; confirmação necessária.'};
      }
      await locator.click({ timeout: 10000 });
    }
    if (step.kind === 'fill') {
      await locator.fill(resolveTemplateValue(step, params), { timeout: 10000 });
    }
    if (step.kind === 'select') {
      const requested=resolveTemplateValue(step,params);
      const label=platform==='lab'?requested:await resolveExplicitOptionLabel(locator,requested);
      if(label===null)return {status:'assisted_required',reason:'Opção explícita inexistente ou ambígua.'};
      if(platform==='lab'){
        await locator.selectOption({ label }, { timeout: 10000 });
      }else if(!await verifyReplayResult(locator,step,requested)){
        await applyExplicitSelect(page, locator, label);
      }
    }
    if (step.kind === 'upload') {
      if (!Array.isArray(params.photos) || !params.photos.length) {
        throw new Error('Fotos não informadas');
      }
      if (platform !== 'lab' && !authorizedPublish) {
        return {
          status: 'needs_human_approval',
          stoppedAt: index,
          reason: 'Upload real precisa validação',
        };
      }
      await locator.setInputFiles(params.photos, { timeout: 10000 });
    }
    if(platform!=='lab' && ['fill','select','upload'].includes(step.kind)){
      const value=step.kind==='upload'?params.photos:resolveTemplateValue(step,params);
      if(!await verifyReplayResult(locator,step,value))return {status:'assisted_required',reason:'Resultado do campo não confirmado; não repetir automaticamente.'};
    }
    // Learn only after independently verified field readback, never from dry-run, critical actions or failed attempts.
    if(['fill','select','upload'].includes(step.kind)&&typeof engine?.rememberVerifiedField==='function'){
      const value=step.kind==='upload'?params.photos:resolveTemplateValue(step,params);
      await engine.rememberVerifiedField(page,platform,step,locator,value);
    }
    // Persist healed selectors only after the action completed, never on failed actions or dry-run.
    if(resolved?.healed && workingStep.healedSelector && !step.critical){
      step.healedSelector=workingStep.healedSelector;
      healedSteps++;
      if(typeof onSkillHealed==='function')await onSkillHealed(step,step.healedSelector);
    }
    onStep({ index, kind: step.kind });
  }

  return {
    status: dryRun ? 'dry_run_ok' : 'replayed',
    steps: steps.length,
    healedSteps,
    verification: dryRun ? 'dry_run' : 'pending',
  };
}
